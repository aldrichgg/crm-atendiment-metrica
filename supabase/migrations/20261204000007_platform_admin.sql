-- ════════════════════════════════════════════════════════════════════
-- Painel de super admin
--  1. Ligações com public.profiles para o PostgREST embutir perfis
--     (organization_members → profiles e crm_notas → profiles). As FKs
--     para auth.users continuam; profiles.id é o mesmo id do auth.users.
--  2. crm_platform_overview(): contagens e conexões de TODAS as organizações,
--     só para profiles.is_platform_admin. Devolve agregados — nunca o
--     conteúdo de conversas — por isso não abrimos o RLS dessas tabelas.
-- ════════════════════════════════════════════════════════════════════

alter table public.organization_members
  drop constraint if exists organization_members_user_profile_fkey,
  add constraint organization_members_user_profile_fkey
    foreign key (user_id) references public.profiles(id) on delete cascade;

alter table public.crm_notas
  drop constraint if exists crm_notas_author_profile_fkey,
  add constraint crm_notas_author_profile_fkey
    foreign key (author_id) references public.profiles(id);

create or replace function public.crm_platform_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'organization_id', o.id,
      'agents',        (select count(*) from crm_agentes a   where a.organization_id = o.id),
      'messages',      (select count(*) from crm_mensagens m where m.organization_id = o.id),
      'conversations', (select count(*) from crm_conversas c where c.organization_id = o.id),
      'connections',   coalesce((select jsonb_agg(to_jsonb(x) order by x.name) from crm_conexoes x where x.organization_id = o.id), '[]'::jsonb)
    ))
    from organizations o
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.crm_platform_overview() from public, anon;
grant execute on function public.crm_platform_overview() to authenticated;

notify pgrst, 'reload schema';
