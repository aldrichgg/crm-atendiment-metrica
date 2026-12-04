-- ════════════════════════════════════════════════════════════════════
-- Funil alimentado automaticamente (achado de QA A4): contatos que chegam
-- pelo WhatsApp (sem origem informada) entram no funil padrão na primeira
-- etapa aberta ("Novo lead"). Contatos criados no CRM (origem "Manual",
-- importação etc.) continuam sem oportunidade automática — a tela "Novo lead"
-- do CRM já cria a sua, e duplicaria.
-- ════════════════════════════════════════════════════════════════════

create or replace function public.crm_auto_opportunity()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_pipe uuid; v_stage uuid; v_opp uuid;
begin
  if coalesce(new.source->>'source', '') <> '' then return new; end if;
  select id into v_pipe from public.crm_pipelines where organization_id = new.organization_id and is_default limit 1;
  if v_pipe is null then return new; end if;
  if exists (select 1 from public.crm_oportunidades where contact_id = new.id and pipeline_id = v_pipe) then return new; end if;
  select id into v_stage from public.crm_etapas where pipeline_id = v_pipe and kind = 'open' order by position limit 1;
  if v_stage is null then return new; end if;

  insert into public.crm_oportunidades(organization_id, contact_id, pipeline_id, stage_id, title, source, position)
  values (new.organization_id, new.id, v_pipe, v_stage, 'Atendimento via WhatsApp', 'Não informado',
          coalesce((select max(position) + 1 from public.crm_oportunidades where stage_id = v_stage), 0))
  returning id into v_opp;

  perform public.crm_log_activity(new.organization_id, new.id, null, 'opportunity_created', 'Entrou no funil (primeira mensagem pelo WhatsApp).', null, v_opp);
  return new;
end $$;

drop trigger if exists crm_contatos_auto_opportunity on public.crm_contatos;
create trigger crm_contatos_auto_opportunity after insert on public.crm_contatos
  for each row execute function public.crm_auto_opportunity();

-- Contatos que já chegaram pelo WhatsApp e ainda não estão no funil.
with pending as (
  select c.id as contact_id, c.organization_id, c.created_at, p.id as pipeline_id,
         (select e.id from public.crm_etapas e where e.pipeline_id = p.id and e.kind = 'open' order by e.position limit 1) as stage_id,
         row_number() over (partition by p.id order by c.created_at) - 1 as pos
    from public.crm_contatos c
    join public.crm_pipelines p on p.organization_id = c.organization_id and p.is_default
   where coalesce(c.source->>'source', '') = ''
     and not exists (select 1 from public.crm_oportunidades o where o.contact_id = c.id and o.pipeline_id = p.id)
), created as (
  insert into public.crm_oportunidades(organization_id, contact_id, pipeline_id, stage_id, title, source, position, stage_entered_at, created_at, updated_at)
  select organization_id, contact_id, pipeline_id, stage_id, 'Atendimento via WhatsApp', 'Não informado',
         pos + coalesce((select max(position) + 1 from public.crm_oportunidades o where o.stage_id = pending.stage_id), 0),
         created_at, created_at, created_at
    from pending where stage_id is not null
  returning id, organization_id, contact_id, created_at
)
insert into public.crm_atividades(organization_id, contact_id, opportunity_id, actor_type, actor_id, actor_name, type, description, created_at)
select organization_id, contact_id, id, 'system', null, 'Sistema', 'opportunity_created', 'Entrou no funil (primeira mensagem pelo WhatsApp).', created_at
  from created;
