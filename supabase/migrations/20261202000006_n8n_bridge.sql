-- ════════════════════════════════════════════════════════════════════
-- Metrica CRM · 0006 · Ponte n8n ↔ CRM
-- Funções chamadas pelo n8n via REST (/rest/v1/rpc/...) com a service role.
-- Todas são revogadas de anon/authenticated.
--
-- ATENÇÃO: crm_sync_legacy_agent escreve em contatos_agente usando as colunas
-- user_number e agente identificadas no workflow. Confirme os nomes e o
-- formato de user_number com supabase/inspect/00_inspect_existing_schema.sql
-- ANTES de aplicar. Formato dos eventos: Evolution API v2 (validar na versão
-- instalada — ver docs/N8N_SETUP.md).
-- ════════════════════════════════════════════════════════════════════

-- Extrai dígitos do JID (5512999999999@s.whatsapp.net → 5512999999999)
create or replace function public.crm_jid_to_phone(p_jid text)
returns text language sql immutable as $$
  select regexp_replace(split_part(coalesce(p_jid, ''), '@', 1), '\D', '', 'g');
$$;

-- Resolve o telefone de um JID vindo do workflow. Se for um JID @lid, usa o contato
-- já ingerido com essa referência (o telefone real veio de remoteJidAlt).
create or replace function public.crm_resolve_phone(p_org uuid, p_jid text)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select ct.phone from public.crm_contatos ct
      where ct.organization_id = p_org and ct.legacy_contact_reference = p_jid limit 1),
    public.crm_jid_to_phone(p_jid));
$$;

-- ───────── Ingestão de eventos da Evolution API ─────────
-- Chamada logo após o nó Webhook do workflow existente, ANTES do If1.
-- Idempotente (dedupe por external_message_id). Não dispara IA.
create or replace function public.crm_ingest_evolution(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_event text := lower(coalesce(p_payload->>'event', ''));
  v_instance text := p_payload->>'instance';
  d jsonb := coalesce(p_payload->'data', '{}'::jsonb);
  v_conn public.crm_conexoes;
  v_raw_jid text; v_jid text; v_phone text; v_from_me boolean; v_ext text; v_msg jsonb;
  v_type text := 'text'; v_content text := ''; v_mime text; v_file text;
  v_sender text; v_id uuid; v_status text; v_ts timestamptz;
begin
  select * into v_conn from public.crm_conexoes where instance_name = v_instance;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'unknown_instance');
  end if;

  -- Atualização de status (acks)
  if v_event in ('messages.update', 'messages_update') then
    v_ext := coalesce(d->>'keyId', d->'key'->>'id', d->>'id');
    v_status := upper(coalesce(d->>'status', d->'update'->>'status', ''));
    update public.crm_mensagens set
      status = case
        when v_status in ('READ', 'PLAYED') then 'read'
        when v_status in ('DELIVERY_ACK', 'DELIVERED') and status <> 'read' then 'delivered'
        when v_status in ('SERVER_ACK', 'SENT') and status in ('pending') then 'sent'
        when v_status = 'ERROR' then 'failed'
        else status end,
      delivered_at = case when v_status in ('DELIVERY_ACK', 'DELIVERED', 'READ', 'PLAYED') then coalesce(delivered_at, now()) else delivered_at end,
      read_at = case when v_status in ('READ', 'PLAYED') then coalesce(read_at, now()) else read_at end
    where organization_id = v_conn.organization_id and connection_id = v_conn.id and external_message_id = v_ext;
    return jsonb_build_object('ok', true, 'kind', 'status', 'status', v_status);
  end if;

  if v_event not in ('messages.upsert', 'messages_upsert') then
    return jsonb_build_object('ok', true, 'kind', 'ignored', 'event', v_event);
  end if;

  -- remoteJid é a chave usada pelo workflow em contatos_agente.user_number (JID completo).
  v_raw_jid := d->'key'->>'remoteJid';
  -- Endereçamento LID do WhatsApp: se remoteJid vier como @lid, o telefone real está em remoteJidAlt.
  v_jid := case when v_raw_jid like '%@lid' and coalesce(d->'key'->>'remoteJidAlt', '') <> ''
                then d->'key'->>'remoteJidAlt' else v_raw_jid end;
  if v_jid like '%@g.us' or v_jid like '%@broadcast' or v_jid like 'status@%' then
    return jsonb_build_object('ok', true, 'kind', 'ignored', 'reason', 'group_or_broadcast');
  end if;
  v_phone := public.crm_jid_to_phone(v_jid);
  v_from_me := coalesce((d->'key'->>'fromMe')::boolean, false);
  v_ext := d->'key'->>'id';
  v_msg := coalesce(d->'message', '{}'::jsonb);
  v_ts := coalesce(to_timestamp(nullif(d->>'messageTimestamp', '')::bigint), now());

  if v_msg ? 'conversation' then v_content := v_msg->>'conversation';
  elsif v_msg ? 'extendedTextMessage' then v_content := v_msg->'extendedTextMessage'->>'text';
  elsif v_msg ? 'imageMessage' then v_type := 'image'; v_content := coalesce(v_msg->'imageMessage'->>'caption', ''); v_mime := v_msg->'imageMessage'->>'mimetype';
  elsif v_msg ? 'audioMessage' then v_type := 'audio'; v_mime := v_msg->'audioMessage'->>'mimetype';
  elsif v_msg ? 'videoMessage' then v_type := 'video'; v_content := coalesce(v_msg->'videoMessage'->>'caption', ''); v_mime := v_msg->'videoMessage'->>'mimetype';
  elsif v_msg ? 'documentMessage' then v_type := 'document'; v_file := v_msg->'documentMessage'->>'fileName'; v_mime := v_msg->'documentMessage'->>'mimetype'; v_content := coalesce(v_msg->'documentMessage'->>'caption', '');
  elsif v_msg ? 'documentWithCaptionMessage' then v_type := 'document'; v_file := v_msg->'documentWithCaptionMessage'->'message'->'documentMessage'->>'fileName';
  else v_content := '[mensagem não suportada]';
  end if;

  -- fromMe: se já existe (enviada pelo CRM ou pela IA com o id gravado), a dedupe ignora.
  -- Caso contrário, foi enviada pelo celular conectado → humano.
  v_sender := case when v_from_me then 'human' else 'contact' end;

  v_id := public.crm_ingest_message(
    v_conn.organization_id, v_conn.id, v_phone, case when v_from_me then null else d->>'pushName' end, v_ext,
    case when v_from_me then 'outbound' else 'inbound' end, v_sender, v_type, v_content,
    null, v_mime, v_file, v_from_me, v_ts
  );
  -- Guarda o JID exatamente como o workflow o usa, para sincronizar contatos_agente.
  update public.crm_contatos ct set legacy_contact_reference = v_raw_jid
    from public.crm_mensagens m
   where m.id = v_id and ct.id = m.contact_id and ct.legacy_contact_reference is distinct from v_raw_jid;
  return jsonb_build_object('ok', true, 'kind', 'message', 'message_id', v_id, 'from_me', v_from_me, 'phone', v_phone);
end $$;

-- Registra a resposta da IA depois do "Enviar texto" (sender_type = ai).
create or replace function public.crm_record_ai_reply(p_instance text, p_phone text, p_external_id text, p_content text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_conn public.crm_conexoes; v_id uuid;
begin
  select * into v_conn from public.crm_conexoes where instance_name = p_instance;
  if not found then return null; end if;
  v_id := public.crm_ingest_message(v_conn.organization_id, v_conn.id, public.crm_resolve_phone(v_conn.organization_id, p_phone), null, p_external_id,
    'outbound', 'ai', 'text', p_content, null, null, null, true, now());
  -- Corrida: o eco fromMe pode ter chegado antes e sido gravado como 'human'. Corrige a autoria.
  update public.crm_mensagens set sender_type = 'ai', sender_id = null
   where id = v_id and sender_type = 'human' and client_message_id is null;
  update public.crm_conversas set last_message_sender = 'ai'
   where id = (select conversation_id from public.crm_mensagens where id = v_id);
  return v_id;
end $$;

-- Re-checagem antes de qualquer envio automático (versão por instância).
create or replace function public.crm_can_auto_reply_by_instance(p_instance text, p_phone text)
returns boolean language sql stable security definer set search_path = public as $$
  -- Instância ainda não cadastrada no CRM: mantém o comportamento legado (true).
  select coalesce(
    (select public.crm_can_auto_reply(c.organization_id, public.crm_resolve_phone(c.organization_id, p_phone), null)
       from public.crm_conexoes c where c.instance_name = p_instance),
    true);
$$;

-- ───────── Envio a partir do CRM (webhook send-message) ─────────
-- Prepara a mensagem de forma idempotente e devolve o que o n8n precisa para enviar.
create or replace function public.crm_outbound_prepare(
  p_org uuid, p_conversation uuid, p_user uuid, p_client_message_id uuid,
  p_type text, p_content text, p_quoted uuid default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare c record; m public.crm_mensagens;
begin
  select cv.id, cv.contact_id, cv.connection_id, cv.handling_mode, cv.status, ct.phone, cn.instance_name
    into c
    from public.crm_conversas cv
    join public.crm_contatos ct on ct.id = cv.contact_id
    left join public.crm_conexoes cn on cn.id = cv.connection_id
   where cv.id = p_conversation and cv.organization_id = p_org
   for update of cv;
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); end if;
  if c.handling_mode = 'ai' then return jsonb_build_object('ok', false, 'code', 'AI_ACTIVE'); end if;
  if c.status = 'resolved' then return jsonb_build_object('ok', false, 'code', 'CONVERSATION_CLOSED'); end if;

  select * into m from public.crm_mensagens where organization_id = p_org and client_message_id = p_client_message_id;
  if found then
    return jsonb_build_object('ok', true, 'already', true, 'message_id', m.id, 'external_message_id', m.external_message_id, 'status', m.status);
  end if;

  insert into public.crm_mensagens(organization_id, conversation_id, contact_id, connection_id, client_message_id, direction, sender_type, sender_id,
                                   message_type, content, quoted_message_id, status)
  values (p_org, c.id, c.contact_id, c.connection_id, p_client_message_id, 'outbound', 'human', p_user, p_type, coalesce(p_content, ''), p_quoted, 'pending')
  returning * into m;

  update public.crm_conversas set last_message_at = now(), last_message_sender = 'human', last_message_preview = left(coalesce(p_content, ''), 200),
         assigned_user_id = coalesce(assigned_user_id, p_user)
   where id = c.id;

  return jsonb_build_object('ok', true, 'already', false, 'message_id', m.id, 'phone', c.phone, 'instance', c.instance_name);
end $$;

create or replace function public.crm_outbound_result(p_message_id uuid, p_external_id text, p_ok boolean, p_error text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m public.crm_mensagens;
begin
  select * into m from public.crm_mensagens where id = p_message_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); end if;
  -- Corrida: o eco fromMe desta mesma mensagem pode ter sido ingerido antes do retorno
  -- da Evolution. Remove o eco para não duplicar (e não violar a dedupe).
  if p_external_id is not null then
    delete from public.crm_mensagens e
     where e.organization_id = m.organization_id and e.connection_id is not distinct from m.connection_id
       and e.external_message_id = p_external_id and e.id <> m.id and e.client_message_id is null;
  end if;
  update public.crm_mensagens set
    external_message_id = coalesce(p_external_id, external_message_id),
    status = case when p_ok then (case when status = 'pending' then 'sent' else status end) else 'failed' end,
    sent_at = case when p_ok then coalesce(sent_at, now()) else sent_at end,
    error = case when p_ok then null else left(coalesce(p_error, 'Falha no envio'), 500) end
  where id = p_message_id returning * into m;
  return jsonb_build_object('message_id', m.id, 'external_message_id', m.external_message_id, 'status', m.status);
end $$;

-- ───────── Sincronização com o controle legado (ON_AGENT / OFF_AGENT) ─────────
create or replace function public.crm_sync_legacy_agent(p_conversation uuid, p_agente text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_phone text; v_ref text; v_rows int;
begin
  if p_agente not in ('recepcionista', 'off') then raise exception 'INVALID_AGENT_VALUE'; end if;
  select ct.phone, ct.legacy_contact_reference into v_phone, v_ref
    from public.crm_conversas cv join public.crm_contatos ct on ct.id = cv.contact_id where cv.id = p_conversation;
  if v_phone is null then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); end if;
  -- Mesmo efeito dos nós ON_AGENT / OFF_AGENT do workflow, que filtram por
  -- user_number = remoteJid completo (confirmado no workflow 7Gdn4V70hWM3jzGB).
  update public.contatos_agente set agente = p_agente
   where user_number::text in (coalesce(v_ref, ''), v_phone || '@s.whatsapp.net', v_phone);
  get diagnostics v_rows = row_count;
  return jsonb_build_object('ok', true, 'rows', v_rows, 'agente', p_agente);
end $$;

-- Nenhuma destas funções é acessível pelo navegador.
revoke execute on function public.crm_ingest_evolution(jsonb) from public, anon, authenticated;
revoke execute on function public.crm_resolve_phone(uuid, text) from public, anon, authenticated;
revoke execute on function public.crm_record_ai_reply(text, text, text, text) from public, anon, authenticated;
revoke execute on function public.crm_can_auto_reply_by_instance(text, text) from public, anon, authenticated;
revoke execute on function public.crm_outbound_prepare(uuid, uuid, uuid, uuid, text, text, uuid) from public, anon, authenticated;
revoke execute on function public.crm_outbound_result(uuid, text, boolean, text) from public, anon, authenticated;
revoke execute on function public.crm_sync_legacy_agent(uuid, text) from public, anon, authenticated;
