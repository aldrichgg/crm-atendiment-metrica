# Como conectar o Metrica CRM ao n8n da São Matheus

Este guia liga o CRM à operação real **sem substituir** o workflow "Agente SDR Premium - São Matheus" (`7Gdn4V70hWM3jzGB`).

Faça tudo **primeiro em staging**:
- um projeto Supabase separado;
- uma **cópia** do workflow no n8n;
- uma instância de WhatsApp de teste.

Só depois repita em produção, com autorização.

## Visão geral

```
CRM (navegador) ──JWT──▶ Edge Function crm-gateway ──HMAC──▶ n8n "Metrica CRM — Gateway" ──▶ Evolution API
                                    │                                   │
                                    └──────────── Supabase ◀────────────┘
Evolution ──▶ n8n "Agente SDR Premium" ──(nó 1)──▶ Supabase crm_ingest_evolution ──Realtime──▶ CRM
```

| Peça | Arquivo | O que faz |
|---|---|---|
| Funções SQL | `supabase/migrations/…0001` a `…0006` | Tabelas do CRM e funções de ponte chamadas pelo n8n |
| Edge Function | `supabase/functions/crm-gateway/` | Autentica o usuário, valida permissão e assina as chamadas ao n8n |
| Workflow novo | `n8n/metrica-crm-gateway.workflow.json` | Webhooks `send-message`, `takeover` e `release-ai` |
| Nós para o workflow existente | `n8n/no-1…`, `n8n/no-2…`, `n8n/no-3…` | Registram mensagens e bloqueiam a IA quando um humano assumiu |

---

## Passo 1 — Inspecionar o Supabase (somente leitura)

1. No Supabase, abra **SQL Editor**.
2. Cole e rode [supabase/inspect/00_inspect_existing_schema.sql](../supabase/inspect/00_inspect_existing_schema.sql). O script só lê, não altera nada.
3. Confira três pontos:
   - **Formato de `contatos_agente.user_number`:** tem `55`? Tem o nono dígito? A função `crm_sync_legacy_agent` compara com o telefone normalizado (`5512999999999`). Se o formato for outro, ajuste essa função antes de aplicar a migration 0006.
   - **Valores de `agente`:** devem ser só `recepcionista` e `off`.
   - **Conflitos de nome:** não pode haver tabelas ou funções existentes com os nomes usados nas migrations.

> Envie o resultado da consulta para revisão antes do passo 2. Pode omitir dados pessoais: as consultas mostram apenas estrutura e contagens.

## Passo 2 — Aplicar as migrations

**Opção A — Supabase CLI** (o projeto já tem Node):

```bash
npx supabase login
npx supabase link --project-ref SEU_PROJECT_REF
npx supabase db push            # aplica supabase/migrations em ordem
```

**Opção B — SQL Editor:** cole os arquivos `20261202000001` … `20261202000006`, **nessa ordem**.

Depois, no `supabase/seed.sql`:
1. Troque `NOME_DA_INSTANCIA` pelo valor do campo `instance` que chega no Webhook do n8n. Para ver esse valor, abra uma execução recente do workflow e olhe a saída do nó Webhook (`body.instance`).
2. Rode o arquivo.

Por fim, crie o primeiro usuário em **Authentication → Users → Invite**. Depois vincule esse usuário à organização:

```sql
insert into organization_members (organization_id, user_id, role)
select o.id, u.id, 'org_admin'
from organizations o, auth.users u
where o.slug = 'sao-matheus' and u.email = 'SEU_EMAIL';
```

## Passo 3 — Gerar o segredo compartilhado

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Guarde o valor. Ele entra em dois lugares:
- na Edge Function, como `N8N_WEBHOOK_SECRET`;
- no n8n, em uma credencial **Header Auth** (passo 5).

**Não o coloque no `.env` do frontend.**

## Passo 4 — Publicar a Edge Function

```bash
npx supabase secrets set N8N_BASE_URL=https://n8n.SEU-DOMINIO.com.br N8N_WEBHOOK_SECRET=O_SEGREDO ALLOWED_ORIGINS=http://localhost:5173
npx supabase functions deploy crm-gateway
```

`N8N_BASE_URL` é o **mesmo endereço público do n8n na sua VPS**, o que você usa para abrir o editor. É o mesmo domínio que a Evolution já usa para entregar mensagens ao workflow atual. Use sem `/webhook` e sem barra no final.

`SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` já são injetadas automaticamente pelo Supabase.

## Passo 5 — Preparar o n8n da VPS (somente pela interface)

O n8n que já roda o "Agente SDR Premium" é o mesmo que vai receber os webhooks do CRM.
- **Não é preciso** mexer em docker-compose, variáveis de ambiente nem reiniciar o serviço.
- Os novos webhooks usam o prefixo `/webhook/crm/...` e não colidem com os existentes.

No editor do n8n, em **Credentials → Add credential**:

| Credencial | Tipo | Configuração |
|---|---|---|
| `Metrica CRM Gateway (X-Metrica-Token)` | **Header Auth** | Name: `X-Metrica-Token` · Value: o segredo do passo 3 |
| Supabase | **Supabase API** | Reaproveite a que o workflow atual já usa, desde que seja com a *service role key* (as funções de ponte só aceitam ela) |
| Evolution API | **Header Auth** | Reaproveite a existente (Name: `apikey`, Value: sua API key) |

Checagens rápidas na VPS:
- **O n8n precisa estar acessível por HTTPS na internet.** Se a Evolution já entrega mensagens ao workflow atual, isso está ok.
- **A URL de produção dos webhooks** deve mostrar o domínio público. Abra qualquer nó Webhook e confira a "Production URL". Se aparecer `localhost`, a variável `WEBHOOK_URL` do n8n não está configurada, e isso precisa ser corrigido no servidor.
- **Webhooks só funcionam com o workflow ativo.** Com ele desligado, só a "Test URL" responde, e apenas enquanto você clica em "Listen for test event".

## Passo 6 — Configurar o workflow "Metrica CRM — Gateway" (já criado)

O workflow já existe no seu n8n: [Metrica CRM — Gateway](https://n8n-n8n.lsyjz5.easypanel.host/workflow/EtCt2KIfyCJxqypf) (id `EtCt2KIfyCJxqypf`). Ele foi criado **desativado**, com as credenciais "Supabase Sao Matheus" e "Evolution account" já ligadas.

Faltam três ajustes, feitos por você na interface:

1. **Criar a credencial Header Auth** `Metrica CRM Gateway (X-Metrica-Token)`: Name `X-Metrica-Token`, Value = o segredo do passo 3.
2. **Nos 3 nós Webhook** (`send-message`, `takeover`, `release-ai`):
   - troque a credencial para a nova (ao criar o workflow, o n8n ligou por engano à credencial "Casa dos Dados");
   - **reative** os nós, que deixei desativados por segurança.
3. **Nos 4 nós HTTP**, troque `https://SEU-PROJETO.supabase.co` pela URL do seu projeto Supabase. Se me passar a URL, eu faço essa troca pelo MCP.

Depois de aplicar as migrations (passo 2), ative o workflow e faça o teste de segurança:

```bash
curl -i -X POST https://n8n-n8n.lsyjz5.easypanel.host/webhook/crm/takeover
```

O esperado é **403**.

O arquivo [n8n/metrica-crm-gateway.workflow.json](../n8n/metrica-crm-gateway.workflow.json) continua no projeto como cópia para versionamento e reimportação.

### Testar na mesma VPS sem afetar a produção

O isolamento entre teste e produção vem da **instância de WhatsApp**:
1. Crie na Evolution uma instância de teste (por exemplo, `saomatheus-teste`), com um número de teste.
2. **Duplique** o "Agente SDR Premium". Na cópia, troque o path do nó Webhook para `sao-matheus-teste`.
3. Aponte o webhook da instância de teste para esse path.
4. No `seed.sql` de staging, use `saomatheus-teste` como `instance_name`.
5. Aplique o passo 7 **somente na cópia**.

## Passo 7 — Ajustar a cópia do workflow (e depois a produção, com autorização)

> **Já aplicado na cópia de teste** [TESTE CRM — Agente SDR Premium - São Matheus](https://n8n-n8n.lsyjz5.easypanel.host/workflow/oCuq5uLmgJ4PiNdn) (id `oCuq5uLmgJ4PiNdn`, desativada, webhook `sao-matheus-teste`).
>
> Na cópia também foram feitas três correções:
> - o `Digitando` passou para depois do `Switch1`;
> - foram removidos o `DELETA_MEMORIA` e o ramo `outgoing` inalcançável;
> - os gatilhos do Google Drive foram desativados.
>
> As instruções abaixo servem para repetir a mesma coisa na produção, **depois** de validar a cópia.

Estrutura confirmada no workflow `7Gdn4V70hWM3jzGB`:
- `Webhook → If1`: `fromMe = true` cai na saída *true*, que não tem ligação.
- `If1` (*false*) `→ PARSE → …`
- As respostas da IA saem do loop `Split de Mensagem → LOOP_SLIT → Enviar texto → WAIT_SPLIT → LOOP_SLIT`.
- O controle da IA é `contatos_agente.agente`, com `user_number` = JID completo (`55…@s.whatsapp.net`), lido em `GET_USER → Switch1`.

**Nó 1 — CRM: registrar evento.** Grava cada evento no CRM, inclusive `fromMe` e acks, **sem a API key**.
1. Cole [n8n/no-1-registrar-evento.json](../n8n/no-1-registrar-evento.json) no canvas, depois de substituir `__SUPABASE_URL__`.
2. Ligue **Webhook → CRM: registrar evento**, em paralelo. A ligação `Webhook → If1` continua como está.
3. Na Evolution, habilite também `MESSAGES_UPDATE` no webhook da instância. É esse evento que alimenta "entregue" e "lida".

**Nó 2 — Checagem antes de cada envio da IA.** Cole [n8n/no-2-checagem-antes-do-envio.json](../n8n/no-2-checagem-antes-do-envio.json) (vêm três nós) e refaça as ligações assim:

```
ANTES:   LOOP_SLIT (saída "loop") ──────────────────────────────────────────────────▶ Enviar texto
DEPOIS:  LOOP_SLIT (saída "loop") ─▶ CRM: IA pode responder? ─▶ CRM: IA liberada?
                                                                   ├─ true  ─▶ CRM: restaurar dados ─▶ Enviar texto
                                                                   └─ false ─▶ (fim: descarta o restante da resposta)
```

Não ligue a saída `false` a nada. As mudanças completas (envio, follow-up, script e encaminhamento) estão em `n8n/backups/atendimento-guard.sdr.json` e `n8n/backups/atendimento-guard.especialista.json` (material interno, fora do repositório).

**Nó 3 — CRM: registrar resposta da IA.** Cole [n8n/no-3-registrar-resposta-ia.json](../n8n/no-3-registrar-resposta-ia.json) e ligue **Enviar texto → CRM: registrar resposta da IA**, em paralelo à ligação existente `Enviar texto → WAIT_SPLIT`.

Os nós 1 e 3 não interrompem o fluxo em caso de erro. O nó 2 é o contrário: se o CRM não responder após 3 tentativas, a IA **não envia**, para nunca falar por cima de um atendente.

## Passo 8 — Ligar o frontend no modo real

Crie o arquivo `.env` na raiz do projeto:

```env
VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=CHAVE_ANON_PUBLICA
VITE_APP_ENV=staging
```

Depois:

```bash
npm run dev
```

## Passo 9 — Roteiro de teste (staging)

| # | Ação | Resultado esperado |
|---|---|---|
| 1 | Do celular de teste, enviar "oi" para a instância | A conversa aparece no CRM em até ~2 s, sem recarregar a página |
| 2 | Aguardar a IA responder | A resposta aparece como **Agente SDR**, com selo de IA |
| 3 | Clicar em **Assumir** no CRM | `contatos_agente.agente = 'off'`; evento "assumiu o atendimento" no chat |
| 4 | Enviar outra mensagem do celular | A IA **não** responde |
| 5 | Responder pelo CRM | Status passa de ⏱ para ✓, depois ✓✓, depois ✓✓ azul (quando lida) |
| 6 | Responder direto pelo WhatsApp do celular conectado | A mensagem aparece no CRM como enviada por humano, sem duplicar |
| 7 | **Devolver à IA** | `agente = 'recepcionista'`; a IA volta a responder |
| 8 | Assumir **enquanto** a IA está processando (mensagens agrupadas no Redis) | A resposta da IA é descartada pelo nó 2 |
| 9 | Desligar a Evolution e enviar pelo CRM | A mensagem fica **com falha** e aparece o botão "Reenviar" |

## O que ainda não está ligado no modo real

| Item | Situação |
|---|---|
| Webhooks `transfer`, `assign`, `close`, `reopen`, `update-stage`, follow-ups, `summarize` | O gateway devolve erro até serem criados. A interface mostra a mensagem, sem simular sucesso. |
| RPC `crm_dashboard` | O dashboard mostra erro no modo real até ela ser implementada |
| Envio de mídia | Pendente: upload para o bucket `crm-media` + `sendMedia` |
| Backfill de `contatos_agente` para `crm_contatos` | Script em [DATABASE.md](DATABASE.md), para rodar manualmente após validação |
| Formato dos eventos da Evolution | `messages.upsert` **confirmado** com um evento real da instância `saomatheus` (v2, com endereçamento LID). `messages.update` (acks) ainda não observado: confirme após habilitar o evento. |
