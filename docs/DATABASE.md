# Banco de dados

## Regra de ouro

**Nada existente é excluído, renomeado ou sobrescrito.** Ficam intocados:

- `contatos_agente`
- `follow_up`
- a memória PostgreSQL do agente
- as tabelas de documentos e vetores

Todas as tabelas novas usam o prefixo `crm_`, mais as tabelas multiempresa (`organizations`, `profiles`, `organization_members`, `roles`, `permissions`, `role_permissions`).

## Antes de executar qualquer migration

1. Rode [supabase/inspect/00_inspect_existing_schema.sql](../supabase/inspect/00_inspect_existing_schema.sql) no SQL Editor. O script é somente leitura e não altera nada.
2. Confirme os seguintes pontos:

   **`contatos_agente`**
   - Qual é a chave primária real?
   - `user_number` é texto ou número?
   - Os números vêm com DDI? Com o nono dígito?
   - Existem outras colunas além de `user_number`, `user_name` e `agente`?

   **`follow_up`**
   - Quais são as colunas e a chave?
   - Como os nós CREATE_FOLLOWUP, GET_FOLLOWUP e UPDATE_FOLLOWP a usam?

   **Conflitos**
   - Já existem tabelas, funções ou políticas com os nomes usados nas migrations (`organizations`, `profiles`, `is_org_member`, `touch_updated_at`, etc.)?
   - Quais políticas RLS já existem e estão ativas?
   - As extensões `pgcrypto` e `pg_trgm` estão disponíveis? Já existe a publicação `supabase_realtime`?

3. Ajuste as migrations ao que encontrar. Os campos conhecidos **não representam a totalidade** das tabelas.
4. Aplique em um **projeto de staging** com uma cópia do schema, sem dados pessoais. Rode os testes de RLS e só depois aplique em produção.

## Migrations

| Arquivo | Conteúdo |
|---|---|
| `20261202000001_foundation.sql` | Organizações, perfis, papéis/permissões, membros e funções de autorização (`is_org_member`, `has_permission`, `is_platform_admin`). RLS e catálogo de permissões. |
| `20261202000002_atendimento.sql` | Departamentos, agentes, conexões, contatos, conversas, mensagens, respostas rápidas, notificações e eventos. Deduplicação e idempotência. Grants por coluna. |
| `20261202000003_crm.sql` | Pipelines, etapas, oportunidades, etiquetas, notas, tarefas, atividades e campos personalizados. |
| `20261202000004_automacao_admin.sql` | Automações, execuções, `crm_followups`, integrações (sem segredos), configurações, auditoria, webhook events, rate limit, Realtime e bucket privado `crm-media`. |
| `20261202000005_rpc.sql` | Funções transacionais: `crm_takeover`, `crm_release_ai`, `crm_can_auto_reply`, `crm_ingest_message`, `crm_move_opportunity`, `crm_add_internal_note`, `crm_inbox_counts`, `crm_rate_hit` e a view `v_team_members`. |
| `20261228000014_atendimento_guard.sql` | Trava da IA: `handling_epoch`, `crm_authorize_ai_send`, `crm_ai_handoff`, efeitos da troca de modo na mesma transação e retirada de contatos externos do texto da IA. |

Todas as migrations são idempotentes (`IF NOT EXISTS`, `ON CONFLICT DO NOTHING`, `DROP POLICY IF EXISTS`). **Nenhuma foi executada.**

Pendente: a RPC `crm_dashboard` deve ser implementada seguindo [METRICAS.md](METRICAS.md).

## Compatibilidade com o legado

| Legado | Metrica CRM | Vínculo |
|---|---|---|
| `contatos_agente.user_number` | `crm_contatos.legacy_contact_reference` (e `phone`) | Por valor normalizado. **Sem FK** até a chave real ser confirmada. |
| `contatos_agente.agente` (`recepcionista` / `off`) | `crm_contatos.ai_enabled` + `crm_conversas.handling_mode` | O banco mantém os dois coerentes na mesma transação da troca de modo. |
| `follow_up` | `crm_followups.legacy_followup_reference` | O CRM lê e controla. O agendamento e a execução continuam no n8n. |
| Memória PostgreSQL | — | **Não** é fonte do histórico do CRM. O histórico vem de `crm_mensagens`. |

### Backfill sugerido (após validação)

Este script **não está nas migrations**. Executar manualmente, com revisão:

```sql
insert into crm_contatos (organization_id, phone, name, legacy_contact_reference, ai_enabled)
select :org_id,
       regexp_replace(user_number::text, '\D', '', 'g'),
       coalesce(user_name, ''),
       user_number::text,
       agente <> 'off'
from contatos_agente
on conflict (organization_id, phone) do nothing;
```

## Garantias de integridade

| Garantia | Como é aplicada |
|---|---|
| Deduplicação de mensagens | Índice único `(organization_id, connection_id, external_message_id)` |
| Idempotência de envio | Índice único `(organization_id, client_message_id)` |
| Uma conversa aberta por contato e conexão | Índice único parcial |
| Notas nunca enviadas | Constraint que impede `message_type = 'note'` de ter `external_message_id` |
| Perda exige motivo | Constraint em `crm_oportunidades` |
| Estado do atendimento e etapa comercial | Só mudam via RPC: o `UPDATE` direto dessas colunas foi revogado de `authenticated` |
