-- ════════════════════════════════════════════════════════════════════
-- Metrica CRM · 0002 · Atendimento (contatos, conversas, mensagens)
-- Tabelas NOVAS com prefixo crm_. O vínculo com contatos_agente é feito por
-- legacy_contact_reference (= contatos_agente.user_number) — sem FK, pois o
-- tipo/chave real da tabela legada deve ser confirmado na inspeção.
-- ════════════════════════════════════════════════════════════════════

create table if not exists public.crm_departamentos (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  name             text not null,
  description      text,
  color            text not null default '#7424E7',
  distribution     text not null default 'manual' check (distribution in ('manual','round_robin','available','least_busy','n8n_rule')),
  business_hours   jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  unique (organization_id, name)
);

create table if not exists public.crm_agentes (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations(id) on delete cascade,
  name               text not null,
  description        text,
  role_label         text,
  department_id      uuid references public.crm_departamentos(id) on delete set null,
  status             text not null default 'not_verified' check (status in ('active','paused','error','not_verified')),
  n8n_workflow_id    text not null,
  n8n_workflow_name  text not null,
  legacy_agent_value text not null default 'recepcionista', -- valor usado em contatos_agente.agente
  capabilities       jsonb not null default '{"toggle_status":false,"rename":false,"edit_schedule":false,"edit_prompt":false}'::jsonb,
  last_activity_at   timestamptz,
  created_at         timestamptz not null default now(),
  unique (organization_id, n8n_workflow_id) -- evita duplicar agentes existentes
);

-- Instâncias da Evolution API. A API key NÃO fica aqui (ver crm_integracoes + Vault).
create table if not exists public.crm_conexoes (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  name             text not null,
  provider         text not null default 'evolution_api',
  instance_name    text not null,
  phone_number     text,
  status           text not null default 'not_verified' check (status in ('connected','disconnected','pending_setup','error','not_verified')),
  department_id    uuid references public.crm_departamentos(id) on delete set null,
  agent_id         uuid references public.crm_agentes(id) on delete set null,
  last_checked_at  timestamptz,
  created_at       timestamptz not null default now(),
  unique (provider, instance_name) -- uma instância pertence a uma única organização
);
alter table public.crm_agentes add column if not exists connection_id uuid references public.crm_conexoes(id) on delete set null;

create table if not exists public.crm_contatos (
  id                        uuid primary key default gen_random_uuid(),
  organization_id           uuid not null references public.organizations(id) on delete cascade,
  legacy_contact_reference  text,              -- contatos_agente.user_number
  name                      text not null default '',
  phone                     text not null check (phone ~ '^[0-9]{8,15}$'), -- E.164 sem '+'
  whatsapp_jid              text,              -- remoteJid retornado pela Evolution API
  email                     text,
  company                   text,
  avatar_url                text,
  source                    jsonb not null default '{}'::jsonb, -- origem + UTMs + IDs de campanha
  assigned_user_id          uuid references auth.users(id) on delete set null,
  department_id             uuid references public.crm_departamentos(id) on delete set null,
  ai_enabled                boolean not null default true,
  priority                  text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  ai_insights               jsonb,
  metadata                  jsonb not null default '{}'::jsonb,
  last_interaction_at       timestamptz,
  next_followup_at          timestamptz,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  unique (organization_id, phone)
);
create index if not exists crm_contatos_org_last_idx on public.crm_contatos(organization_id, last_interaction_at desc);
create index if not exists crm_contatos_legacy_idx on public.crm_contatos(organization_id, legacy_contact_reference);
create index if not exists crm_contatos_name_trgm on public.crm_contatos using gin (name gin_trgm_ops);

create table if not exists public.crm_conversas (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations(id) on delete cascade,
  contact_id           uuid not null references public.crm_contatos(id) on delete cascade,
  connection_id        uuid references public.crm_conexoes(id) on delete set null,
  assigned_user_id     uuid references auth.users(id) on delete set null,
  department_id        uuid references public.crm_departamentos(id) on delete set null,
  agent_id             uuid references public.crm_agentes(id) on delete set null,
  channel              text not null default 'whatsapp',
  status               text not null default 'open' check (status in ('open','waiting','resolved')),
  priority             text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  handling_mode        text not null default 'ai' check (handling_mode in ('ai','human','unassigned')),
  handling_version     integer not null default 0, -- controle otimista de concorrência
  unread_count         integer not null default 0 check (unread_count >= 0),
  muted                boolean not null default false,
  last_message_preview text not null default '',
  last_message_sender  text,
  last_message_at      timestamptz not null default now(),
  last_inbound_at      timestamptz,
  opened_at            timestamptz not null default now(),
  resolved_at          timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
-- No máximo uma conversa aberta por contato e conexão
create unique index if not exists crm_conversas_one_open on public.crm_conversas(organization_id, contact_id, connection_id) where status <> 'resolved';
create index if not exists crm_conversas_inbox_idx on public.crm_conversas(organization_id, status, last_message_at desc);
create index if not exists crm_conversas_assignee_idx on public.crm_conversas(organization_id, assigned_user_id) where status <> 'resolved';

create table if not exists public.crm_mensagens (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations(id) on delete cascade,
  conversation_id     uuid not null references public.crm_conversas(id) on delete cascade,
  contact_id          uuid not null references public.crm_contatos(id) on delete cascade,
  connection_id       uuid references public.crm_conexoes(id) on delete set null,
  external_message_id text,
  client_message_id   uuid,
  direction           text not null check (direction in ('inbound','outbound')),
  sender_type         text not null check (sender_type in ('contact','ai','human','system')),
  sender_id           uuid,
  message_type        text not null check (message_type in ('text','image','audio','video','document','note','event')),
  content             text not null default '',
  media_path          text,   -- caminho no Storage privado (URL assinada gerada sob demanda)
  media_url           text,   -- apenas para mídias públicas/temporárias do provedor
  media_mimetype      text,
  media_filename      text,
  media_size          bigint,
  quoted_message_id   uuid references public.crm_mensagens(id) on delete set null,
  forwarded           boolean not null default false,
  status              text not null default 'pending' check (status in ('pending','sent','delivered','read','failed')),
  error               text,
  metadata            jsonb not null default '{}'::jsonb,
  sent_at             timestamptz,
  delivered_at        timestamptz,
  read_at             timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  -- notas internas nunca são enviadas
  constraint crm_mensagens_note_internal check (message_type <> 'note' or (external_message_id is null and direction = 'outbound'))
);
-- Deduplicação por organização + conexão + id externo
create unique index if not exists crm_mensagens_dedupe on public.crm_mensagens(organization_id, connection_id, external_message_id) where external_message_id is not null;
-- Idempotência de envio
create unique index if not exists crm_mensagens_idem on public.crm_mensagens(organization_id, client_message_id) where client_message_id is not null;
create index if not exists crm_mensagens_conv_idx on public.crm_mensagens(conversation_id, created_at desc);

create table if not exists public.crm_respostas_rapidas (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  title            text not null,
  shortcut         text not null check (shortcut ~ '^[a-z0-9_-]{1,30}$'),
  category         text not null default 'Geral',
  content          text not null,
  visibility       text not null default 'organization' check (visibility in ('organization','department','private')),
  department_id    uuid references public.crm_departamentos(id) on delete cascade,
  created_by       uuid not null references auth.users(id),
  created_at       timestamptz not null default now(),
  unique (organization_id, shortcut, created_by)
);

create table if not exists public.crm_notificacoes (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  user_id          uuid not null references auth.users(id) on delete cascade,
  type             text not null,
  title            text not null,
  body             text not null default '',
  link             text,
  read             boolean not null default false,
  created_at       timestamptz not null default now()
);
create index if not exists crm_notificacoes_user_idx on public.crm_notificacoes(user_id, organization_id, created_at desc);

-- Estado do atendimento (assumir, devolver, transferir, finalizar…)
create table if not exists public.crm_eventos_atendimento (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id) on delete cascade,
  conversation_id  uuid not null references public.crm_conversas(id) on delete cascade,
  type             text not null,
  actor_type       text not null check (actor_type in ('user','ai','system')),
  actor_id         uuid,
  from_state       jsonb,
  to_state         jsonb,
  trace_id         text,
  created_at       timestamptz not null default now()
);

-- touch triggers
drop trigger if exists trg_contatos_touch on public.crm_contatos;
create trigger trg_contatos_touch before update on public.crm_contatos for each row execute function public.touch_updated_at();
drop trigger if exists trg_conversas_touch on public.crm_conversas;
create trigger trg_conversas_touch before update on public.crm_conversas for each row execute function public.touch_updated_at();
drop trigger if exists trg_mensagens_touch on public.crm_mensagens;
create trigger trg_mensagens_touch before update on public.crm_mensagens for each row execute function public.touch_updated_at();

-- ───────── RLS ─────────
do $$
declare t text;
begin
  foreach t in array array['crm_departamentos','crm_agentes','crm_conexoes','crm_contatos','crm_conversas','crm_mensagens','crm_respostas_rapidas','crm_notificacoes','crm_eventos_atendimento']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Leitura geral por membros da organização
drop policy if exists dep_read on public.crm_departamentos;
create policy dep_read on public.crm_departamentos for select using (public.is_org_member(organization_id));
drop policy if exists dep_write on public.crm_departamentos;
create policy dep_write on public.crm_departamentos for all using (public.has_permission(organization_id,'departments.manage')) with check (public.has_permission(organization_id,'departments.manage'));

drop policy if exists agent_read on public.crm_agentes;
create policy agent_read on public.crm_agentes for select using (public.has_permission(organization_id,'agents.view'));
-- Escrita em agentes somente via Edge Function (service role) após autorização.

drop policy if exists conn_read on public.crm_conexoes;
create policy conn_read on public.crm_conexoes for select using (public.is_org_member(organization_id));

drop policy if exists contact_read on public.crm_contatos;
create policy contact_read on public.crm_contatos for select using (public.has_permission(organization_id,'contacts.view'));
drop policy if exists contact_insert on public.crm_contatos;
create policy contact_insert on public.crm_contatos for insert with check (public.has_permission(organization_id,'contacts.edit'));
drop policy if exists contact_update on public.crm_contatos;
create policy contact_update on public.crm_contatos for update using (public.has_permission(organization_id,'contacts.edit')) with check (public.has_permission(organization_id,'contacts.edit'));
-- ai_enabled é alterado somente pelo fluxo de takeover/release (RPC), nunca direto pelo navegador.
-- Revoga o UPDATE da tabela inteira e concede apenas as colunas editáveis.
revoke update on public.crm_contatos from authenticated;
grant update (name, email, company, avatar_url, assigned_user_id, department_id, priority, metadata, source, next_followup_at) on public.crm_contatos to authenticated;

-- Conversas: supervisores veem tudo; demais, as próprias, não atribuídas ou com IA.
drop policy if exists conv_read on public.crm_conversas;
create policy conv_read on public.crm_conversas for select using (
  public.has_permission(organization_id,'inbox.view') and (
    public.has_permission(organization_id,'inbox.supervise_all')
    or assigned_user_id is null or assigned_user_id = auth.uid() or handling_mode = 'ai'
  )
);
drop policy if exists conv_update_light on public.crm_conversas;
create policy conv_update_light on public.crm_conversas for update
  using (public.has_permission(organization_id,'inbox.reply'))
  with check (public.has_permission(organization_id,'inbox.reply'));
-- Estado do atendimento (handling_mode, assigned_user_id, agent_id, status) só muda via RPC SECURITY DEFINER.
revoke update on public.crm_conversas from authenticated;
grant update (priority, muted, unread_count) on public.crm_conversas to authenticated;

drop policy if exists msg_read on public.crm_mensagens;
create policy msg_read on public.crm_mensagens for select using (
  exists (select 1 from public.crm_conversas c where c.id = conversation_id)  -- herda o RLS de crm_conversas
);
-- Inserção de mensagens: apenas backend (n8n/Edge Function com service role) e notas via RPC.

drop policy if exists qr_read on public.crm_respostas_rapidas;
create policy qr_read on public.crm_respostas_rapidas for select using (
  public.is_org_member(organization_id) and (visibility = 'organization' or created_by = auth.uid()
    or (visibility = 'department' and exists (select 1 from public.organization_members m where m.organization_id = crm_respostas_rapidas.organization_id and m.user_id = auth.uid() and department_id = any(m.department_ids))))
);
drop policy if exists qr_write on public.crm_respostas_rapidas;
create policy qr_write on public.crm_respostas_rapidas for all using (created_by = auth.uid() or public.has_permission(organization_id,'settings.manage')) with check (public.is_org_member(organization_id));

drop policy if exists notif_own on public.crm_notificacoes;
create policy notif_own on public.crm_notificacoes for select using (user_id = auth.uid() and public.is_org_member(organization_id));
drop policy if exists notif_mark on public.crm_notificacoes;
create policy notif_mark on public.crm_notificacoes for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists ev_read on public.crm_eventos_atendimento;
create policy ev_read on public.crm_eventos_atendimento for select using (exists (select 1 from public.crm_conversas c where c.id = conversation_id));
