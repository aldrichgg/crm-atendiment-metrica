-- ════════════════════════════════════════════════════════════════════
-- Ações administrativas reais (Equipe, Configurações, Admin)
--  1. organizations: plano, limites, status e identificador só mudam pelo
--     super admin (o admin da organização edita nome e fuso horário).
--  2. organization_members: escrita só pelo servidor (crm-gateway, com as
--     regras de negócio: último admin, superadmin, a si mesmo…).
--  3. crm_configuracoes: uma linha por organização (criada automaticamente).
--  4. crm_set_my_availability: cada usuário define a própria disponibilidade.
-- ════════════════════════════════════════════════════════════════════

-- 1 ─ organizations
create or replace function public.crm_guard_org_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Chamadas com a service role (servidor) não têm auth.uid() e passam.
  if auth.uid() is not null and not public.is_platform_admin() then
    if new.plan is distinct from old.plan
       or new.limits is distinct from old.limits
       or new.status is distinct from old.status
       or new.slug is distinct from old.slug then
      raise exception 'Somente a equipe da plataforma altera plano, limites, status ou identificador.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_org_update on public.organizations;
create trigger trg_guard_org_update before update on public.organizations
  for each row execute function public.crm_guard_org_update();

-- 2 ─ organization_members: sem escrita direta pelo navegador
drop policy if exists members_manage on public.organization_members;

-- 3 ─ crm_configuracoes
insert into public.crm_configuracoes (organization_id)
select o.id from public.organizations o
where not exists (select 1 from public.crm_configuracoes c where c.organization_id = o.id);

create or replace function public.crm_org_defaults()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.crm_configuracoes (organization_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists trg_org_defaults on public.organizations;
create trigger trg_org_defaults after insert on public.organizations
  for each row execute function public.crm_org_defaults();

-- 4 ─ disponibilidade do próprio usuário
create or replace function public.crm_set_my_availability(p_org uuid, p_availability text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_availability not in ('online', 'away', 'busy', 'offline') then
    raise exception 'Disponibilidade inválida.' using errcode = '22023';
  end if;
  update public.organization_members
     set availability = p_availability, last_activity_at = now()
   where organization_id = p_org and user_id = auth.uid() and active;
  if not found then
    raise exception 'Você não faz parte desta organização.' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.crm_set_my_availability(uuid, text) from public, anon;
grant execute on function public.crm_set_my_availability(uuid, text) to authenticated;

notify pgrst, 'reload schema';
