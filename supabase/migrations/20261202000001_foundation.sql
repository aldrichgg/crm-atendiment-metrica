-- ════════════════════════════════════════════════════════════════════
-- Metrica CRM · 0001 · Fundação multiempresa
-- NÃO DESTRUTIVA: apenas CREATE ... IF NOT EXISTS. Não altera, renomeia ou
-- remove tabelas existentes (contatos_agente, follow_up, memória, documentos).
-- Executar SOMENTE após a inspeção descrita em docs/DATABASE.md.
-- ════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ───────── Organizações ─────────
create table if not exists public.organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) between 2 and 120),
  slug        text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  logo_url    text,
  status      text not null default 'active' check (status in ('active','suspended')),
  plan        text check (plan in ('starter','professional','enterprise')),
  timezone    text not null default 'America/Sao_Paulo',
  limits      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ───────── Perfis (1:1 com auth.users) ─────────
create table if not exists public.profiles (
  id                uuid primary key references auth.users(id) on delete cascade,
  full_name         text not null default '',
  email             text not null,
  avatar_url        text,
  job_title         text,
  is_platform_admin boolean not null default false,
  preferences       jsonb not null default '{"theme":"dark"}'::jsonb,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- ───────── Papéis e permissões ─────────
create table if not exists public.roles (
  key   text primary key check (key in ('superadmin','org_admin','manager','agent','specialist')),
  label text not null
);

create table if not exists public.permissions (
  key         text primary key,
  description text
);

create table if not exists public.role_permissions (
  role_key       text not null references public.roles(key) on delete cascade,
  permission_key text not null references public.permissions(key) on delete cascade,
  primary key (role_key, permission_key)
);

create table if not exists public.organization_members (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  user_id          uuid not null references auth.users(id) on delete cascade,
  role             text not null references public.roles(key),
  department_ids   uuid[] not null default '{}',
  availability     text not null default 'offline' check (availability in ('online','away','busy','offline')),
  active           boolean not null default true,
  last_activity_at timestamptz,
  created_at       timestamptz not null default now(),
  unique (organization_id, user_id)
);
create index if not exists organization_members_user_idx on public.organization_members(user_id) where active;

-- ───────── Funções auxiliares de autorização ─────────
-- SECURITY DEFINER + search_path fixo: usadas pelas políticas RLS sem recursão.
create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_platform_admin from public.profiles where id = auth.uid()), false);
$$;

create or replace function public.is_org_member(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organization_members m
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = p_org and m.user_id = auth.uid() and m.active and o.status = 'active'
  );
$$;

create or replace function public.org_role(p_org uuid)
returns text language sql stable security definer set search_path = public as $$
  select m.role from public.organization_members m
  where m.organization_id = p_org and m.user_id = auth.uid() and m.active;
$$;

create or replace function public.has_permission(p_org uuid, p_permission text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organization_members m
    join public.role_permissions rp on rp.role_key = m.role
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = p_org and m.user_id = auth.uid() and m.active
      and o.status = 'active' and rp.permission_key = p_permission
  );
$$;

-- updated_at automático
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists trg_org_touch on public.organizations;
create trigger trg_org_touch before update on public.organizations for each row execute function public.touch_updated_at();
drop trigger if exists trg_profiles_touch on public.profiles;
create trigger trg_profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();

-- ───────── RLS ─────────
alter table public.organizations        enable row level security;
alter table public.profiles             enable row level security;
alter table public.organization_members enable row level security;
alter table public.roles                enable row level security;
alter table public.permissions          enable row level security;
alter table public.role_permissions     enable row level security;

drop policy if exists org_select on public.organizations;
create policy org_select on public.organizations for select
  using (public.is_org_member(id) or public.is_platform_admin());
drop policy if exists org_admin_write on public.organizations;
create policy org_admin_write on public.organizations for update
  using (public.has_permission(id, 'settings.manage') or public.is_platform_admin());
-- Criação/suspensão de organizações: apenas platform admin (via Edge Function com service role).

drop policy if exists profiles_self on public.profiles;
create policy profiles_self on public.profiles for select
  using (
    id = auth.uid()
    or public.is_platform_admin()
    or exists (
      select 1 from public.organization_members a
      join public.organization_members b on a.organization_id = b.organization_id
      where a.user_id = auth.uid() and a.active and b.user_id = profiles.id
    )
  );
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update
  using (id = auth.uid())
  with check (id = auth.uid() and is_platform_admin = (select p.is_platform_admin from public.profiles p where p.id = auth.uid()));

drop policy if exists members_select on public.organization_members;
create policy members_select on public.organization_members for select
  using (public.is_org_member(organization_id) or user_id = auth.uid() or public.is_platform_admin());
drop policy if exists members_manage on public.organization_members;
create policy members_manage on public.organization_members for all
  using (public.has_permission(organization_id, 'team.manage'))
  with check (public.has_permission(organization_id, 'team.manage') and role <> 'superadmin');

drop policy if exists catalog_read_roles on public.roles;
create policy catalog_read_roles on public.roles for select using (auth.role() = 'authenticated');
drop policy if exists catalog_read_perms on public.permissions;
create policy catalog_read_perms on public.permissions for select using (auth.role() = 'authenticated');
drop policy if exists catalog_read_rp on public.role_permissions;
create policy catalog_read_rp on public.role_permissions for select using (auth.role() = 'authenticated');

-- ───────── Catálogo inicial (idempotente) ─────────
insert into public.roles(key, label) values
  ('superadmin','Superadministrador Metrica IA'),
  ('org_admin','Administrador'),
  ('manager','Gestor'),
  ('agent','Atendente'),
  ('specialist','Especialista')
on conflict (key) do nothing;

insert into public.permissions(key) values
  ('inbox.view'),('inbox.reply'),('inbox.takeover'),('inbox.transfer'),('inbox.supervise_all'),
  ('crm.view'),('crm.edit'),('crm.configure'),
  ('contacts.view'),('contacts.edit'),('contacts.import'),('contacts.export'),('contacts.merge'),
  ('followups.manage'),('tasks.manage'),
  ('agents.view'),('agents.manage'),('automations.view'),('automations.manage'),
  ('reports.view'),('marketing.view'),
  ('team.view'),('team.manage'),('departments.manage'),
  ('integrations.view'),('integrations.manage'),('settings.manage'),('platform.admin')
on conflict (key) do nothing;

-- Mapa espelhado de src/config/permissions.ts
insert into public.role_permissions(role_key, permission_key)
select 'superadmin', key from public.permissions
on conflict do nothing;
insert into public.role_permissions(role_key, permission_key)
select 'org_admin', key from public.permissions where key <> 'platform.admin'
on conflict do nothing;
insert into public.role_permissions(role_key, permission_key)
select 'manager', key from public.permissions
where key not in ('platform.admin','settings.manage','integrations.manage','team.manage','agents.manage','automations.manage','crm.configure')
on conflict do nothing;
insert into public.role_permissions(role_key, permission_key)
select 'agent', unnest(array['inbox.view','inbox.reply','inbox.takeover','inbox.transfer','crm.view','crm.edit','contacts.view','contacts.edit','followups.manage','tasks.manage','agents.view'])
on conflict do nothing;
insert into public.role_permissions(role_key, permission_key)
select 'specialist', unnest(array['inbox.view','inbox.reply','inbox.takeover','crm.view','crm.edit','contacts.view','contacts.edit','tasks.manage','followups.manage'])
on conflict do nothing;

-- Perfil criado automaticamente para novos usuários (convidados).
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
