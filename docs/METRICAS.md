# Critérios dos indicadores

A implementação de referência é [src/services/analytics.ts](../src/services/analytics.ts). A RPC `crm_dashboard` deve reproduzir exatamente a mesma semântica.

Contatos, conversas e oportunidades são entidades distintas e **nunca são misturadas** em um mesmo indicador.

## Indicadores

| Indicador | Entidade | Critério |
|---|---|---|
| Total de leads | Contatos | Todos os contatos da organização |
| Novos leads | Contatos | `created_at` no período |
| Leads qualificados | Oportunidades | Criadas no período, com etapa atual em "Lead qualificado" ou adiante (inclui ganhas, exclui perdidas) |
| Encaminhados ao especialista | Oportunidades | Etapa atual = "Encaminhado ao especialista" |
| Conversões | Oportunidades | `status = won` e `stage_entered_at` no período |
| Leads perdidos | Oportunidades | `status = lost` e `stage_entered_at` no período |
| Taxa de conversão | Oportunidades | conversões ÷ (conversões + perdas) no período. Fica nula se não houver fechamentos. |
| Valor do pipeline | Oportunidades | Soma de `estimated_value` das oportunidades abertas (agora) |
| Valor convertido | Oportunidades | Soma de `estimated_value` das conversões do período |
| Atendimentos abertos, por IA e humanos | Conversas | Conversas não finalizadas (agora), por `handling_mode` |
| Aguardando resposta | Conversas | Abertas cuja última mensagem é do cliente |
| Finalizados | Conversas | `resolved_at` no período |
| Tempo médio de 1ª resposta | Mensagens | Média de (1ª saída − 1ª entrada) nas conversas abertas no período. Ignora eventos e notas. |
| Tempo médio de atendimento | Eventos | **Ainda não calculado.** Depende de `crm_eventos_atendimento` real. |
| Follow-ups pendentes | Follow-ups | `status` em `pending` ou `scheduled` |
| Tarefas vencidas | Tarefas | `pending` com `due_at` anterior a agora |
| Taxa de qualificação (marketing) | Contatos e oportunidades | Qualificados ÷ novos leads do período |
| Custo por lead e por conversão | — | **Não exibido** até haver dados reais de investimento |

## Gráficos

| Gráfico | Critério |
|---|---|
| Funil comercial | Estado atual: para cada etapa, quantas oportunidades estão nela ou adiante (as ganhas contam em todas as etapas anteriores) |
| Horários de maior volume | Mensagens reais (sem eventos nem notas) por hora local |

## Filtros

Os filtros de **atendente** e **origem** se aplicam de forma consistente a contatos, conversas, mensagens, oportunidades, follow-ups e tarefas.

