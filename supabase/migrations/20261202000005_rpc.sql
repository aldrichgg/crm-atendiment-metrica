-- ════════════════════════════════════════════════════════════════════
-- Metrica CRM · 0005 · Funções transacionais (concorrência e idempotência)
-- Chamadas pela Edge Function crm-gateway e pelo n8n. Todas validam permissão
-- com auth.uid() quando executadas pelo usuário.
-- ════════════════════════════════════════════════════════════════════

-- Assumir atendimento: trava a conversa (FOR UPDATE), troca o modo, pausa
-- follow-ups conflitantes e registra o evento — tudo na mesma transação.
-- A sincronização com contatos_agente.agente = 'off' é feita pelo n8n
-- (mesma lógica do nó OFF_AGENT) logo após esta função retornar.
create or replace function public.crm_takeover(p_conversation uuid, p_trace text default null)
returns public.crm_conversas language plpgsql security definer set search_path = public as $$
declare c public.crm_conversas; prev jsonb;
begin
  select * into c from public.crm_conversas where id = p_conversation for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.has_permission(c.organization_id, 'inbox.takeover') then raise exception 'FORBIDDEN'; end if;
  prev := jsonb_build_object('handling_mode', c.handling_mode, 'assigned_user_id', c.assigned_user_id, 'agent_id', c.agent_id);

  update public.crm_conversas
     set handling_mode = 'human', assigned_user_id = auth.uid(), agent_id = null,
         status = case when status = 'waiting' then 'open' else status end,
         handling_version = handling_version + 1
   where id = c.id returning * into c;

  update public.crm_contatos set ai_enabled = false where id = c.contact_id;

  update public.crm_followups
     set status = 'paused', paused_by_takeover = true,
         history = jsonb_build_array(jsonb_build_object('at', now(), 'status', 'paused', 'note', 'Pausado: atendimento humano assumido')) || history
   where contact_id = c.contact_id and type <> 'manual' and status in ('pending','scheduled') and respect_human_handling;

  insert into public.crm_eventos_atendimento(organization_id, conversation_id, type, actor_type, actor_id, from_state, to_state, trace_id)
  values (c.organization_id, c.id, 'takeover', 'user', auth.uid(), prev, jsonb_build_object('handling_mode','human','assigned_user_id',auth.uid()), p_trace);

  insert into public.crm_mensagens(organization_id, conversation_id, contact_id, direction, sender_type, sender_id, message_type, content, status)
  values (c.organization_id, c.id, c.contact_id, 'outbound', 'system', auth.uid(), 'event',
          coalesce((select full_name from public.profiles where id = auth.uid()), 'Atendente') || ' assumiu o atendimento. IA pausada para este contato.', 'sent');
  return c;
end $$;

create or replace function public.crm_release_ai(p_conversation uuid, p_trace text default null)
returns public.crm_conversas language plpgsql security definer set search_path = public as $$
declare c public.crm_conversas; v_agent uuid;
begin
  select * into c from public.crm_conversas where id = p_conversation for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.has_permission(c.organization_id, 'inbox.takeover') then raise exception 'FORBIDDEN'; end if;
  select agent_id into v_agent from public.crm_conexoes where id = c.connection_id;
  if v_agent is null then raise exception 'NO_AGENT'; end if;

  update public.crm_conversas
     set handling_mode = 'ai', agent_id = v_agent, assigned_user_id = null, status = 'open', handling_version = handling_version + 1
   where id = c.id returning * into c;
  update public.crm_contatos set ai_enabled = true where id = c.contact_id;
  update public.crm_followups
     set status = 'scheduled', paused_by_takeover = false,
         history = jsonb_build_array(jsonb_build_object('at', now(), 'status', 'scheduled', 'note', 'Retomado após devolução à IA')) || history
   where contact_id = c.contact_id and paused_by_takeover;
  insert into public.crm_eventos_atendimento(organization_id, conversation_id, type, actor_type, actor_id, trace_id)
  values (c.organization_id, c.id, 'release_ai', 'user', auth.uid(), p_trace);
  return c;
end $$;

-- Checagem IMEDIATAMENTE antes de qualquer envio automático (IA ou follow-up).
-- O n8n chama esta função (service role) no ramo RECEPCIONISTA antes do nó "Enviar texto".
-- Retorna false se um humano assumiu, inclusive com mensagens já em processamento.
create or replace function public.crm_can_auto_reply(p_org uuid, p_phone text, p_expected_version integer default null)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select c.handling_mode = 'ai' and c.status <> 'resolved' and ct.ai_enabled
           and (p_expected_version is null or c.handling_version = p_expected_version)
      from public.crm_contatos ct
      join public.crm_conversas c on c.contact_id = ct.id and c.status <> 'resolved'
     where ct.organization_id = p_org and ct.phone = p_phone
     order by c.last_message_at desc limit 1
  ), true); -- contato ainda não migrado: mantém o comportamento legado (contatos_agente decide)
$$;
revoke execute on function public.crm_can_auto_reply(uuid, text, integer) from public, anon, authenticated;

-- Ingestão idempotente de mensagens (chamada pelo n8n com service role).
-- Deduplica por (organization_id, connection_id, external_message_id).
create or replace function public.crm_ingest_message(
  p_org uuid, p_connection uuid, p_phone text, p_name text, p_external_id text,
  p_direction text, p_sender_type text, p_type text, p_content text,
  p_media_path text default null, p_mimetype text default null, p_filename text default null,
  p_from_me boolean default false, p_sent_at timestamptz default now()
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_contact uuid; v_conv uuid; v_msg uuid; v_agent uuid;
begin
  insert into public.crm_contatos(organization_id, phone, name, legacy_contact_reference, last_interaction_at)
  values (p_org, p_phone, coalesce(p_name,''), p_phone, p_sent_at)
  on conflict (organization_id, phone) do update set last_interaction_at = greatest(public.crm_contatos.last_interaction_at, excluded.last_interaction_at),
                                                     name = case when public.crm_contatos.name = '' then excluded.name else public.crm_contatos.name end
  returning id into v_contact;

  select id into v_conv from public.crm_conversas
   where organization_id = p_org and contact_id = v_contact and connection_id = p_connection and status <> 'resolved' for update;
  if v_conv is null then
    select agent_id into v_agent from public.crm_conexoes where id = p_connection;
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
revoke execute on function public.crm_ingest_message(uuid,uuid,text,text,text,text,text,text,text,text,text,text,boolean,timestamptz) from public, anon, authenticated;

-- Nota interna (nunca enviada ao WhatsApp)
create or replace function public.crm_add_internal_note(p_org uuid, p_conversation uuid, p_content text)
returns public.crm_mensagens language plpgsql security definer set search_path = public as $$
declare c public.crm_conversas; m public.crm_mensagens;
begin
  select * into c from public.crm_conversas where id = p_conversation and organization_id = p_org;
  if not found or not public.has_permission(p_org, 'inbox.reply') then raise exception 'FORBIDDEN'; end if;
  insert into public.crm_mensagens(organization_id, conversation_id, contact_id, direction, sender_type, sender_id, message_type, content, status)
  values (p_org, c.id, c.contact_id, 'outbound', 'human', auth.uid(), 'note', left(p_content, 10000), 'sent') returning * into m;
  return m;
end $$;

-- Mudança de etapa com concorrência otimista e histórico
create or replace function public.crm_move_opportunity(p_opportunity uuid, p_stage uuid, p_position integer, p_expected_version integer, p_lost_reason text default null)
returns public.crm_oportunidades language plpgsql security definer set search_path = public as $$
declare o public.crm_oportunidades; s public.crm_etapas; from_name text;
begin
  select * into o from public.crm_oportunidades where id = p_opportunity for update;
  if not found or not public.has_permission(o.organization_id, 'crm.edit') then raise exception 'FORBIDDEN'; end if;
  if o.version <> p_expected_version then raise exception 'CONFLICT'; end if;
  select * into s from public.crm_etapas where id = p_stage and pipeline_id = o.pipeline_id;
  if not found then raise exception 'INVALID_STAGE'; end if;
  if s.kind = 'lost' and p_lost_reason is null and o.stage_id <> s.id then raise exception 'LOST_REASON_REQUIRED'; end if;
  select name into from_name from public.crm_etapas where id = o.stage_id;

  update public.crm_oportunidades set
    stage_id = s.id, position = p_position, version = version + 1,
    status = case s.kind when 'won' then 'won' when 'lost' then 'lost' else 'open' end,
    probability = case s.kind when 'won' then 100 when 'lost' then 0 else probability end,
    lost_reason = case when s.kind = 'lost' then p_lost_reason else lost_reason end,
    stage_entered_at = case when stage_id <> s.id then now() else stage_entered_at end
  where id = o.id returning * into o;

  insert into public.crm_atividades(organization_id, contact_id, opportunity_id, actor_type, actor_id, actor_name, type, description)
  values (o.organization_id, o.contact_id, o.id, 'user', auth.uid(), coalesce((select full_name from public.profiles where id = auth.uid()),''),
          case when s.kind = 'won' then 'conversion' else 'stage_changed' end, 'Etapa alterada: ' || from_name || ' → ' || s.name);
  return o;
end $$;

-- Contadores das abas da central
create or replace function public.crm_inbox_counts(p_org uuid)
returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'all',        count(*) filter (where status <> 'resolved'),
    'mine',       count(*) filter (where status <> 'resolved' and assigned_user_id = auth.uid()),
    'unassigned', count(*) filter (where status <> 'resolved' and assigned_user_id is null and handling_mode <> 'ai'),
    'waiting',    count(*) filter (where status = 'waiting'),
    'ai',         count(*) filter (where status <> 'resolved' and handling_mode = 'ai'),
    'resolved',   count(*) filter (where status = 'resolved')
  ) from public.crm_conversas where organization_id = p_org; -- RLS aplica a visibilidade
$$;

-- Equipe com estatísticas (respeita RLS de quem consulta)
create or replace view public.v_team_members with (security_invoker = true) as
select m.*, to_jsonb(p.*) - 'preferences' as profile,
       jsonb_build_object(
         'open_conversations', (select count(*) from public.crm_conversas c where c.organization_id = m.organization_id and c.assigned_user_id = m.user_id and c.status <> 'resolved'),
         'handled_total',      (select count(*) from public.crm_conversas c where c.organization_id = m.organization_id and c.assigned_user_id = m.user_id),
         'avg_first_response_sec', null
       ) as stats
from public.organization_members m join public.profiles p on p.id = m.user_id
where m.role <> 'superadmin';

-- Contador de rate limit por janela de 1 minuto (apenas service role)
create or replace function public.crm_rate_hit(p_user uuid, p_action text, p_window timestamptz)
returns integer language sql security definer set search_path = public as $$
  insert into public.crm_rate_limits(user_id, action, window_at, hits) values (p_user, p_action, p_window, 1)
  on conflict (user_id, action, window_at) do update set hits = public.crm_rate_limits.hits + 1
  returning hits;
$$;
revoke execute on function public.crm_rate_hit(uuid, text, timestamptz) from public, anon, authenticated;

-- crm_dashboard(p_org, p_from, p_to, p_assignee, p_source): implementar seguindo
-- exatamente os critérios de docs/METRICAS.md (mesma semântica de src/services/analytics.ts).
