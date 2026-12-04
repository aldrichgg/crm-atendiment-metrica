-- ════════════════════════════════════════════════════════════════════
-- Nomes de exibição: perfis com full_name vazio apareciam como " assumiu o
-- atendimento" e atividades sem autor. crm_user_label devolve o nome ou,
-- se vazio, o início do e-mail. Usado pelas funções que escrevem textos.
-- ════════════════════════════════════════════════════════════════════

create or replace function public.crm_user_label(p_user uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(nullif(btrim(p.full_name), ''), nullif(split_part(p.email, '@', 1), ''), 'Atendente')
    from public.profiles p where p.id = p_user
  union all select 'Atendente'
  limit 1;
$$;

revoke all on function public.crm_user_label(uuid) from public, anon;
grant execute on function public.crm_user_label(uuid) to authenticated, service_role;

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
  return c;
end $function$;

CREATE OR REPLACE FUNCTION public.crm_move_opportunity(p_opportunity uuid, p_stage uuid, p_position integer, p_expected_version integer, p_lost_reason text DEFAULT NULL::text)
 RETURNS crm_oportunidades
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  values (o.organization_id, o.contact_id, o.id, 'user', auth.uid(), public.crm_user_label(auth.uid()),
          case when s.kind = 'won' then 'conversion' else 'stage_changed' end, 'Etapa alterada: ' || from_name || ' → ' || s.name);
  return o;
end $function$;
