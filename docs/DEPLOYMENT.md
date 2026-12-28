# Implantação

## Variáveis de ambiente

**Frontend** (`.env`). Somente valores públicos:

| Variável | Uso |
|---|---|
| `VITE_SUPABASE_URL` | URL do projeto |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Chave publicável (anon). Protegida por RLS. |
| `VITE_APP_NAME` | `Metrica CRM` |
| `VITE_APP_ENV` | `development` \| `staging` \| `production` |

**Servidor** (`supabase secrets set ...`). **Nunca** com prefixo `VITE_`:

| Variável | Uso |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Fornecida automaticamente às Edge Functions |
| `N8N_BASE_URL` | URL base dos webhooks do n8n |
| `N8N_WEBHOOK_SECRET` | Segredo HMAC compartilhado com o n8n |
| `ALLOWED_ORIGINS` | Domínios do frontend, separados por vírgula (CORS) |
| `EVOLUTION_API_URL` / `EVOLUTION_API_KEY` | Apenas se alguma Edge Function falar direto com a Evolution. Por padrão, isso fica a cargo do n8n. |

## Etapas

1. **Inspeção:** rodar `supabase/inspect/00_inspect_existing_schema.sql` e revisar as migrations com o resultado ([DATABASE.md](DATABASE.md)).
2. **Staging:** criar um projeto Supabase de staging, aplicar as migrations e o `seed.sql`, e criar os usuários por convite.
3. **Testes de RLS:** validar o isolamento entre duas organizações e as permissões de cada perfil.
4. **Gateway:** publicar com `supabase functions deploy crm-gateway` e configurar os secrets.
5. **n8n (com autorização):**
   - criar os webhooks `/webhook/crm/*` com validação HMAC;
   - adicionar o nó de ingestão antes do `If1`;
   - aplicar `n8n/backups/atendimento-guard.sdr.json` e `n8n/backups/atendimento-guard.especialista.json` (material interno, fora do repositório; exigem a migration `20261228000014`).

   Testar tudo em um workflow **duplicado** de staging, nunca no de produção.
6. **Evolution API:** confirmar a versão instalada, o formato de `messages.upsert` e `messages.update` (acks), o endpoint de mídia e o de QR Code.
7. **Frontend:** `npm run build`, depois `npm run check:secrets`. Publicar na Vercel (o [vercel.json](../vercel.json) já configura build, saída e rewrite de SPA). Adicionar o domínio em *Auth → URL Configuration* do Supabase e em `ALLOWED_ORIGINS`.
8. **Piloto:** um atendente da São Matheus em horário controlado. Monitorar `crm_auditoria`, falhas de envio e duplicidades.
9. **Produção:** liberar a equipe, com o plano de rollback pronto (desligar os nós novos no n8n; o legado continua funcionando sozinho).

## Integrações pendentes

| Item | Situação |
|---|---|
| Webhooks `/webhook/crm/*` no n8n | Contrato pronto, implementação pendente |
| Nó de ingestão antes do `If1` e re-checagem antes do envio | Proposto, requer autorização |
| RPC `crm_dashboard` | Pendente. Hoje o dashboard é calculado no navegador (`src/services/analytics.ts`) a partir das linhas lidas sob RLS |
| Upload de mídia para o Storage no modo live | Pendente (o compositor já usa a interface) |
| Métodos do `liveRepository` sem implementação | `toggleMute`, `mergeContacts`, `saveStages`: lançam `NOT_IMPLEMENTED` |
| Exportação PDF com identidade visual | Pendente (será gerada no servidor) |
| Google Calendar | Não implementado; a interface não apresenta como ativo |
| Meta Ads (investimento) | Não conectado; custos por lead e por conversão não são exibidos |
| Cobrança / planos | Estrutura pronta; sem provedor de pagamento |
| MFA, retenção automática, anonimização LGPD | Pendentes |
| Arquivos oficiais da marca (PDF) | Aguardando. O `BrandLogo` usa um espaço reservado. |

## Critério de pronto para produção

Os fluxos reais precisam ter sido validados de ponta a ponta:

- recebimento, registro e Realtime;
- envio com confirmação real e tratamento de falha;
- deduplicação;
- assumir e devolver à IA, inclusive com mensagens já em processamento;
- follow-ups pausados durante o atendimento humano;
- isolamento entre organizações;
- nenhum segredo no bundle.
