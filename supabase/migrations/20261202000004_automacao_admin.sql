-- ════════════════════════════════════════════════════════════════════
-- Metrica CRM · 0004 · IA, automações, follow-ups, integrações e auditoria
-- crm_followups NÃO substitui a tabela legada follow_up: guarda a referência
-- (legacy_followup_reference) para leitura/controle a partir do CRM.
-- ════════════════════════════════════════════════════════════════════

create table if not exists public.crm_automacoes (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations(id) on delete cascade,
  name              text not null,
  description       text,
  trigger           text not null,
  action            text not null,
  status            text not null default 'draft' check (status in ('active','paused','draft')),
  n8n_workflow_id   text,
  n8n_workflow_name text,
  config            jsonb not null default '{}'::jsonb,
  created_at        timestamptz not null default now()
);

create table if not exists public.crm_automacao_execucoes (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  automation_id    uuid not null references public.crm_automacoes(id) on delete cascade,
  n8n_execution_id text,
  status           text not null check (status in ('success','error','running')),
  error            text,
  started_at       timestamptz not null default now(),
  finished_at      timestamptz,
  unique (automation_id, n8n_execution_id)
);

create table if not exists public.crm_followups (
  id                         uuid primary key default gen_random_uuid(),
  organization_id            uuid not null references public.organizations(id) on delete cascade,
  contact_id                 uuid not null references public.crm_contatos(id) on delete cascade,
  assigned_user_id           uuid references auth.users(id) on delete set null,
  type                       text not null check (type in ('manual','automated','ai')),
  status                     text not null default 'scheduled' check (status in ('pending','scheduled','running','done','paused','cancelled','failed')),
  reason                     text not null,
  planned_message            text not null,
  attempts                   smallint not null default 0,
  max_attempts               smallint not null default 3,
  scheduled_at               timestamptz not null,
  last_contact_at            timestamptz,
  respect_human_handling     boolean not null default true, -- não envia se o contato estiver com humano
  paused_by_takeover         boolean not null default false,
  legacy_followup_reference  text,                            -- chave da linha em follow_up
  history                    jsonb not null default '[]'::jsonb,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now()
);
create index if not exists crm_followups_due_idx on public.crm_followups(status, scheduled_at) where status in ('pending','scheduled');

-- Metadados de integração por organização. Segredos NÃO ficam aqui:
-- secret_ref aponta para o Supabase Vault (vault.secrets), lido só por Edge Functions.
create table if not exists public.crm_integracoes (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  key              text not null,
  name             text not null,
  description      text,
  category         text not null,
  status           text not null default 'not_verified' check (status in ('connected','disconnected','pending_setup','error','not_verified')),
  note             text,
  secret_ref       text,
  last_checked_at  timestamptz,
  unique (organization_id, key)
);

create table if not exists public.crm_configuracoes (
  organization_id  uuid primary key references public.organizations(id) on delete cascade,
  business_hours   jsonb not null default '{}'::jsonb,
  notifications    jsonb not null default '{}'::jsonb,
  retention_months integer not null default 24 check (retention_months between 1 and 120),
  security         jsonb not null default '{}'::jsonb,
  updated_at       timestamptz not null default now()
);

-- Auditoria imutável
create table if not exists public.crm_auditoria (
  id               bigint generated always as identity primary key,
  organization_id  uuid references public.organizations(id) on delete set null,
  user_id          uuid,
  action           text not null,
  entity           text not null,
  entity_id        text,
  before_state     jsonb,
  after_state      jsonb,
  result           text not null default 'success' check (result in ('success','denied','error')),
  trace_id         text,
  created_at       timestamptz not null default now()
);
create index if not exists crm_auditoria_org_idx on public.crm_auditoria(organization_id, created_at desc);

-- Registro bruto de webhooks recebidos (deduplicação e reprocessamento)
create table if not exists public.crm_webhook_events (
  id               bigint generated always as identity primary key,
  organization_id  uuid references public.organizations(id) on delete set null,
  source           text not null,                -- 'evolution', 'n8n', ...
  event_type       text not null,
  idempotency_key  text not null,
  payload          jsonb not null,
  processed_at     timestamptz,
  error            text,
  received_at      timestamptz not null default now(),
  unique (source, idempotency_key)
);

-- Rate limit simples por usuário/ação (usado pela Edge Function)
create table if not exists public.crm_rate_limits (
  user_id    uuid not null,
  action     text not null,
  window_at  timestamptz not null,
  hits       integer not null default 0,
  primary key (user_id, action, window_at)
);

-- ───────── RLS ─────────
do $$
declare t text;
begin
  foreach t in array array['crm_automacoes','crm_automacao_execucoes','crm_followups','crm_integracoes','crm_configuracoes','crm_auditoria','crm_webhook_events','crm_rate_limits']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

drop policy if exists auto_read on public.crm_automacoes;
create policy auto_read on public.crm_automacoes for select using (public.has_permission(organization_id,'automations.view'));
drop policy if exists autoexec_read on public.crm_automacao_execucoes;
create policy autoexec_read on public.crm_automacao_execucoes for select using (public.has_permission(organization_id,'automations.view'));
drop policy if exists fu_read on public.crm_followups;
create policy fu_read on public.crm_followups for select using (public.is_org_member(organization_id));
-- Escrita em follow-ups via Edge Function (schedule/pause/cancel/reschedule) → n8n.
drop policy if exists integ_read on public.crm_integracoes;
create policy integ_read on public.crm_integracoes for select using (public.has_permission(organization_id,'integrations.view'));
-- secret_ref nunca é legível pelo navegador: revoga o SELECT da tabela e concede só as colunas públicas.
revoke select on public.crm_integracoes from authenticated, anon;
grant select (id, organization_id, key, name, description, category, status, note, last_checked_at) on public.crm_integracoes to authenticated;
drop policy if exists cfg_read on public.crm_configuracoes;
create policy cfg_read on public.crm_configuracoes for select using (public.is_org_member(organization_id));
drop policy if exists cfg_write on public.crm_configuracoes;
create policy cfg_write on public.crm_configuracoes for update using (public.has_permission(organization_id,'settings.manage'));
drop policy if exists audit_read on public.crm_auditoria;
create policy audit_read on public.crm_auditoria for select using (public.has_permission(organization_id,'settings.manage') or public.is_platform_admin());
-- crm_webhook_events e crm_rate_limits: sem policies → acessíveis apenas pela service role.

-- ───────── Trigger genérico de auditoria ─────────
create or replace function public.audit_row()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.crm_auditoria(organization_id, user_id, action, entity, entity_id, before_state, after_state)
  values (
    coalesce(new.organization_id, old.organization_id),
    auth.uid(),
    lower(tg_op),
    tg_table_name,
    coalesce(new.id, old.id)::text,
    case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) - array['ai_insights','metadata'] end,
    case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) - array['ai_insights','metadata'] end
  );
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['crm_contatos','crm_oportunidades','crm_followups','organization_members','crm_conexoes','crm_agentes']
  loop
    execute format('drop trigger if exists trg_audit on public.%I', t);
    execute format('create trigger trg_audit after insert or update or delete on public.%I for each row execute function public.audit_row()', t);
  end loop;
end $$;

-- ───────── Realtime (respeita RLS) ─────────
do $$
declare t text;
begin
  foreach t in array array['crm_mensagens','crm_conversas','crm_oportunidades','crm_notificacoes','crm_followups','crm_tarefas']
  loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ───────── Storage: mídias privadas por organização ─────────
insert into storage.buckets (id, name, public) values ('crm-media', 'crm-media', false)
on conflict (id) do nothing;
-- Caminho: {organization_id}/{conversation_id}/{arquivo}
drop policy if exists crm_media_read on storage.objects;
create policy crm_media_read on storage.objects for select
  using (bucket_id = 'crm-media' and public.is_org_member(((storage.foldername(name))[1])::uuid));
drop policy if exists crm_media_upload on storage.objects;
create policy crm_media_upload on storage.objects for insert
  with check (bucket_id = 'crm-media' and public.has_permission(((storage.foldername(name))[1])::uuid, 'inbox.reply'));
