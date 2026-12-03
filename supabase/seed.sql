-- Seed mínimo da organização São Matheus (SEM dados de clientes).
-- Executar após as migrations. Usuários são criados por convite (Supabase Auth).
insert into public.organizations (name, slug, plan) values ('São Matheus', 'sao-matheus', 'professional')
on conflict (slug) do nothing;

with org as (select id from public.organizations where slug = 'sao-matheus'),
pipe as (
  insert into public.crm_pipelines (organization_id, name, is_default)
  select id, 'Vendas', true from org
  on conflict (organization_id, name) do update set is_default = true
  returning id, organization_id
)
insert into public.crm_etapas (organization_id, pipeline_id, name, color, position, kind)
select pipe.organization_id, pipe.id, s.name, s.color, s.pos, s.kind
from pipe, (values
  ('Novo lead','#1AAFE2',0,'open'), ('Primeiro contato','#38BDF8',1,'open'), ('Em qualificação','#5B34E0',2,'open'),
  ('Lead qualificado','#7424E7',3,'open'), ('Encaminhado ao especialista','#360ACF',4,'open'), ('Em negociação','#A855F7',5,'open'),
  ('Aguardando retorno','#F59E0B',6,'open'), ('Convertido','#22C55E',7,'won'), ('Perdido','#EF4444',8,'lost')
) as s(name, color, pos, kind)
-- (position é única e deferrable: ON CONFLICT não se aplica — usa NOT EXISTS para ser idempotente)
where not exists (select 1 from public.crm_etapas e where e.pipeline_id = pipe.id);

-- Agente existente — referência ao workflow real, sem duplicá-lo.
insert into public.crm_agentes (organization_id, name, description, role_label, status, n8n_workflow_id, n8n_workflow_name)
select id, 'Agente SDR — São Matheus', 'Recepciona, qualifica e encaminha leads ao especialista.', 'SDR · Recepcionista', 'not_verified',
       '7Gdn4V70hWM3jzGB', 'Agente SDR Premium - São Matheus'
from public.organizations where slug = 'sao-matheus'
on conflict (organization_id, n8n_workflow_id) do nothing;

-- Instância da Evolution API usada pela São Matheus.
-- Valor confirmado no workflow 7Gdn4V70hWM3jzGB (campo "instance" do webhook): 'saomatheus'.
-- Para testar com uma instância separada, troque por ela. É esse vínculo que diz ao CRM a
-- qual organização pertence cada evento.
insert into public.crm_conexoes (organization_id, name, instance_name, status, agent_id)
select o.id, 'WhatsApp Principal', 'saomatheus', 'not_verified',
       (select a.id from public.crm_agentes a where a.organization_id = o.id and a.n8n_workflow_id = '7Gdn4V70hWM3jzGB')
from public.organizations o where o.slug = 'sao-matheus'
on conflict (provider, instance_name) do nothing;
update public.crm_agentes a set connection_id = c.id
from public.crm_conexoes c
where c.organization_id = a.organization_id and c.instance_name = 'saomatheus' and a.n8n_workflow_id = '7Gdn4V70hWM3jzGB';

insert into public.crm_automacoes (organization_id, name, trigger, action, status, n8n_workflow_id, n8n_workflow_name)
select o.id, a.name, a.trg, a.act, 'active', a.wid, a.wname
from public.organizations o, (values
  ('Encaminhar lead qualificado ao especialista','Lead qualificado','Encaminhar ao especialista','tyhmxljITs1dmAkP','V5 - Enviar Para Especialista - São Matheus'),
  ('Conversões para Meta Conversion API','Conversão registrada','Executar workflow autorizado','G2f4uk4ALhYG1vc2','Sao Matheus - Sheets para Meta Lead CAPI')
) as a(name, trg, act, wid, wname)
where o.slug = 'sao-matheus'
on conflict do nothing;
