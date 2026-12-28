-- ════════════════════════════════════════════════════════════════════
-- Envio de anexos e áudios pelo CRM.
-- crm_outbound_prepare passa a aceitar p_media (caminho no Storage, tipo,
-- nome e tamanho), para a mensagem já nascer com o arquivo e aparecer no
-- chat enquanto o WhatsApp confirma. Chamadas antigas (sem p_media) seguem iguais.
-- ════════════════════════════════════════════════════════════════════

drop function if exists public.crm_outbound_prepare(uuid, uuid, uuid, uuid, text, text, uuid);

create or replace function public.crm_outbound_prepare(
  p_org uuid, p_conversation uuid, p_user uuid, p_client_message_id uuid,
  p_type text, p_content text, p_quoted uuid default null, p_media jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare c record; m public.crm_mensagens; preview text;
begin
  if p_type not in ('text', 'image', 'video', 'audio', 'document') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_TYPE');
  end if;
  if p_type <> 'text' and (p_media is null or coalesce(p_media->>'path', '') = '') then
    return jsonb_build_object('ok', false, 'code', 'MEDIA_REQUIRED');
  end if;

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
                                   message_type, content, quoted_message_id, status,
                                   media_path, media_mimetype, media_filename, media_size)
  values (p_org, c.id, c.contact_id, c.connection_id, p_client_message_id, 'outbound', 'human', p_user, p_type, coalesce(p_content, ''), p_quoted, 'pending',
          p_media->>'path', p_media->>'mimetype', p_media->>'filename', nullif(p_media->>'size', '')::bigint)
  returning * into m;

  preview := case
    when coalesce(p_content, '') <> '' then p_content
    when p_type = 'audio' then 'Mensagem de voz'
    when p_type = 'image' then 'Imagem'
    when p_type = 'video' then 'Vídeo'
    when p_type = 'document' then 'Documento'
    else '' end;

  update public.crm_conversas set last_message_at = now(), last_message_sender = 'human', last_message_preview = left(preview, 200),
         assigned_user_id = coalesce(assigned_user_id, p_user)
   where id = c.id;

  return jsonb_build_object('ok', true, 'already', false, 'message_id', m.id, 'phone', c.phone, 'instance', c.instance_name);
end $$;

revoke all on function public.crm_outbound_prepare(uuid, uuid, uuid, uuid, text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.crm_outbound_prepare(uuid, uuid, uuid, uuid, text, text, uuid, jsonb) to service_role;
