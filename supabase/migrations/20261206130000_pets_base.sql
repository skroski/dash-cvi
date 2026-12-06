-- ============================================================================
-- PETS — BASE (cria só o que faltar; reexecutável)
--
-- Para dashboards que ainda não têm public.pets (o módulo de Prontuário com IA
-- cria a mesma tabela; se ele já estiver instalado, nada aqui muda).
--
--   1. Colunas de resumo e de sessão em public.dados_cliente (tutor)
--   2. Funções de autorização usadas pelas RPCs de pets
--   3. Tabela public.pets com RLS para a equipe autenticada
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Tutor: colunas que a migração de vários pets lê e mantém
-- ---------------------------------------------------------------------------
alter table public.dados_cliente add column if not exists sessionid text;
alter table public.dados_cliente add column if not exists nome_pet text;
alter table public.dados_cliente add column if not exists raca_pet text;
alter table public.dados_cliente add column if not exists porte_pet text;

-- ---------------------------------------------------------------------------
-- 2. Autorização
-- ---------------------------------------------------------------------------

-- Equipe da clínica: usuário autenticado que não é o totem da fila (se o módulo
-- de fila existir). Usada no RLS de public.pets quando esta base cria a tabela.
create or replace function public.pets_sou_equipe()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_totem boolean := false;
begin
  if (select auth.uid()) is null then
    return false;
  end if;
  if to_regprocedure('public.fila_sou_totem()') is not null then
    execute 'select coalesce(public.fila_sou_totem(), false)' into v_totem;
  end if;
  return not v_totem;
end;
$$;

-- Quem pode chamar as RPCs de pets (inclui o totem, que não lê a tabela direto):
-- com perfis (public.perfil_papel), qualquer papel ativo; sem perfis, qualquer autenticado.
create or replace function public.pets_usuario_autorizado()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_papel text;
begin
  if (select auth.uid()) is null then
    return false;
  end if;
  if to_regprocedure('public.perfil_papel()') is not null then
    execute 'select public.perfil_papel()' into v_papel;
    return v_papel is not null;
  end if;
  return true;
end;
$$;

revoke all on function public.pets_sou_equipe() from public, anon;
revoke all on function public.pets_usuario_autorizado() from public, anon;
grant execute on function public.pets_sou_equipe() to authenticated;
grant execute on function public.pets_usuario_autorizado() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Tabela public.pets (mesmo formato do módulo de Prontuário com IA)
-- ---------------------------------------------------------------------------
create table if not exists public.pets (
  id uuid primary key default gen_random_uuid(),
  tutor_id bigint references public.dados_cliente(id) on delete set null,
  nome text not null check (char_length(btrim(nome)) >= 1),
  especie text not null default 'canina',
  raca text,
  sexo text not null default 'macho',
  idade integer check (idade is null or idade >= 0),
  peso numeric(6,2) check (peso is null or peso >= 0),
  data_nascimento date,
  porte text,
  castrado boolean default false,
  microchip text,
  status text default 'ativo',
  image_url text,
  observacoes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_pets_tutor_id on public.pets(tutor_id);
create index if not exists idx_pets_nome on public.pets(nome);

alter table public.pets enable row level security;

-- Mesmo nome de política do módulo de Prontuário: se ele for instalado depois, o
-- "drop policy if exists" dele substitui esta em vez de somar uma segunda política.
do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'pets'
  ) then
    create policy "pets_authenticated_all" on public.pets
      for all to authenticated
      using ((select public.pets_sou_equipe()))
      with check ((select public.pets_sou_equipe()));
  end if;
end $$;

-- anon nunca lê nem grava pets.
drop policy if exists "pets_anon" on public.pets;
revoke all on public.pets from anon;
grant select, insert, update, delete on public.pets to authenticated;
