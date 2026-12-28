-- ════════════════════════════════════════════════════════════════════
-- Metrica CRM · 0014 · Humano assumiu = IA bloqueada
--
-- Estados (crm_conversas.handling_mode):
--   ai         = AI_ACTIVE     a IA responde
--   human      = HUMAN_ACTIVE  um atendente responde
--   unassigned = AI_PAUSED     IA pausada, aguardando um atendente
--
--  • crm_authorize_ai_send: autorização obrigatória e transacional de TODO
--    envio automático (resposta ou follow-up). Trava a conversa, então disputa
--    a mesma linha que "Assumir": ou o envio foi autorizado antes, ou é negado.
--  • handling_epoch: versão do atendimento. Muda a cada troca de estado e é
--    carimbada em cada mensagem; resposta a mensagem de outra época é antiga.
--  • Os efeitos da troca de estado (contatos_agente, ai_enabled, follow-ups)
--    ficam em gatilho: valem para qualquer caminho, na mesma transação.
--  • crm_ai_handoff: a IA encaminha para a equipe dentro da mesma conversa.
-- ════════════════════════════════════════════════════════════════════

alter table public.crm_conversas add column if not exists handling_epoch integer not null default 0;
alter table public.crm_conversas add column if not exists handoff_trigger_id text;       -- mensagem que originou o encaminhamento da IA
alter table public.crm_conversas add column if not exists handoff_at timestamptz;
alter table public.crm_mensagens add column if not exists handling_epoch integer not null default 0;

-- ───────── Troca de estado ─────────
create or replace function public.crm_handling_epoch_bump()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.handling_mode is distinct from old.handling_mode then
    new.handling_epoch := old.handling_epoch + 1;
    -- Só crm_ai_handoff define um gatilho novo; qualquer outra troca invalida o anterior.
    if new.handoff_trigger_id is not distinct from old.handoff_trigger_id then
      new.handoff_trigger_id := null;
      new.handoff_at := null;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists crm_conversas_epoch on public.crm_conversas;
create trigger crm_conversas_epoch before update of handling_mode on public.crm_conversas
  for each row execute function public.crm_handling_epoch_bump();

create or replace function public.crm_handling_effects()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.handling_mode is not distinct from old.handling_mode then return new; end if;
  update public.crm_contatos set ai_enabled = (new.handling_mode = 'ai')
   where id = new.contact_id and ai_enabled is distinct from (new.handling_mode = 'ai');
  -- Controle consultado pelo agente (contatos_agente.agente).
  perform public.crm_sync_legacy_agent(new.id, case when new.handling_mode = 'ai' then 'recepcionista' else 'off' end);
  if new.handling_mode <> 'ai' then
    update public.crm_followups
       set status = 'paused', paused_by_takeover = true,
           history = jsonb_build_array(jsonb_build_object('at', now(), 'status', 'paused', 'note', 'Pausado: atendimento humano')) || history
     where contact_id = new.contact_id and type <> 'manual' and status in ('pending','scheduled') and respect_human_handling;
  end if;
  return new;
end $$;
drop trigger if exists crm_conversas_handling_effects on public.crm_conversas;
create trigger crm_conversas_handling_effects after update of handling_mode on public.crm_conversas
  for each row execute function public.crm_handling_effects();

create or replace function public.crm_message_epoch()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select handling_epoch into new.handling_epoch from public.crm_conversas where id = new.conversation_id;
  new.handling_epoch := coalesce(new.handling_epoch, 0);
  return new;
end $$;
drop trigger if exists crm_mensagens_epoch on public.crm_mensagens;
create trigger crm_mensagens_epoch before insert on public.crm_mensagens
  for each row execute function public.crm_message_epoch();

-- ───────── Contatos externos em mensagens automáticas ─────────
-- true se o texto traz link de WhatsApp ou telefone que não seja o do próprio cliente.
create or replace function public.crm_has_external_contact(p_text text, p_own_phone text)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(p_text, '') ~* '(wa\.me/|api\.whatsapp\.com|chat\.whatsapp\.com|whatsapp\.com/send)'
      or exists (
        select 1 from regexp_matches(coalesce(p_text, ''),
               '(?<!\d)(?:\+?55[\s.-]*)?\(?\d{2}\)?[\s.-]*(?:9[\s.-]?)?\d{4}[\s.-]?\d{4}(?!\d)', 'g') as m
         where right(regexp_replace(m[1], '\D', '', 'g'), 8) is distinct from right(coalesce(p_own_phone, ''), 8));
$$;

-- ───────── Autorização de envio automático ─────────
-- p_trigger_id: id externo da mensagem do cliente que originou a resposta.
-- p_kind: 'reply' | 'followup'. Retorna { allowed, reason, content, content_replaced }.
create or replace function public.crm_authorize_ai_send(
  p_instance text, p_phone text, p_trigger_id text default null,
  p_kind text default 'reply', p_content text default null, p_execution text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conn public.crm_conexoes; v_contact public.crm_contatos; c public.crm_conversas;
  v_conv uuid; v_epoch integer; v_reason text; v_replace boolean;
begin
  select * into v_conn from public.crm_conexoes where instance_name = p_instance;
  -- Instância que não é do CRM: não há atendimento humano a proteger aqui.
  if not found then return jsonb_build_object('allowed', true, 'reason', 'unmanaged_instance', 'content', p_content, 'content_replaced', false); end if;

  select * into v_contact from public.crm_contatos
   where organization_id = v_conn.organization_id and phone = public.crm_resolve_phone(v_conn.organization_id, p_phone);

  if p_trigger_id is not null then
    select conversation_id, handling_epoch into v_conv, v_epoch from public.crm_mensagens
     where organization_id = v_conn.organization_id and connection_id = v_conn.id and external_message_id = p_trigger_id;
  end if;
  if v_conv is null then
    select id into v_conv from public.crm_conversas
     where organization_id = v_conn.organization_id and contact_id = v_contact.id and connection_id = v_conn.id and status <> 'resolved'
     order by last_message_at desc limit 1;
  end if;
  -- A trava espera um "Assumir" em andamento terminar antes de decidir.
  if v_conv is not null then
    select * into c from public.crm_conversas where id = v_conv for update;
    select * into v_contact from public.crm_contatos where id = c.contact_id;
  end if;

  if c.id is null then
    v_reason := case when v_contact.id is not null and not v_contact.ai_enabled then 'ai_paused' end;
  elsif c.status = 'resolved' then
    v_reason := 'conversation_closed';
  elsif c.handling_mode <> 'ai' then
    -- Exceção única: o aviso de encaminhamento da própria execução que encaminhou,
    -- por poucos minutos e só enquanto nenhum humano escreveu.
    if p_kind = 'reply' and p_trigger_id is not null and p_trigger_id = c.handoff_trigger_id and c.handoff_at > now() - interval '3 minutes'
       and not exists (select 1 from public.crm_mensagens m where m.conversation_id = c.id and m.direction = 'outbound'
                          and m.client_message_id is not null and m.created_at >= c.handoff_at)
       and not exists (select 1 from public.crm_mensagens m where m.conversation_id = c.id and m.direction = 'outbound'
                          and m.sender_type = 'human' and m.message_type <> 'note' and m.external_message_id is null and m.created_at >= c.handoff_at) then
      v_reason := null;
    else
      v_reason := case c.handling_mode when 'human' then 'human_active' else 'ai_paused' end;
    end if;
  elsif not v_contact.ai_enabled then
    v_reason := 'ai_paused';
  elsif p_kind = 'reply' and coalesce(v_epoch, 0) <> c.handling_epoch then
    v_reason := 'stale_execution';
  end if;

  if v_reason is not null then
    insert into public.crm_auditoria(organization_id, action, entity, entity_id, after_state, result, trace_id)
    values (v_conn.organization_id, 'ai-send-blocked', 'crm_conversas', c.id::text,
            jsonb_build_object('reason', v_reason, 'kind', p_kind, 'trigger_id', p_trigger_id, 'trigger_epoch', v_epoch,
                               'handling_mode', c.handling_mode, 'handling_epoch', c.handling_epoch), 'denied', p_execution);
    return jsonb_build_object('allowed', false, 'reason', v_reason);
  end if;

  v_replace := public.crm_has_external_contact(p_content, v_contact.phone);
  if v_replace then
    insert into public.crm_auditoria(organization_id, action, entity, entity_id, after_state, result, trace_id)
    values (v_conn.organization_id, 'ai-external-contact-removed', 'crm_conversas', c.id::text,
            jsonb_build_object('kind', p_kind, 'content', left(p_content, 500)), 'denied', p_execution);
  end if;
  return jsonb_build_object('allowed', true, 'reason', 'ok', 'content_replaced', v_replace, 'content',
    case when v_replace then 'Um membro da nossa equipe continua o atendimento com você por aqui, nesta mesma conversa.' else p_content end);
end $$;

-- ───────── Encaminhamento da IA para a equipe ─────────
-- Destino: responsável do contato (se ativo) → distribuição automática do departamento,
-- se configurada → fila visível para toda a equipe.
create or replace function public.crm_ai_handoff(
  p_instance text, p_phone text, p_trigger_id text,
  p_summary text default null, p_location text default null, p_execution text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_conn public.crm_conexoes; c public.crm_conversas; v_contact public.crm_contatos; v_prev jsonb;
  v_conv uuid; v_epoch integer; v_dep uuid; v_dist text; v_user uuid; v_note text; v_name text;
begin
  select * into v_conn from public.crm_conexoes where instance_name = p_instance;
  if not found then return jsonb_build_object('transferred', false, 'reason', 'unmanaged_instance'); end if;
  select conversation_id, handling_epoch into v_conv, v_epoch from public.crm_mensagens
   where organization_id = v_conn.organization_id and connection_id = v_conn.id and external_message_id = p_trigger_id;
  if v_conv is null then
    select cv.id into v_conv from public.crm_conversas cv join public.crm_contatos ct on ct.id = cv.contact_id
     where cv.organization_id = v_conn.organization_id and cv.connection_id = v_conn.id and cv.status <> 'resolved'
       and ct.phone = public.crm_resolve_phone(v_conn.organization_id, p_phone);
  end if;
  if v_conv is null then return jsonb_build_object('transferred', false, 'reason', 'not_found'); end if;

  select * into c from public.crm_conversas where id = v_conv for update;
  if c.status = 'resolved' then return jsonb_build_object('transferred', false, 'reason', 'conversation_closed', 'conversation_id', c.id); end if;
  if c.handling_mode <> 'ai' then
    return jsonb_build_object('transferred', false, 'conversation_id', c.id,
      'reason', case when c.handoff_trigger_id = p_trigger_id then 'already_transferred' else 'human_active' end);
  end if;
  if coalesce(v_epoch, 0) <> c.handling_epoch then return jsonb_build_object('transferred', false, 'reason', 'stale_execution', 'conversation_id', c.id); end if;
  select * into v_contact from public.crm_contatos where id = c.contact_id;

  v_dep := coalesce(c.department_id, v_conn.department_id);
  select distribution into v_dist from public.crm_departamentos where id = v_dep;
  select m.user_id into v_user from public.organization_members m
    join public.role_permissions rp on rp.role_key = m.role and rp.permission_key = 'inbox.takeover'
   where m.organization_id = c.organization_id and m.active and m.user_id = v_contact.assigned_user_id;
  if v_user is null and v_dist in ('round_robin', 'available', 'least_busy') then
    select m.user_id into v_user from public.organization_members m
      join public.role_permissions rp on rp.role_key = m.role and rp.permission_key = 'inbox.takeover'
     where m.organization_id = c.organization_id and m.active and v_dep = any(m.department_ids)
     order by (select count(*) from public.crm_conversas o where o.organization_id = c.organization_id and o.assigned_user_id = m.user_id and o.status <> 'resolved'), random()
     limit 1;
  end if;

  v_prev := jsonb_build_object('handling_mode', c.handling_mode, 'assigned_user_id', c.assigned_user_id, 'agent_id', c.agent_id);
  update public.crm_conversas
     set handling_mode = case when v_user is null then 'unassigned' else 'human' end,
         assigned_user_id = v_user, department_id = v_dep, agent_id = null,
         handoff_trigger_id = coalesce(p_trigger_id, gen_random_uuid()::text), handoff_at = now(),
         handling_version = handling_version + 1
   where id = c.id returning * into c;

  insert into public.crm_eventos_atendimento(organization_id, conversation_id, type, actor_type, from_state, to_state, trace_id)
  values (c.organization_id, c.id, 'ai_handoff', 'ai', v_prev, jsonb_build_object('handling_mode', c.handling_mode, 'assigned_user_id', v_user), p_execution);

  insert into public.crm_mensagens(organization_id, conversation_id, contact_id, direction, sender_type, message_type, content, status)
  values (c.organization_id, c.id, c.contact_id, 'outbound', 'system', 'event',
          'A IA encaminhou o atendimento ' || case when v_user is null then 'para a equipe' else 'para ' || public.crm_user_label(v_user) end || '. IA pausada para este contato.', 'sent');
  v_note := concat_ws(E'\n', nullif(btrim(coalesce(p_summary, '')), ''), 'Localidade: ' || nullif(btrim(coalesce(p_location, '')), ''));
  if v_note <> '' then
    insert into public.crm_mensagens(organization_id, conversation_id, contact_id, direction, sender_type, message_type, content, status)
    values (c.organization_id, c.id, c.contact_id, 'outbound', 'system', 'note', left('Resumo da IA' || E'\n' || v_note, 4000), 'sent');
  end if;
  perform public.crm_log_activity(c.organization_id, c.contact_id, c.id, 'specialist_forwarded',
    'A IA encaminhou o atendimento para ' || case when v_user is null then 'a equipe' else public.crm_user_label(v_user) end || '.', null);

  v_name := coalesce(nullif(v_contact.name, ''), v_contact.phone);
  insert into public.crm_notificacoes(organization_id, user_id, type, title, body, link)
  select c.organization_id, m.user_id, case when v_user is null then 'qualified' else 'assigned' end,
         'Lead encaminhado pela IA', v_name || ' aguarda atendimento.', '/app/inbox/' || c.id
    from public.organization_members m
    join public.role_permissions rp on rp.role_key = m.role and rp.permission_key = 'inbox.takeover'
   where m.organization_id = c.organization_id and m.active and (v_user is null or m.user_id = v_user);

  return jsonb_build_object('transferred', true, 'conversation_id', c.id, 'handling_mode', c.handling_mode, 'assigned_user_id', v_user,
                            'assigned_user_name', case when v_user is not null then public.crm_user_label(v_user) end);
end $$;

-- ───────── Devolver à IA ─────────
-- Follow-ups que venceram durante o atendimento humano são cancelados, não disparados com atraso.
create or replace function public.crm_release_ai(p_conversation uuid, p_trace text default null)
returns public.crm_conversas language plpgsql security definer set search_path = public as $$
declare c public.crm_conversas; v_agent uuid; v_prev jsonb;
begin
  select * into c from public.crm_conversas where id = p_conversation for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.has_permission(c.organization_id, 'inbox.takeover') then raise exception 'FORBIDDEN'; end if;
  if c.handling_mode = 'ai' then return c; end if; -- já está com a IA
  select agent_id into v_agent from public.crm_conexoes where id = c.connection_id;
  if v_agent is null then raise exception 'NO_AGENT'; end if;
  v_prev := jsonb_build_object('handling_mode', c.handling_mode, 'assigned_user_id', c.assigned_user_id);

  update public.crm_conversas
     set handling_mode = 'ai', agent_id = v_agent, assigned_user_id = null, status = 'open', handling_version = handling_version + 1
   where id = c.id returning * into c;
  update public.crm_followups
     set status = case when scheduled_at > now() then 'scheduled' else 'cancelled' end, paused_by_takeover = false,
         history = jsonb_build_array(jsonb_build_object('at', now(), 'status', case when scheduled_at > now() then 'scheduled' else 'cancelled' end,
                     'note', case when scheduled_at > now() then 'Retomado após devolução à IA' else 'Cancelado: venceu durante o atendimento humano' end)) || history
   where contact_id = c.contact_id and paused_by_takeover and status = 'paused';
  insert into public.crm_eventos_atendimento(organization_id, conversation_id, type, actor_type, actor_id, from_state, to_state, trace_id)
  values (c.organization_id, c.id, 'release_ai', 'user', auth.uid(), v_prev, jsonb_build_object('handling_mode', 'ai', 'assigned_user_id', null), p_trace);

  insert into public.crm_mensagens(organization_id, conversation_id, contact_id, direction, sender_type, sender_id, message_type, content, status)
  values (c.organization_id, c.id, c.contact_id, 'outbound', 'system', auth.uid(), 'event',
          public.crm_user_label(auth.uid()) || ' devolveu o atendimento à IA.', 'sent');
  perform public.crm_log_activity(c.organization_id, c.contact_id, c.id, 'release_ai', 'Devolveu o atendimento à IA.');
  return c;
end $$;

-- ───────── Ingestão ─────────
-- Igual à 0005, exceto: conversa nova de um contato com a IA desligada nasce pausada
-- (antes aparecia como "IA ativa" no CRM, com o agente desligado).
create or replace function public.crm_ingest_message(
  p_org uuid, p_connection uuid, p_phone text, p_name text, p_external_id text,
  p_direction text, p_sender_type text, p_type text, p_content text,
  p_media_path text default null, p_mimetype text default null, p_filename text default null,
  p_from_me boolean default false, p_sent_at timestamptz default now()
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_contact uuid; v_conv uuid; v_msg uuid; v_agent uuid; v_ai boolean;
begin
  insert into public.crm_contatos(organization_id, phone, name, legacy_contact_reference, last_interaction_at)
  values (p_org, p_phone, coalesce(p_name,''), p_phone, p_sent_at)
  on conflict (organization_id, phone) do update set last_interaction_at = greatest(public.crm_contatos.last_interaction_at, excluded.last_interaction_at),
                                                     name = case when public.crm_contatos.name = '' then excluded.name else public.crm_contatos.name end
  returning id, ai_enabled into v_contact, v_ai;

  select id into v_conv from public.crm_conversas
   where organization_id = p_org and contact_id = v_contact and connection_id = p_connection and status <> 'resolved' for update;
  if v_conv is null then
    select agent_id into v_agent from public.crm_conexoes where id = p_connection;
    if not v_ai then v_agent := null; end if;
    insert into public.crm_conversas(organization_id, contact_id, connection_id, agent_id, handling_mode)
    values (p_org, v_contact, p_connection, v_agent, case when v_agent is null then 'unassigned' else 'ai' end)
    on conflict do nothing returning id into v_conv;
    if v_conv is null then
      select id into v_conv from public.crm_conversas where organization_id = p_org and contact_id = v_contact and connection_id = p_connection and status <> 'resolved';
    end if;
  end if;

  insert into public.crm_mensagens(organization_id, conversation_id, contact_id, connection_id, external_message_id, direction, sender_type,
                                   message_type, content, media_path, media_mimetype, media_filename, status, sent_at, created_at, metadata)
  values (p_org, v_conv, v_contact, p_connection, p_external_id, p_direction, p_sender_type, p_type, coalesce(p_content,''),
          p_media_path, p_mimetype, p_filename, case when p_direction = 'outbound' then 'sent' else 'delivered' end, p_sent_at, p_sent_at,
          jsonb_build_object('from_me', p_from_me))
  on conflict (organization_id, connection_id, external_message_id) where external_message_id is not null do nothing
  returning id into v_msg;

  if v_msg is not null then
    update public.crm_conversas set
      last_message_at = p_sent_at,
      last_message_sender = p_sender_type,
      last_message_preview = left(case p_type when 'audio' then 'Mensagem de voz' when 'image' then 'Imagem' when 'document' then 'Documento' else coalesce(p_content,'') end, 200),
      last_inbound_at = case when p_direction = 'inbound' then p_sent_at else last_inbound_at end,
      unread_count = case when p_direction = 'inbound' then unread_count + 1 else unread_count end
    where id = v_conv;
  end if;
  return coalesce(v_msg, (select id from public.crm_mensagens where organization_id = p_org and connection_id = p_connection and external_message_id = p_external_id));
end $$;

-- ───────── Conversas já existentes ─────────
update public.crm_conversas cv set handling_mode = 'unassigned', agent_id = null
  from public.crm_contatos ct
 where ct.id = cv.contact_id and cv.status <> 'resolved' and cv.handling_mode = 'ai' and not ct.ai_enabled;
update public.crm_contatos ct set ai_enabled = false
 where ai_enabled and exists (select 1 from public.crm_conversas cv where cv.contact_id = ct.id and cv.status <> 'resolved' and cv.handling_mode = 'human');
do $$
declare r record;
begin
  for r in select id from public.crm_conversas where status <> 'resolved' and handling_mode = 'human' loop
    perform public.crm_sync_legacy_agent(r.id, 'off');
  end loop;
end $$;

revoke all on function public.crm_authorize_ai_send(text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.crm_ai_handoff(text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.crm_has_external_contact(text, text) from public, anon, authenticated;
grant execute on function public.crm_authorize_ai_send(text, text, text, text, text, text) to service_role;
grant execute on function public.crm_ai_handoff(text, text, text, text, text, text) to service_role;
