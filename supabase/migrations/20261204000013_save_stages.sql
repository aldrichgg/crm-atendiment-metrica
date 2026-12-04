-- ════════════════════════════════════════════════════════════════════
-- Edição de etapas do funil (achado de QA M13: "Etapas → Salvar" não fazia nada).
-- Atômico: remove, renomeia, recolore e reordena numa transação só.
-- Roda como o usuário (security invoker): a policy stage_cfg exige crm.configure.
-- Etapa com oportunidades não pode ser removida.
-- ════════════════════════════════════════════════════════════════════

create or replace function public.crm_save_stages(p_pipeline uuid, p_stages jsonb)
returns setof public.crm_etapas language plpgsql security invoker set search_path = public as $$
declare v_org uuid; v_in_use text; v_count int;
begin
  select organization_id into v_org from public.crm_pipelines where id = p_pipeline;
  if v_org is null or not public.has_permission(v_org, 'crm.configure') then raise exception 'FORBIDDEN'; end if;
  if jsonb_typeof(p_stages) <> 'array' or jsonb_array_length(p_stages) = 0 then raise exception 'INVALID_PAYLOAD'; end if;
  v_count := jsonb_array_length(p_stages);
  if v_count > 30 then raise exception 'INVALID_PAYLOAD'; end if;
  if exists (select 1 from jsonb_array_elements(p_stages) s
              where coalesce(btrim(s->>'name'), '') = '' or length(s->>'name') > 60
                 or coalesce(s->>'kind', '') not in ('open','won','lost')
                 or coalesce(s->>'color', '') !~ '^#[0-9a-fA-F]{6}$') then
    raise exception 'INVALID_PAYLOAD';
  end if;
  if not exists (select 1 from jsonb_array_elements(p_stages) s where s->>'kind' = 'open') then raise exception 'INVALID_PAYLOAD'; end if;

  select string_agg(e.name, ', ') into v_in_use
    from public.crm_etapas e
   where e.pipeline_id = p_pipeline
     and e.id::text not in (select s->>'id' from jsonb_array_elements(p_stages) s where s ? 'id')
     and exists (select 1 from public.crm_oportunidades o where o.stage_id = e.id);
  if v_in_use is not null then raise exception 'STAGE_IN_USE:%', v_in_use; end if;

  delete from public.crm_etapas e
   where e.pipeline_id = p_pipeline
     and e.id::text not in (select s->>'id' from jsonb_array_elements(p_stages) s where s ? 'id');

  -- A unicidade de (pipeline, posição) é adiada até o fim da transação, então trocas de ordem funcionam.
  insert into public.crm_etapas(id, organization_id, pipeline_id, name, color, kind, position)
  select coalesce(nullif(s->>'id','')::uuid, gen_random_uuid()), v_org, p_pipeline, btrim(s->>'name'), s->>'color', s->>'kind', (ord - 1)::int
    from jsonb_array_elements(p_stages) with ordinality as t(s, ord)
  on conflict (id) do update
     set name = excluded.name, color = excluded.color, kind = excluded.kind, position = excluded.position
   where public.crm_etapas.pipeline_id = p_pipeline;

  return query select * from public.crm_etapas where pipeline_id = p_pipeline order by position;
end $$;

revoke all on function public.crm_save_stages(uuid, jsonb) from public, anon;
grant execute on function public.crm_save_stages(uuid, jsonb) to authenticated;
