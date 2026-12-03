-- ════════════════════════════════════════════════════════════════════
-- INSPEÇÃO DO SUPABASE EXISTENTE — SOMENTE LEITURA
-- Executar no SQL Editor ANTES de qualquer migration. Nada aqui altera dados.
-- Salvar o resultado e anexar à revisão das migrations (docs/DATABASE.md).
-- ════════════════════════════════════════════════════════════════════

-- 1. Tabelas do schema public (inclui contatos_agente, follow_up, memória e documentos)
select table_name, (select count(*) from information_schema.columns c where c.table_schema = t.table_schema and c.table_name = t.table_name) as cols
from information_schema.tables t
where table_schema = 'public' and table_type = 'BASE TABLE'
order by table_name;

-- 2. Colunas e tipos das tabelas legadas
select table_name, ordinal_position, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and table_name in ('contatos_agente', 'follow_up', 'n8n_chat_histories', 'documents')
order by table_name, ordinal_position;

-- 3. Chaves primárias, únicas e estrangeiras
select tc.table_name, tc.constraint_type, tc.constraint_name, kcu.column_name, ccu.table_name as ref_table, ccu.column_name as ref_column
from information_schema.table_constraints tc
join information_schema.key_column_usage kcu on tc.constraint_name = kcu.constraint_name and tc.table_schema = kcu.table_schema
left join information_schema.constraint_column_usage ccu on tc.constraint_name = ccu.constraint_name and tc.constraint_type = 'FOREIGN KEY'
where tc.table_schema = 'public'
order by tc.table_name, tc.constraint_type;

-- 4. Índices
select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' order by tablename;

-- 5. RLS habilitado e políticas existentes
select relname as table_name, relrowsecurity as rls_enabled, relforcerowsecurity as rls_forced
from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by relname;
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check from pg_policies where schemaname in ('public','storage') order by tablename;

-- 6. Triggers e funções que podem conflitar com nomes crm_* / touch_updated_at / audit_row
select event_object_table, trigger_name, action_timing, event_manipulation from information_schema.triggers where trigger_schema = 'public';
select proname from pg_proc where pronamespace = 'public'::regnamespace
  and proname in ('is_org_member','has_permission','is_platform_admin','org_role','touch_updated_at','audit_row','handle_new_user')
     or proname like 'crm\_%';

-- 7. Conflitos de nome com as tabelas novas
select table_name from information_schema.tables
where table_schema = 'public' and (table_name like 'crm\_%' or table_name in ('organizations','profiles','roles','permissions','role_permissions','organization_members'));

-- 8. Extensões e publicação Realtime
select extname, extversion from pg_extension order by extname;
select * from pg_publication_tables where pubname = 'supabase_realtime';

-- 9. Volume e formato dos dados legados (sem expor conteúdo pessoal)
select count(*) as total, count(distinct user_number) as numeros_distintos,
       count(*) filter (where agente = 'recepcionista') as ia_ativa,
       count(*) filter (where agente = 'off') as ia_desligada,
       min(length(user_number)) as menor_numero, max(length(user_number)) as maior_numero
from public.contatos_agente;
select count(*) as total from public.follow_up;

-- 10. Valores distintos do campo agente (confirma o contrato recepcionista/off)
select agente, count(*) from public.contatos_agente group by agente order by 2 desc;
