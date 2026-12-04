-- ════════════════════════════════════════════════════════════════════
-- Consistência do atendimento (achados de QA M1–M4, A5, M10):
--  • "Assumir" e "Devolver à IA" idempotentes (clique duplo não duplica).
--  • "Devolver à IA" deixa registro no chat.
--  • Assumir/devolver/notas/tarefas entram no histórico de atividades.
--  • "Aguardando" = última mensagem do contato, sem resposta (igual ao Dashboard).
--  • Prioridade da conversa e do contato ficam sincronizadas; quem atende
--    passa a ser o responsável do contato quando ele não tem um.
--  • Remove automações duplicadas pelo seed executado duas vezes.
-- ════════════════════════════════════════════════════════════════════

-- Registro de atividade (somente funções do banco; a tabela não tem policy de escrita).
create or replace function public.crm_log_activity(
  p_org uuid, p_contact uuid, p_conversation uuid, p_type text, p_description text,
  p_actor uuid default auth.uid(), p_opportunity uuid default null
) returns void language sql security definer set search_path = public as $$
  insert into public.crm_atividades(organization_id, contact_id, conversation_id, opportunity_id, actor_type, actor_id, actor_name, type, description)
  values (p_org, p_contact, p_conversation, p_opportunity,
          case when p_actor is null then 'system' else 'user' end, p_actor,
          case when p_actor is null then 'Sistema' else public.crm_user_label(p_actor) end,
          p_type, left(p_description, 500));
$$;
revoke all on function public.crm_log_activity(uuid, uuid, uuid, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.crm_log_activity(uuid, uuid, uuid, text, text, uuid, uuid) to service_role;

CREATE OR REPLACE FUNCTION public.crm_takeover(p_conversation uuid, p_trace text DEFAULT NULL::text)
 RETURNS crm_conversas
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.crm_conversas; prev jsonb;
begin
  select * into c from public.crm_conversas where id = p_conversation for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.has_permission(c.organization_id, 'inbox.takeover') then raise exception 'FORBIDDEN'; end if;
  -- Já está comigo: nada a fazer (evita eventos e mensagens duplicados no clique duplo).
  if c.handling_mode = 'human' and c.assigned_user_id = auth.uid() then return c; end if;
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
          public.crm_user_label(auth.uid()) || ' assumiu o atendimento. IA pausada para este contato.', 'sent');

  perform public.crm_log_activity(c.organization_id, c.contact_id, c.id, 'takeover', 'Assumiu o atendimento (IA pausada).');
  return c;
end $function$;

create or replace function public.crm_release_ai(p_conversation uuid, p_trace text default null)
returns public.crm_conversas language plpgsql security definer set search_path = public as $$
declare c public.crm_conversas; v_agent uuid;
begin
  select * into c from public.crm_conversas where id = p_conversation for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.has_permission(c.organization_id, 'inbox.takeover') then raise exception 'FORBIDDEN'; end if;
  if c.handling_mode = 'ai' then return c; end if; -- já está com a IA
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

  insert into public.crm_mensagens(organization_id, conversation_id, contact_id, direction, sender_type, sender_id, message_type, content, status)
  values (c.organization_id, c.id, c.contact_id, 'outbound', 'system', auth.uid(), 'event',
          public.crm_user_label(auth.uid()) || ' devolveu o atendimento à IA.', 'sent');

  perform public.crm_log_activity(c.organization_id, c.contact_id, c.id, 'release_ai', 'Devolveu o atendimento à IA.');
  return c;
end $$;

-- "Aguardando" = conversa aberta cuja última mensagem é do contato (mesma regra do Dashboard).
create or replace function public.crm_inbox_counts(p_org uuid)
returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'all',        count(*) filter (where status <> 'resolved'),
    'mine',       count(*) filter (where status <> 'resolved' and assigned_user_id = auth.uid()),
    'unassigned', count(*) filter (where status <> 'resolved' and assigned_user_id is null and handling_mode <> 'ai'),
    'waiting',    count(*) filter (where status <> 'resolved' and last_message_sender = 'contact'),
    'ai',         count(*) filter (where status <> 'resolved' and handling_mode = 'ai'),
    'resolved',   count(*) filter (where status = 'resolved')
  ) from public.crm_conversas where organization_id = p_org; -- RLS aplica a visibilidade
$$;

-- Prioridade: conversa ⇄ contato. A guarda "is distinct from" encerra a propagação.
create or replace function public.crm_sync_conversation_to_contact()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.priority is distinct from old.priority then
    update public.crm_contatos set priority = new.priority
     where id = new.contact_id and priority is distinct from new.priority;
  end if;
  -- Quem passa a atender vira o responsável do contato, se ele ainda não tem um.
  if new.assigned_user_id is not null and new.assigned_user_id is distinct from old.assigned_user_id then
    update public.crm_contatos set assigned_user_id = new.assigned_user_id
     where id = new.contact_id and assigned_user_id is null;
  end if;
  return new;
end $$;
drop trigger if exists crm_conversas_sync_contact on public.crm_conversas;
create trigger crm_conversas_sync_contact after update of priority, assigned_user_id on public.crm_conversas
  for each row execute function public.crm_sync_conversation_to_contact();

create or replace function public.crm_sync_contact_priority()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.priority is distinct from old.priority then
    update public.crm_conversas set priority = new.priority
     where contact_id = new.id and status <> 'resolved' and priority is distinct from new.priority;
  end if;
  return new;
end $$;
drop trigger if exists crm_contatos_sync_priority on public.crm_contatos;
create trigger crm_contatos_sync_priority after update of priority on public.crm_contatos
  for each row execute function public.crm_sync_contact_priority();

-- Histórico: notas e tarefas ligadas a um contato.
create or replace function public.crm_activity_from_note()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.crm_log_activity(new.organization_id, new.contact_id, null, 'note_added',
    'Anotação: ' || left(regexp_replace(new.content, '\s+', ' ', 'g'), 120), coalesce(new.author_id, auth.uid()));
  return new;
end $$;
drop trigger if exists crm_notas_activity on public.crm_notas;
create trigger crm_notas_activity after insert on public.crm_notas
  for each row execute function public.crm_activity_from_note();

create or replace function public.crm_activity_from_task()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.contact_id is null then return new; end if;
  if tg_op = 'INSERT' then
    perform public.crm_log_activity(new.organization_id, new.contact_id, null, 'task_created', 'Tarefa criada: ' || left(new.title, 120), coalesce(new.created_by, auth.uid()), new.opportunity_id);
  elsif new.status is distinct from old.status and new.status = 'done' then
    perform public.crm_log_activity(new.organization_id, new.contact_id, null, 'task_completed', 'Tarefa concluída: ' || left(new.title, 120), auth.uid(), new.opportunity_id);
  end if;
  return new;
end $$;
drop trigger if exists crm_tarefas_activity on public.crm_tarefas;
create trigger crm_tarefas_activity after insert or update of status on public.crm_tarefas
  for each row execute function public.crm_activity_from_task();

-- Nota interna do chat também aparece no histórico do contato.
create or replace function public.crm_add_internal_note(p_org uuid, p_conversation uuid, p_content text)
returns public.crm_mensagens language plpgsql security definer set search_path = public as $$
declare c public.crm_conversas; m public.crm_mensagens;
begin
  select * into c from public.crm_conversas where id = p_conversation and organization_id = p_org;
  if not found or not public.has_permission(p_org, 'inbox.reply') then raise exception 'FORBIDDEN'; end if;
  insert into public.crm_mensagens(organization_id, conversation_id, contact_id, direction, sender_type, sender_id, message_type, content, status)
  values (p_org, c.id, c.contact_id, 'outbound', 'human', auth.uid(), 'note', left(p_content, 10000), 'sent') returning * into m;
  perform public.crm_log_activity(p_org, c.contact_id, c.id, 'internal_note', 'Nota interna: ' || left(regexp_replace(p_content, '\s+', ' ', 'g'), 120));
  return m;
end $$;

-- Automações duplicadas (seed executado duas vezes): mantém a mais antiga de cada nome.
delete from public.crm_automacoes a
 using public.crm_automacoes b
 where a.organization_id = b.organization_id and a.name = b.name and a.created_at > b.created_at;
