# Metrica CRM

**Plataforma inteligente de CRM, atendimento e automação comercial.** Produto proprietário da **Metrica IA**. *Automatizando sua vida.*

Primeira organização: **São Matheus**. A operação dela já roda em n8n + Evolution API + Supabase + Redis + OpenAI.

> **Estado atual:** o frontend usa apenas dados reais (Supabase com RLS + Edge Function `crm-gateway`). Não há mais modo demonstração nem dados fictícios. Os fluxos ainda precisam ser validados de ponta a ponta contra a infraestrutura real antes da produção. Veja [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Como rodar

```bash
npm install
cp .env.example .env   # preencha VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY
npm run dev            # http://localhost:5173
```

O acesso é feito com usuários do Supabase Auth (por convite). Sem as variáveis do Supabase, o app mostra uma tela de configuração incompleta.

## Deploy na Vercel

O projeto já tem [vercel.json](vercel.json) (Vite, saída `dist/`, rewrite de SPA). Na Vercel, importe o repositório do GitHub e defina as variáveis `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_APP_NAME` e `VITE_APP_ENV=production`. No Supabase, adicione o domínio da Vercel em *Auth → URL Configuration* e em `ALLOWED_ORIGINS` do `crm-gateway`.

```bash
npm run build          # typecheck + build de produção
npm test               # testes unitários
npm run check:secrets  # varre o dist/ em busca de credenciais privadas
```

## O que foi entregue

- **Login** em duas colunas, com recuperação e redefinição de senha, aceite de convite, seleção de organização, sessão expirada e acesso negado.
- **Layout:** sidebar recolhível com seletor de organização, header com breadcrumbs, busca global (`Ctrl K`), ações rápidas, indicador de conexão e notificações. Tema escuro (padrão), claro ou do dispositivo, salvo por usuário.
- **Central de atendimento** em três colunas redimensionáveis:
  - abas, filtros avançados, ordenação e busca, inclusive no conteúdo das mensagens;
  - chat com texto, imagem, áudio (player próprio), documentos, respostas citadas, notas internas e eventos;
  - status de envio e histórico carregado aos poucos, mantendo a posição do scroll;
  - compositor com rascunho por conversa, `Enter` / `Shift+Enter`, respostas rápidas com `/`, anexos, gravação de áudio e emojis;
  - assumir atendimento / devolver à IA, transferir, prioridade, follow-up, tarefa, finalizar / reabrir, silenciar;
  - painel do cliente editável no próprio atendimento.
- **CRM Kanban:**
  - drag-and-drop que **volta o card à posição original se a operação falhar**;
  - motivo de perda obrigatório e registro de conversão;
  - etapas configuráveis e múltiplos pipelines;
  - painel lateral da oportunidade.
- **Contatos:** tabela paginada com ordenação e filtros, importação e exportação CSV, detecção de duplicidade (nono dígito) com mesclagem controlada, e ficha completa do contato.
- **Dashboard executivo:** 16 indicadores e 10 gráficos, com critérios documentados e estados vazios. Custos e gastos **não são estimados**.
- **Demais telas:** follow-ups, agenda (dia, semana, mês e lista), tarefas, agentes de IA (Agente SDR — São Matheus → workflow `7Gdn4V70hWM3jzGB`), automações, relatórios, origem dos leads, equipe, departamentos, conexões, configurações e painel superadmin.

## Documentação

| Documento | Conteúdo |
|---|---|
| [docs/N8N_SETUP.md](docs/N8N_SETUP.md) | **Passo a passo para conectar ao n8n / Evolution / Supabase reais** |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Arquitetura, responsabilidades, fluxo de atendimento, estrutura de pastas |
| [docs/API_CONTRACTS.md](docs/API_CONTRACTS.md) | Contratos do gateway e dos webhooks `/webhook/crm/*` do n8n |
| [docs/DATABASE.md](docs/DATABASE.md) | Migrations propostas, compatibilidade com `contatos_agente` / `follow_up` |
| [docs/SECURITY.md](docs/SECURITY.md) | RLS, permissões, segredos, LGPD |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Variáveis de ambiente, etapas de implantação, integrações pendentes |
| [docs/METRICAS.md](docs/METRICAS.md) | Critérios de cálculo dos indicadores |

## Marca

O símbolo e o logotipo tipográfico da Metrica IA foram **vetorizados** a partir de `METRICA IA APRESENTAÇÃO.pdf` (págs. 13 e 23). O PDF contém apenas imagens, sem vetores.

- **Na interface:** os paths ficam em `src/components/brand/brand-paths.ts` e são renderizados inline (símbolo com o gradiente institucional; logotipo na cor do tema).
- **Arquivos estáticos:** ficam em `public/brand/` (símbolo colorido, branco e escuro; logo horizontal; favicon).
- **Se existir o arquivo vetorial original** (AI ou SVG), substitua os paths em `brand-paths.ts` por ele.

## Testes

```bash
npm test          # comportamento da aplicação (Vitest)
npm run test:sql  # aplica todas as migrations + seed em um Postgres embutido (PGlite)
                  # e testa ingestão, dedupe, IA × humano, RLS, envio, acks e CRM
```
