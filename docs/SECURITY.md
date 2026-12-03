# Segurança e privacidade

## Princípios

1. **A autorização acontece no backend.** RLS no Postgres e checagens na Edge Function. A interface só oculta o que o usuário não pode usar, e isso é apenas conveniência visual.
2. **Isolamento multiempresa.** Toda tabela com dados de cliente tem `organization_id`, e as políticas usam `is_org_member` e `has_permission`. Registros de outra organização se comportam como inexistentes.
3. **Nenhum segredo no navegador.** Só `VITE_SUPABASE_URL` e a chave **publicável** entram no bundle. O `npm run check:secrets` varre o `dist/` a cada build.

## Matriz de acesso

A fonte da verdade são as tabelas `role_permissions`. O espelho para a interface fica em [src/config/permissions.ts](../src/config/permissions.ts), e a matriz pode ser vista em *Configurações → Permissões*.

| Perfil | Escopo |
|---|---|
| Superadministrador Metrica IA | Painel `/admin`. O acesso aos dados de um cliente é excepcional e auditado. |
| Administrador | Toda a organização, exceto a administração da plataforma |
| Gestor | Equipe, relatórios, supervisão de conversas. Sem configurações nem integrações. |
| Atendente | Conversas próprias, não atribuídas ou com IA; contatos; CRM; tarefas; follow-ups |
| Especialista | Leads encaminhados, conversas atribuídas, oportunidades |

## Segredos

| Segredo | Onde fica |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Apenas Edge Functions e n8n |
| `EVOLUTION_API_KEY`, credenciais OpenAI, Redis | Credenciais do n8n |
| `N8N_WEBHOOK_SECRET` | Secret da Edge Function + validação HMAC no n8n |
| Credenciais por organização | Supabase Vault. `crm_integracoes.secret_ref` só guarda a referência, e essa coluna nem pode ser lida pelo cliente. |

## Mídias

- O bucket `crm-media` é **privado**, com caminho `{organization_id}/{conversation_id}/arquivo`.
- A leitura exige ser membro da organização. O download usa URL assinada de curta duração.

## Webhooks

- Toda chamada `crm-gateway → n8n` é assinada com HMAC-SHA256.
- O n8n rejeita assinaturas inválidas e requisições com mais de 5 minutos.
- Os eventos recebidos são registrados em `crm_webhook_events`, com chave de idempotência única.

## Auditoria

`crm_auditoria` registra:

- usuário, organização, ação, entidade e id;
- estado anterior e posterior;
- resultado (`success`, `denied` ou `error`) e `trace_id`.

Os triggers removem do log os campos volumosos ou sensíveis (`ai_insights`, `metadata`). Credenciais nunca são registradas.

## LGPD

| Requisito | Como é atendido |
|---|---|
| Minimização | Apenas os campos necessários ao atendimento |
| Retenção configurável | `crm_configuracoes.retention_months`, executada por rotina agendada no backend (pendente) |
| Exportação dos dados do titular | Via permissão `contacts.export`; toda exportação é auditada |
| Solicitação de exclusão | Anonimização com trilha de auditoria (rotina pendente) |
| Dados de saúde ou sensíveis | Caso a São Matheus trate esse tipo de dado: acesso mais restrito, retenção menor e revisão jurídica antes da produção |

## Testes de segurança

Os testes do antigo repositório de demonstração foram removidos junto com os dados fictícios. Eles cobriam:

- isolamento entre organizações;
- permissões por perfil;
- idempotência de envio;
- bloqueio de respostas conflitantes entre IA e humano.

**Pendente:** portar a mesma bateria para testes de integração contra o banco real com RLS (por exemplo, pgTAP ou scripts com JWTs de usuários distintos).
