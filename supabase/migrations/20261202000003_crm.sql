-- ════════════════════════════════════════════════════════════════════
-- Metrica CRM · 0003 · CRM comercial
-- Etapa comercial (crm_oportunidades.stage_id) é independente do estado do
-- atendimento (crm_conversas.status/handling_mode).
-- ════════════════════════════════════════════════════════════════════

create table if not exists public.crm_pipelines (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  name             text not null,
  is_default       boolean not null default false,
  created_at       timestamptz not null default now(),
  unique (organization_id, name)
);
create unique index if not exists crm_pipelines_one_default on public.crm_pipelines(organization_id) where is_default;

create table if not exists public.crm_etapas (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  pipeline_id      uuid not null references public.crm_pipelines(id) on delete cascade,
  name             text not null,
  color            text not null default '#7424E7',
  position         integer not null,
  kind             text not null default 'open' check (kind in ('open','won','lost')),
  automation_hook  text, -- identificador do gatilho no n8n (opcional)
  created_at       timestamptz not null default now(),
  unique (pipeline_id, position) deferrable initially deferred
);

create table if not exists public.crm_oportunidades (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations(id) on delete cascade,
  contact_id          uuid not null references public.crm_contatos(id) on delete cascade,
  pipeline_id         uuid not null references public.crm_pipelines(id) on delete cascade,
  stage_id            uuid not null references public.crm_etapas(id),
  assigned_user_id    uuid references auth.users(id) on delete set null,
  title               text not null,
  estimated_value     numeric(14,2) not null default 0 check (estimated_value >= 0),
  probability         smallint not null default 10 check (probability between 0 and 100),
  expected_close_date date,
  source              text,
  status              text not null default 'open' check (status in ('open','won','lost')),
  lost_reason         text,
  position            integer not null default 0,
  stage_entered_at    timestamptz not null default now(),
  version             integer not null default 0, -- concorrência otimista no drag & drop
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint crm_oport_lost_reason check (status <> 'lost' or lost_reason is not null)
);
create index if not exists crm_oport_board_idx on public.crm_oportunidades(organization_id, pipeline_id, stage_id, position);
create index if not exists crm_oport_contact_idx on public.crm_oportunidades(contact_id);

create table if not exists public.crm_tags (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  name             text not null,
  color            text not null default '#7424E7',
  unique (organization_id, name)
);

create table if not exists public.crm_contato_tags (
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  contact_id       uuid not null references public.crm_contatos(id) on delete cascade,
  tag_id           uuid not null references public.crm_tags(id) on delete cascade,
  created_at       timestamptz not null default now(),
  primary key (contact_id, tag_id)
);

create table if not exists public.crm_notas (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  contact_id       uuid not null references public.crm_contatos(id) on delete cascade,
  opportunity_id   uuid references public.crm_oportunidades(id) on delete cascade,
  conversation_id  uuid references public.crm_conversas(id) on delete set null,
  author_id        uuid not null default auth.uid() references auth.users(id),
  content          text not null check (length(content) between 1 and 10000),
  created_at       timestamptz not null default now()
);

create table if not exists public.crm_tarefas (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  title            text not null,
  description      text,
  kind             text not null default 'task' check (kind in ('task','call','meeting','followup')),
  contact_id       uuid references public.crm_contatos(id) on delete cascade,
  opportunity_id   uuid references public.crm_oportunidades(id) on delete cascade,
  assigned_user_id uuid not null references auth.users(id),
  priority         text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  due_at           timestamptz not null,
  reminder_at      timestamptz,
  status           text not null default 'pending' check (status in ('pending','done')),
  completed_at     timestamptz,
  external_calendar_id text, -- reservado para Google Calendar (não implementado)
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now()
);
create index if not exists crm_tarefas_due_idx on public.crm_tarefas(organization_id, status, due_at);

create table if not exists public.crm_atividades (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  contact_id       uuid references public.crm_contatos(id) on delete cascade,
  opportunity_id   uuid references public.crm_oportunidades(id) on delete cascade,
  conversation_id  uuid references public.crm_conversas(id) on delete set null,
  actor_type       text not null check (actor_type in ('user','ai','system')),
  actor_id         uuid,
  actor_name       text not null,
  type             text not null,
  description      text not null,
  created_at       timestamptz not null default now()
);
create index if not exists crm_atividades_contact_idx on public.crm_atividades(contact_id, created_at desc);

create table if not exists public.crm_campos_personalizados (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  entity           text not null check (entity in ('contact','opportunity')),
  key              text not null check (key ~ '^[a-z0-9_]{1,40}$'),
  label            text not null,
  type             text not null check (type in ('text','number','date','select','boolean')),
  options          jsonb,
  position         integer not null default 0,
  unique (organization_id, entity, key)
);

create table if not exists public.crm_valores_campos (
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  field_id         uuid not null references public.crm_campos_personalizados(id) on delete cascade,
  entity_id        uuid not null,
  value            jsonb,
  updated_at       timestamptz not null default now(),
  primary key (field_id, entity_id)
);

drop trigger if exists trg_oport_touch on public.crm_oportunidades;
create trigger trg_oport_touch before update on public.crm_oportunidades for each row execute function public.touch_updated_at();

-- ───────── RLS ─────────
do $$
declare t text;
begin
  foreach t in array array['crm_pipelines','crm_etapas','crm_oportunidades','crm_tags','crm_contato_tags','crm_notas','crm_tarefas','crm_atividades','crm_campos_personalizados','crm_valores_campos']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select using (public.is_org_member(organization_id))', t || '_read', t);
  end loop;
end $$;

drop policy if exists pipe_cfg on public.crm_pipelines;
create policy pipe_cfg on public.crm_pipelines for all using (public.has_permission(organization_id,'crm.configure')) with check (public.has_permission(organization_id,'crm.configure'));
drop policy if exists stage_cfg on public.crm_etapas;
create policy stage_cfg on public.crm_etapas for all using (public.has_permission(organization_id,'crm.configure')) with check (public.has_permission(organization_id,'crm.configure'));

drop policy if exists opp_write on public.crm_oportunidades;
create policy opp_write on public.crm_oportunidades for insert with check (public.has_permission(organization_id,'crm.edit'));
drop policy if exists opp_update on public.crm_oportunidades;
create policy opp_update on public.crm_oportunidades for update using (public.has_permission(organization_id,'crm.edit')) with check (public.has_permission(organization_id,'crm.edit'));
-- Mudança de etapa passa pela RPC crm_move_opportunity (histórico + automações):
revoke update on public.crm_oportunidades from authenticated;
grant update (title, estimated_value, probability, expected_close_date, assigned_user_id) on public.crm_oportunidades to authenticated;

drop policy if exists tags_cfg on public.crm_tags;
create policy tags_cfg on public.crm_tags for all using (public.has_permission(organization_id,'settings.manage')) with check (public.has_permission(organization_id,'settings.manage'));
drop policy if exists ctags_write on public.crm_contato_tags;
create policy ctags_write on public.crm_contato_tags for all using (public.has_permission(organization_id,'contacts.edit')) with check (public.has_permission(organization_id,'contacts.edit'));

drop policy if exists notes_insert on public.crm_notas;
create policy notes_insert on public.crm_notas for insert with check (public.has_permission(organization_id,'contacts.edit') and author_id = auth.uid());
drop policy if exists notes_own_update on public.crm_notas;
create policy notes_own_update on public.crm_notas for update using (author_id = auth.uid());

drop policy if exists tasks_write on public.crm_tarefas;
create policy tasks_write on public.crm_tarefas for all using (public.has_permission(organization_id,'tasks.manage')) with check (public.has_permission(organization_id,'tasks.manage'));

drop policy if exists fields_cfg on public.crm_campos_personalizados;
create policy fields_cfg on public.crm_campos_personalizados for all using (public.has_permission(organization_id,'settings.manage')) with check (public.has_permission(organization_id,'settings.manage'));
drop policy if exists values_write on public.crm_valores_campos;
create policy values_write on public.crm_valores_campos for all using (public.has_permission(organization_id,'contacts.edit')) with check (public.has_permission(organization_id,'contacts.edit'));
-- crm_atividades: somente inserção via RPC/backend (sem policy de escrita).
