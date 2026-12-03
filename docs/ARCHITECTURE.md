# Arquitetura

## Responsabilidades

| Camada | Responsável por | Nunca faz |
|---|---|---|
| **Frontend** (React + Vite) | Interface, navegação, cache (TanStack Query), feedback visual | Guardar segredos, chamar a Evolution API ou o n8n diretamente, executar IA ou temporizadores de follow-up |
| **Supabase** | Postgres, Auth, RLS, Realtime, Storage (bucket privado `crm-media`), Edge Functions | — |
| **Edge Function `crm-gateway`** | Autenticação por JWT, autorização (organização + permissão), validação, rate limit, idempotência, assinatura HMAC, timeout, rastreio | Lógica de agente |
| **n8n** | Automações, regras de negócio, agentes de IA, follow-ups, ingestão de eventos | — |
| **Evolution API** | Canal WhatsApp | — |
| **Redis** | Sessões e agrupamento de mensagens no backend (inalterado) | — |

## Camada de dados

Todas as telas dependem só de `CrmRepository` ([src/services/repository.ts](../src/services/repository.ts)).

- `liveRepository`: faz leituras no Supabase (sob RLS) e envia comandos ao `crm-gateway`. Os métodos que ainda não foram ligados lançam `NOT_IMPLEMENTED`, em vez de simular sucesso.
- O dashboard é calculado no navegador ([src/services/analytics.ts](../src/services/analytics.ts)) a partir das linhas lidas sob RLS, até a RPC `crm_dashboard` existir.

## Fluxo de atendimento

```mermaid
sequenceDiagram
  participant C as Cliente (WhatsApp)
  participant E as Evolution API
  participant N as n8n (Agente SDR Premium)
  participant DB as Supabase
  participant UI as Metrica CRM
  C->>E: mensagem
  E->>N: webhook (messages.upsert)
  N->>DB: crm_ingest_message (idempotente, antes do If1)
  DB-->>UI: Realtime (crm_mensagens / crm_conversas)
  N->>N: contatos_agente.agente = recepcionista?
  alt IA ativa
    N->>N: RECEPCIONISTA gera resposta
    N->>DB: crm_can_auto_reply() — re-checagem imediata
    N->>E: Enviar texto (somente se true)
    N->>DB: crm_ingest_message (sender_type=ai)
  else IA desligada
    N-->>UI: conversa aguarda atendente
  end
  UI->>DB: crm-gateway takeover → crm_takeover() (FOR UPDATE)
  DB->>N: /webhook/crm/takeover → OFF_AGENT (contatos_agente.agente='off')
  UI->>N: crm-gateway send-message (JWT → HMAC)
  N->>E: envio
  E->>N: messages.update (ack)
  N->>DB: status sent/delivered/read
  DB-->>UI: Realtime atualiza os ticks
```

Esses domínios ficam em lugares separados no banco:

| Domínio | Onde fica |
|---|---|
| Histórico de mensagens | `crm_mensagens` |
| Memória da IA | Postgres Chat Memory (não é usada como histórico do CRM) |
| Estado do atendimento | `crm_conversas.handling_mode` e `status` |
| Etapa comercial | `crm_oportunidades.stage_id` |
| Responsável | `assigned_user_id` |
| Follow-ups | `crm_followups` + `follow_up` (legado) |

## Concorrência IA × humano

1. `crm_takeover` trava a conversa (`SELECT ... FOR UPDATE`), muda o modo para `human`, incrementa `handling_version` e pausa os follow-ups automáticos, tudo na mesma transação.
2. O n8n chama `crm_can_auto_reply(org, phone, version)` **imediatamente antes** do nó "Enviar texto". Se o modo ou a versão mudou enquanto a IA processava (por exemplo, com mensagens agrupadas no Redis), a resposta é descartada.
3. O gateway recusa envio humano quando a conversa está com a IA (`AI_ACTIVE`). A interface exige "Assumir atendimento" antes de responder.

## Estrutura de pastas

```
src/
  app/            providers, rotas, sessão (auth + organização ativa), tema
  components/
    ui/           primitivos estilo shadcn (Radix)
    brand/        BrandLogo / BrandSymbol (preparado para os arquivos oficiais)
    layout/       AppShell, Sidebar, Header, OrganizationSwitcher, CommandPalette, NotificationCenter, ThemeSwitcher
    common/       DataTable, MetricCard, ChartCard, StatusBadge, EmptyState, ErrorState, LoadingSkeleton, PermissionGuard, ConfirmationDialog, ActivityTimeline, UserAvatar
    charts/       ChartKit (paleta validada para daltonismo)
  features/       uma pasta por domínio (auth, inbox, crm, contacts, dashboard, followups, tasks, agents, automations, reports, team, integrations, settings, admin, shared)
  services/       repository (contrato), analytics (cálculo puro), live/ (Supabase + gateway)
  hooks/          consultas TanStack Query, Realtime, utilidades
  config/         env, permissões, navegação, marca
  styles/         tokens.css (design tokens Metrica IA)
  types/          domínio e envelope de API
supabase/
  inspect/        SQL somente leitura para inspecionar o banco existente
  migrations/     migrations versionadas e não destrutivas
  functions/      crm-gateway (Edge Function)
  seed.sql        organização São Matheus (sem dados de clientes)
docs/
scripts/          check-bundle-secrets.mjs
```

## Design system

- Os tokens ficam em [src/styles/tokens.css](../src/styles/tokens.css), em formato RGB, para permitir opacidade no Tailwind.
- O Tailwind consome somente esses tokens semânticos.
- Gradiente institucional (`bg-brand-gradient`): usado no login, em elementos de IA, no carregamento e em destaques.
- Séries de gráfico, em ordem fixa: violeta (primária), ciano (secundária) e magenta. A paleta foi validada para daltonismo e contraste nos dois temas.
- Verde, âmbar e vermelho são reservados a estados (sucesso, alerta e erro).
