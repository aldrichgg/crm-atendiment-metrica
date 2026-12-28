# Contratos de API (propostos)

> **Nenhum destes webhooks existe hoje no n8n.** São contratos para implementação. Os workflows existentes (`7Gdn4V70hWM3jzGB`, `tyhmxljITs1dmAkP`, `G2f4uk4ALhYG1vc2`) **não devem ser substituídos**. Toda alteração neles precisa ser planejada, testada e autorizada.

## 1. Navegador → `crm-gateway` (Supabase Edge Function)

`POST {SUPABASE_URL}/functions/v1/crm-gateway` com `Authorization: Bearer <JWT do usuário>` e `x-trace-id`.

```json
{ "action": "send-message", "organization_id": "uuid", "payload": { "...": "..." } }
```

O gateway **não confia** em identidade, organização, conexão, contato nem responsável enviados pelo navegador. Ele resolve tudo no banco, como o próprio usuário (sob RLS).

| Ação | Permissão | Payload mínimo |
|---|---|---|
| `send-message` | inbox.reply | `conversation_id`, `message_type:"text"`, `content` (≤ 4096), `client_message_id` (uuid) |
| `send-media` | inbox.reply | `conversation_id`, `client_message_id`, `media{path, mimetype, filename, size}` (arquivo já no bucket `crm-media`) |
| `mark-as-read` | inbox.view | `conversation_id` — o gateway zera `unread_count` e envia ao n8n (`crm/mark-as-read`) `instance`, `remote_jid` e `message_ids` das recebidas sem `read_at`; grava `read_at` nas confirmadas |
| `takeover` / `release-ai` | inbox.takeover | `conversation_id` |
| `transfer` / `assign` | inbox.transfer | `conversation_id`, `target_user_id?`, `target_department_id?` |
| `close-conversation` / `reopen-conversation` | inbox.reply | `conversation_id` |
| `create-lead` / `update-lead` | contacts.edit | dados do contato / `contact_id`, `patch` |
| `update-stage` | crm.edit | `opportunity_id`, `stage_id`, `position`, `expected_version`, `lost_reason?` |
| `register-conversion` | crm.edit | `opportunity_id` |
| `schedule-followup` / `cancel-followup` / `pause-followup` / `reschedule-followup` | followups.manage | `contact_id` + dados / `followup_id` |
| `summarize-conversation` | inbox.view | `conversation_id` |
| `update-agent-status` | agents.manage | `agent_id`, `status` |
| `check-connection` | integrations.view | `connection_id?` |
| `sync-contact` | contacts.edit | `contact_id` |

### Resposta

```json
{ "success": true, "data": { "message_id": "uuid", "external_message_id": "3EB0…", "status": "sent" }, "error": null }
{ "success": false, "data": null, "error": { "code": "MESSAGE_SEND_FAILED", "message": "Não foi possível enviar a mensagem.", "trace_id": "…" } }
```

### Códigos de erro

| Código | HTTP | Significado |
|---|---|---|
| `UNAUTHENTICATED` | 401 | Sessão inválida ou expirada |
| `FORBIDDEN` | 403 | Sem permissão (a negativa é auditada) |
| `NOT_FOUND` | 404 | Registro inexistente ou de outra organização |
| `INVALID_PAYLOAD` | 422 | Payload não passou na validação |
| `RATE_LIMITED` | 429 | Excesso de solicitações |
| `AI_ACTIVE` | 409 | Envio humano com a IA ativa na conversa |
| `STATE_CONFLICT`, `CONFLICT` | 409 | Estado mudou durante a operação |
| `LOST_REASON_REQUIRED` | — | Perda sem motivo informado |
| `NO_AGENT` | — | Nenhum agente vinculado à conexão |
| `TIMEOUT` | 504 | O servidor não respondeu a tempo (ver nota abaixo) |
| `UPSTREAM_ERROR` | 502 | Falha no n8n |
| `NOT_CONFIGURED` | 503 | Integração ainda não configurada |

### Garantias do gateway

- **Idempotência.** O `client_message_id` é único por organização, com índice único no banco. Repetir a chamada devolve a mesma mensagem.
- **Sem retentativa automática em envios.** Em caso de `TIMEOUT`, o cliente **não** reenvia: o status chega pelo Realtime quando o n8n confirmar.
- **Rate limit** por usuário e ação, em janelas de 1 minuto (`crm_rate_hit`).
- **Rastreio:** o `trace_id` é propagado até o n8n (`X-Trace-Id`) e gravado em `crm_auditoria`.

## 2. `crm-gateway` → n8n

`POST {N8N_BASE_URL}/webhook/crm/{ação}`

Headers:
- `X-Metrica-Token`: o segredo `N8N_WEBHOOK_SECRET`. É validado pela autenticação **Header Auth nativa do nó Webhook**, sem código nem variáveis de ambiente no n8n.
- `X-Metrica-Signature`: HMAC-SHA256 do corpo. É opcional validar, para quem quiser garantir também a integridade.
- `X-Trace-Id`

Corpo:

```json
{
  "action": "send-message",
  "organization_id": "uuid",
  "user_id": "uuid",
  "trace_id": "uuid",
  "sent_at": "ISO-8601",
  "payload": { "conversation_id": "uuid", "message_type": "text", "content": "Olá, como posso ajudar?", "client_message_id": "uuid" },
  "context": { "conversation": { "contact": { "phone": "5512999999999" }, "connection": { "instance_name": "…" }, "handling_version": 3 } }
}
```

**Todo** webhook `/webhook/crm/*` deve ter `Authentication: Header Auth` com a credencial `X-Metrica-Token`. Sem o token, o n8n responde 403 antes de executar qualquer nó. O tráfego é sempre HTTPS.

Cada fluxo responde no mesmo envelope `{ success, data, error }`.

| Webhook | Comportamento esperado no n8n |
|---|---|
| `send-message` | 1. Insere `crm_mensagens` (`pending`, com `client_message_id`; o conflito garante idempotência). 2. Envia pela Evolution API (endpoint confirmado na versão instalada). 3. Grava o `external_message_id` e marca `sent`. Em erro, marca `failed` com o motivo. |
| `takeover` / `release-ai` | Não são mais chamados. O gateway muda o estado no banco e `contatos_agente.agente` é atualizado na mesma transação. |
| `update-stage` | Chamar `crm_move_opportunity` e, se a etapa tiver `automation_hook`, disparar a automação correspondente. |
| `register-conversion` | Disparar o fluxo da Meta CAPI com um `event_id` determinístico (`opportunity_id`), para não duplicar o evento. |
| `schedule-followup` e demais | Manter `follow_up` (legado) e `crm_followups` coerentes, com o legado lido pelos nós CREATE_FOLLOWUP / GET_FOLLOWUP / UPDATE_FOLLOWP. |

## 3. Ingestão de eventos da Evolution API (dentro do workflow existente)

**Mudança proposta (requer autorização):** inserir, logo após o `Webhook` e **antes do `If1`**, um nó Postgres/Supabase que chama `crm_ingest_message(...)`.

- Mensagens `fromMe = true` são registradas com `direction = outbound`:
  - `sender_type = 'human'` quando foram enviadas pelo celular conectado;
  - `sender_type = 'ai'` quando vieram do próprio fluxo (identificadas pelo `external_message_id` já gravado).
- O `If1` continua impedindo que essas mensagens disparem o agente, então não há loop.
- A deduplicação por `(organization_id, connection_id, external_message_id)` torna seguro receber o mesmo evento mais de uma vez.
- `messages.update` (acks) → atualizar o `status` / `delivered_at` / `read_at` da mensagem com aquele `external_message_id`. **Validar o formato do evento na versão instalada da Evolution API antes de implementar.**
- Antes de "Enviar texto" / "Enviar texto1": nó que chama `crm_authorize_ai_send(p_instance, p_phone, p_trigger_id, p_kind, p_content, p_execution)`, com `p_kind` `reply` ou `followup`. Só envia se `allowed` for exatamente `true`; em erro ou sem resposta, não envia. O texto enviado é o `content` devolvido (contatos externos são removidos).
- Motivos de bloqueio (`reason`): `human_active`, `ai_paused`, `stale_execution`, `conversation_closed`. Cada bloqueio vai para `crm_auditoria` (`ai-send-blocked`).
- Encaminhar ao especialista chama `crm_ai_handoff(p_instance, p_phone, p_trigger_id, p_summary, p_location, p_execution)`: pausa a IA e passa a mesma conversa ao responsável ou à fila.

## 4. Meta Conversion API (futuro)

O contrato é `POST /webhook/crm/register-conversion` → workflow `G2f4uk4ALhYG1vc2` (preservado), com `event_id = opportunity_id`. Investimento, gastos e atribuições **não** são estimados pela plataforma.
