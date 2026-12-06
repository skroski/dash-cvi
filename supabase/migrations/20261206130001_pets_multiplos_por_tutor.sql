-- ============================================================================
-- PETS: UM TUTOR, VÁRIOS PETS  (aplique depois de 01_pets_base.sql)
--
-- public.pets passa a ser a fonte única dos pets. As colunas antigas de
-- dados_cliente (nome_pet, raca_pet, porte_pet) viram um RESUMO mantido pelo
-- banco a partir dos pets ativos do tutor ("Thor, Mel"), para que os leitores
-- antigos (lembretes, busca de conversas, pesquisa de satisfação, copiloto,
-- pipelines, filtros da tela de clientes) continuem funcionando.
--
-- Quem ainda grava nome_pet direto em dados_cliente (fluxos antigos, planilhas,
-- pipelines) não perde nada: um gatilho captura os nomes novos e cria os pets
-- (só cria, nunca apaga nem renomeia) e em seguida restaura o resumo.
--
--   1. Ajustes em public.pets (status, updated_at, nome único por tutor)
--   2. Funções auxiliares (normalizar/dividir nomes, registrar pet, resumo)
--   3. Gatilhos pets -> resumo e dados_cliente -> captura
--   4. Carga inicial a partir de dados_cliente e receituario_pacientes
--   5. Receituário vinculado a pets (receituario_pacientes.pet_id)
--   6. RPCs da fila/totem: buscar_clientes_fila (uma linha por pet), listar_pets_tutor,
--      cadastrar_cliente_presencial
--   7. get_distinct_pet_breeds lendo de pets
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Ajustes em public.pets
-- ---------------------------------------------------------------------------
update public.pets set status = 'ativo' where status is null or btrim(status) = '';
update public.pets set status = 'inativo' where status not in ('ativo', 'inativo', 'obito');
alter table public.pets alter column status set default 'ativo';
alter table public.pets alter column status set not null;
alter table public.pets drop constraint if exists pets_status_valido;
alter table public.pets add constraint pets_status_valido check (status in ('ativo', 'inativo', 'obito'));

create or replace function public.pets_normalizar_nome(p_nome text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(btrim(regexp_replace(coalesce(p_nome, ''), '\s+', ' ', 'g')))
$$;

-- Um tutor não tem dois pets com o mesmo nome (a busca do assistente depende disso).
do $$
begin
  if exists (
    select 1 from public.pets
    where tutor_id is not null
    group by tutor_id, public.pets_normalizar_nome(nome)
    having count(*) > 1
  ) then
    raise notice 'pets: há nomes repetidos para o mesmo tutor; índice único não criado.';
  else
    create unique index if not exists pets_tutor_nome_unico
      on public.pets (tutor_id, public.pets_normalizar_nome(nome))
      where tutor_id is not null;
  end if;
end $$;

create index if not exists idx_pets_tutor_status on public.pets (tutor_id, status);

create or replace function public.pets_tocar_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists pets_updated_at on public.pets;
create trigger pets_updated_at
  before update on public.pets
  for each row execute function public.pets_tocar_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Funções auxiliares
-- ---------------------------------------------------------------------------

-- Mesma regra de nomesDePets() das Edge Functions: vírgula, ponto e vírgula, "&" ou " e ".
create or replace function public.pets_dividir_nomes(p_texto text)
returns setof text
language sql
immutable
set search_path = ''
as $$
  select distinct on (public.pets_normalizar_nome(parte)) btrim(regexp_replace(parte, '\s+', ' ', 'g'))
  from regexp_split_to_table(coalesce(p_texto, ''), '\s*(,|;|&|\s+e\s+)\s*', 'i') as parte
  where btrim(parte) <> ''
$$;

-- Recalcula o resumo (nome_pet, raca_pet, porte_pet) do tutor a partir dos pets ativos.
create or replace function public.pets_sincronizar_resumo(p_tutor_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_qtd integer;
  v_nomes text;
  v_racas text;
  v_portes text;
begin
  if p_tutor_id is null then
    return;
  end if;

  select
    count(*),
    string_agg(p.nome, ', ' order by p.created_at, p.nome),
    case when count(*) = 1 then max(p.raca)
         else string_agg(distinct nullif(btrim(p.raca), ''), ', ') end,
    case when count(*) = 1 then max(p.porte)
         else string_agg(distinct nullif(btrim(p.porte), ''), ', ') end
  into v_qtd, v_nomes, v_racas, v_portes
  from public.pets p
  where p.tutor_id = p_tutor_id and p.status = 'ativo';

  update public.dados_cliente c
  set nome_pet = v_nomes,
      raca_pet = nullif(btrim(coalesce(v_racas, '')), ''),
      porte_pet = nullif(btrim(coalesce(v_portes, '')), '')
  where c.id = p_tutor_id
    and (c.nome_pet is distinct from v_nomes
      or c.raca_pet is distinct from nullif(btrim(coalesce(v_racas, '')), '')
      or c.porte_pet is distinct from nullif(btrim(coalesce(v_portes, '')), ''));
end;
$$;

-- Cria o pet do tutor se ainda não existir (casando pelo nome, qualquer status) e completa
-- raça/porte/espécie informados. Nunca renomeia, nunca reativa um pet inativo/óbito.
create or replace function public.pets_registrar(
  p_tutor_id bigint,
  p_nome text,
  p_raca text default null,
  p_porte text default null,
  p_especie text default null,
  p_sobrescrever boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nome text := btrim(regexp_replace(coalesce(p_nome, ''), '\s+', ' ', 'g'));
  v_raca text := nullif(btrim(coalesce(p_raca, '')), '');
  v_porte text := nullif(btrim(coalesce(p_porte, '')), '');
  v_especie text := nullif(lower(btrim(coalesce(p_especie, ''))), '');
  v_id uuid;
begin
  if p_tutor_id is null or v_nome = '' then
    return null;
  end if;

  select p.id into v_id
  from public.pets p
  where p.tutor_id = p_tutor_id and public.pets_normalizar_nome(p.nome) = public.pets_normalizar_nome(v_nome)
  order by (p.status = 'ativo') desc, p.created_at
  limit 1;

  if v_id is null then
    insert into public.pets (tutor_id, nome, raca, porte, especie)
    values (p_tutor_id, left(v_nome, 80), v_raca, v_porte, coalesce(v_especie, 'canina'))
    returning id into v_id;
  elsif v_raca is not null or v_porte is not null or v_especie is not null then
    update public.pets p
    set raca = case when v_raca is not null and (p_sobrescrever or p.raca is null or btrim(p.raca) = '') then v_raca else p.raca end,
        porte = case when v_porte is not null and (p_sobrescrever or p.porte is null or btrim(p.porte) = '') then v_porte else p.porte end,
        especie = case when v_especie is not null and p_sobrescrever then v_especie else p.especie end
    where p.id = v_id
      and (p.raca is distinct from coalesce(v_raca, p.raca)
        or p.porte is distinct from coalesce(v_porte, p.porte)
        or (p_sobrescrever and v_especie is not null and p.especie is distinct from v_especie));
  end if;

  return v_id;
end;
$$;

-- Transforma o texto livre antigo (nome_pet/raca_pet/porte_pet) em pets do tutor.
-- Raça e porte só são aplicados quando o texto cita um único pet (sem ambiguidade).
create or replace function public.pets_capturar_do_cadastro(
  p_tutor_id bigint,
  p_nome_pet text,
  p_raca text,
  p_porte text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nomes text[];
  v_nome text;
  v_unico_id uuid;
begin
  if p_tutor_id is null then
    return;
  end if;

  select coalesce(array_agg(n), '{}') into v_nomes from public.pets_dividir_nomes(p_nome_pet) n;

  -- Resumo inalterado (ex.: formulário antigo regravando "Thor, Mel"): nada novo para criar.
  if cardinality(v_nomes) = 0 then
    if nullif(btrim(coalesce(p_raca, '')), '') is null and nullif(btrim(coalesce(p_porte, '')), '') is null then
      return;
    end if;
    -- Só raça/porte informados: valem para o pet do tutor quando ele tem exatamente um ativo.
    if (select count(*) from public.pets p where p.tutor_id = p_tutor_id and p.status = 'ativo') = 1 then
      select p.id into v_unico_id from public.pets p where p.tutor_id = p_tutor_id and p.status = 'ativo';
    end if;
    if v_unico_id is not null then
      update public.pets p
      set raca = coalesce(nullif(btrim(coalesce(p_raca, '')), ''), p.raca),
          porte = coalesce(nullif(btrim(coalesce(p_porte, '')), ''), p.porte)
      where p.id = v_unico_id;
    end if;
    return;
  end if;

  foreach v_nome in array v_nomes loop
    if cardinality(v_nomes) = 1 then
      -- Um único pet citado com raça/porte: o texto é explícito, então atualiza o pet.
      perform public.pets_registrar(p_tutor_id, v_nome, p_raca, p_porte, null, true);
    else
      perform public.pets_registrar(p_tutor_id, v_nome, null, null, null, false);
    end if;
  end loop;
end;
$$;

revoke all on function public.pets_sincronizar_resumo(bigint) from public, anon, authenticated;
revoke all on function public.pets_registrar(bigint, text, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.pets_capturar_do_cadastro(bigint, text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Gatilhos
-- ---------------------------------------------------------------------------

-- Qualquer mudança em pets recalcula o resumo do(s) tutor(es) envolvido(s).
create or replace function public.pets_apos_mudanca()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.pets_sincronizar_resumo(new.tutor_id);
  end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.tutor_id is distinct from new.tutor_id) then
    perform public.pets_sincronizar_resumo(old.tutor_id);
  end if;
  return null;
end;
$$;

drop trigger if exists pets_sincroniza_resumo on public.pets;
create trigger pets_sincroniza_resumo
  after insert or update or delete on public.pets
  for each row execute function public.pets_apos_mudanca();

-- Excluir um pet apagaria em cascata tudo que aponta para ele com ON DELETE CASCADE
-- (prontuários, internações, rascunhos, consentimentos, ou o que o dashboard tiver).
-- O banco descobre essas tabelas na hora e recusa a exclusão, independente do RLS de
-- quem exclui: pet com histórico é inativado. Tabelas que não existem não são consultadas.
create or replace function public.pets_proteger_historico()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_tem boolean;
begin
  for r in
    select c.conrelid::regclass as tabela, a.attname as coluna
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f'
      and c.confrelid = 'public.pets'::regclass
      and c.confdeltype = 'c'
      and cardinality(c.conkey) = 1
  loop
    execute format('select exists (select 1 from %s where %I = $1)', r.tabela, r.coluna)
      into v_tem using old.id;
    if v_tem then
      raise exception 'pet_com_historico: % tem histórico (%) e não pode ser excluído; inative o pet.', old.nome, r.tabela
        using errcode = 'P0001';
    end if;
  end loop;
  return old;
end;
$$;

drop trigger if exists pets_proteger_historico on public.pets;
create trigger pets_proteger_historico
  before delete on public.pets
  for each row execute function public.pets_proteger_historico();

-- Gravações legadas em dados_cliente.nome_pet viram pets; o resumo é sempre o calculado.
-- pg_trigger_depth() > 1: a escrita veio do próprio recálculo do resumo, não de um usuário.
create or replace function public.dados_cliente_capturar_pets()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 then
    return null;
  end if;
  if tg_op = 'UPDATE'
     and new.nome_pet is not distinct from old.nome_pet
     and new.raca_pet is not distinct from old.raca_pet
     and new.porte_pet is not distinct from old.porte_pet then
    return null;
  end if;

  perform public.pets_capturar_do_cadastro(
    new.id,
    new.nome_pet,
    case when tg_op = 'INSERT' or new.raca_pet is distinct from old.raca_pet then new.raca_pet end,
    case when tg_op = 'INSERT' or new.porte_pet is distinct from old.porte_pet then new.porte_pet end
  );
  perform public.pets_sincronizar_resumo(new.id);
  return null;
end;
$$;

drop trigger if exists dados_cliente_capturar_pets on public.dados_cliente;
create trigger dados_cliente_capturar_pets
  after insert or update of nome_pet, raca_pet, porte_pet on public.dados_cliente
  for each row execute function public.dados_cliente_capturar_pets();

-- ---------------------------------------------------------------------------
-- 4. Carga inicial
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select id, nome_pet, raca_pet, porte_pet from public.dados_cliente
    where coalesce(btrim(nome_pet), '') <> ''
  loop
    perform public.pets_capturar_do_cadastro(r.id, r.nome_pet, r.raca_pet, r.porte_pet);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Receituário vinculado a pets
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.receituario_pacientes') is null then
    return;
  end if;

  alter table public.receituario_pacientes
    add column if not exists pet_id uuid references public.pets(id) on delete set null;
  create index if not exists receituario_pacientes_pet_idx on public.receituario_pacientes(pet_id);

  -- Pacientes já salvos: o prontuário copiou vários deles para pets com o mesmo id.
  update public.receituario_pacientes rp set pet_id = rp.id
  where rp.pet_id is null and exists (select 1 from public.pets p where p.id = rp.id);

  -- Os demais: casam pelo tutor e nome do pet (criando o pet se preciso).
  update public.receituario_pacientes rp
  set pet_id = public.pets_registrar(rp.cliente_id, rp.nome, rp.raca, null, rp.especie, false)
  where rp.pet_id is null and rp.cliente_id is not null;
end $$;

do $$
begin
  if to_regclass('public.receituario_pacientes') is null then
    return;
  end if;

  execute $fn$
  create or replace function public.salvar_paciente_receituario(
    p_id uuid default null,
    p_cliente_id bigint default null,
    p_tutor_nome text default null,
    p_tutor_telefone text default null,
    p_nome text default null,
    p_especie text default 'canina',
    p_raca text default null,
    p_sexo text default 'macho',
    p_castrado boolean default false,
    p_idade_texto text default null,
    p_peso_kg numeric default null,
    p_mutacao_mdr1 boolean default false,
    p_comorbidades text[] default '{}'::text[],
    p_alergias text[] default '{}'::text[],
    p_observacoes text default null
  )
  returns public.receituario_pacientes
  language plpgsql
  security definer
  set search_path = ''
  as $body$
  declare
    v_papel text := public.perfil_papel();
    v_paciente public.receituario_pacientes;
    v_especie text := lower(coalesce(nullif(btrim(p_especie), ''), 'canina'));
    v_raca_lower text := lower(coalesce(p_raca, ''));
    v_mdr1_auto boolean := coalesce(p_mutacao_mdr1, false);
    v_pet_id uuid;
  begin
    if v_papel is null or v_papel = 'totem' or public.fila_sou_totem() then
      raise exception 'Não autorizado para gerenciar pacientes do receituário.' using errcode = '42501';
    end if;

    if p_peso_kg is null or p_peso_kg <= 0 or p_peso_kg > 250 then
      raise exception 'Informe um peso válido entre 0,05 kg e 250 kg.';
    end if;

    if v_especie not in ('canina', 'felina', 'silvestre') then
      v_especie := 'canina';
    end if;

    -- Detecção automática preventiva de raças predispostas à mutação MDR1 (ABCB1)
    if v_especie = 'canina' and (
      v_raca_lower like '%collie%' or
      v_raca_lower like '%shetland%' or
      v_raca_lower like '%pastor australiano%' or
      v_raca_lower like '%australian shepherd%' or
      v_raca_lower like '%old english%' or
      v_raca_lower like '%sheepdog%' or
      v_raca_lower like '%whippet%' or
      v_raca_lower like '%pastor branco%'
    ) then
      v_mdr1_auto := true;
    end if;

    if p_id is not null then
      update public.receituario_pacientes
      set
        cliente_id = coalesce(p_cliente_id, cliente_id),
        tutor_nome = coalesce(nullif(btrim(p_tutor_nome), ''), tutor_nome),
        tutor_telefone = coalesce(nullif(btrim(p_tutor_telefone), ''), tutor_telefone),
        nome = coalesce(nullif(btrim(p_nome), ''), nome),
        especie = v_especie,
        raca = nullif(btrim(p_raca), ''),
        sexo = coalesce(p_sexo, sexo),
        castrado = coalesce(p_castrado, castrado),
        idade_texto = nullif(btrim(p_idade_texto), ''),
        peso_kg = p_peso_kg,
        mutacao_mdr1 = v_mdr1_auto,
        comorbidades = coalesce(p_comorbidades, '{}'::text[]),
        alergias = coalesce(p_alergias, '{}'::text[]),
        observacoes = nullif(btrim(p_observacoes), ''),
        updated_at = now()
      where id = p_id
      returning * into v_paciente;
    end if;

    if v_paciente.id is null then
      insert into public.receituario_pacientes (
        cliente_id, tutor_nome, tutor_telefone, nome, especie, raca, sexo,
        castrado, idade_texto, peso_kg, mutacao_mdr1, comorbidades, alergias, observacoes
      ) values (
        p_cliente_id,
        coalesce(nullif(btrim(p_tutor_nome), ''), 'Tutor'),
        nullif(btrim(p_tutor_telefone), ''),
        coalesce(nullif(btrim(p_nome), ''), 'Paciente'),
        v_especie,
        nullif(btrim(p_raca), ''),
        coalesce(p_sexo, 'macho'),
        coalesce(p_castrado, false),
        nullif(btrim(p_idade_texto), ''),
        p_peso_kg,
        v_mdr1_auto,
        coalesce(p_comorbidades, '{}'::text[]),
        coalesce(p_alergias, '{}'::text[]),
        nullif(btrim(p_observacoes), '')
      )
      returning * into v_paciente;
    end if;

    -- Vincula ao pet do tutor (um tutor pode ter vários): nunca sobrescreve o cadastro do
    -- tutor; o resumo em dados_cliente é recalculado pelo gatilho de pets.
    if v_paciente.cliente_id is not null then
      v_pet_id := v_paciente.pet_id;
      if v_pet_id is null or not exists (select 1 from public.pets p where p.id = v_pet_id) then
        v_pet_id := public.pets_registrar(v_paciente.cliente_id, v_paciente.nome, v_paciente.raca, null, v_paciente.especie, false);
      end if;
      if v_pet_id is not null then
        update public.pets p
        set especie = v_paciente.especie,
            raca = coalesce(v_paciente.raca, p.raca),
            sexo = coalesce(v_paciente.sexo, p.sexo),
            castrado = v_paciente.castrado,
            peso = v_paciente.peso_kg
        where p.id = v_pet_id;
        if v_paciente.pet_id is distinct from v_pet_id then
          update public.receituario_pacientes set pet_id = v_pet_id where id = v_paciente.id
          returning * into v_paciente;
        end if;
      end if;
    end if;

    return v_paciente;
  end;
  $body$;
  $fn$;

  execute 'revoke all on function public.salvar_paciente_receituario(uuid, bigint, text, text, text, text, text, text, boolean, text, numeric, boolean, text[], text[], text) from public, anon';
  execute 'grant execute on function public.salvar_paciente_receituario(uuid, bigint, text, text, text, text, text, text, boolean, text, numeric, boolean, text[], text[], text) to authenticated';
end $$;

-- ---------------------------------------------------------------------------
-- 6. RPCs da fila e do totem (o totem não lê public.pets direto: RLS da equipe)
-- ---------------------------------------------------------------------------

-- Uma linha por pet ativo (e uma linha sem pet para tutores sem pets), buscando pelo
-- nome do tutor, telefone ou nome de qualquer pet.
drop function if exists public.buscar_clientes_fila(text);
create function public.buscar_clientes_fila(termo text)
returns table (
  id bigint,
  nome text,
  telefone text,
  nome_pet text,
  raca_pet text,
  porte_pet text,
  pet_id uuid,
  pet_especie text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limpo text := btrim(coalesce(termo, ''));
  v_digitos text := regexp_replace(coalesce(termo, ''), '\D', '', 'g');
begin
  if not public.pets_usuario_autorizado() then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  if char_length(v_limpo) < 2 then
    return;
  end if;

  return query
  with tutores as (
    select c.id
    from public.dados_cliente c
    where c.nome ilike '%' || v_limpo || '%'
       or c.telefone ilike '%' || v_limpo || '%'
       or (char_length(v_digitos) >= 4 and (c.telefone like '%' || v_digitos || '%' or c.sessionid like '%' || v_digitos || '%'))
    union
    select p.tutor_id
    from public.pets p
    where p.tutor_id is not null and p.status = 'ativo' and p.nome ilike '%' || v_limpo || '%'
    order by 1 desc
    limit 10
  )
  select c.id, c.nome, c.telefone,
         coalesce(p.nome, c.nome_pet), coalesce(p.raca, case when p.id is null then c.raca_pet end),
         coalesce(p.porte, case when p.id is null then c.porte_pet end),
         p.id, p.especie
  from tutores t
  join public.dados_cliente c on c.id = t.id
  left join public.pets p on p.tutor_id = c.id and p.status = 'ativo'
  order by c.id desc, p.created_at nulls first, p.nome
  limit 30;
end;
$$;

revoke all on function public.buscar_clientes_fila(text) from public, anon;
grant execute on function public.buscar_clientes_fila(text) to authenticated;

-- Pets ativos de um tutor (fila, totem, banho e tosa).
create or replace function public.listar_pets_tutor(p_tutor_id bigint)
returns table (
  id uuid,
  nome text,
  especie text,
  raca text,
  porte text,
  sexo text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.pets_usuario_autorizado() then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  return query
  select p.id, p.nome, p.especie, p.raca, p.porte, p.sexo
  from public.pets p
  where p.tutor_id = p_tutor_id and p.status = 'ativo'
  order by p.created_at, p.nome;
end;
$$;

revoke all on function public.listar_pets_tutor(bigint) from public, anon;
grant execute on function public.listar_pets_tutor(bigint) to authenticated;

-- Cadastro rápido presencial (módulo de fila): o tutor é encontrado pelo telefone e o
-- pet informado entra como mais um pet dele (a versão antiga sobrescrevia o pet anterior
-- e gravava dados_cliente.updated_at, coluna que não existe). Só é substituída se o
-- módulo de fila já criou a função.
do $$
begin
  if to_regprocedure('public.cadastrar_cliente_presencial(text, text, text, text, text)') is null then
    return;
  end if;

  execute $fn$
  create or replace function public.cadastrar_cliente_presencial(
  p_nome text,
  p_telefone text,
  p_nome_pet text default null,
  p_raca_pet text default null,
  p_porte_pet text default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $body$
declare
  v_cliente_id bigint;
  v_tel_limpo text;
begin
  if not public.pets_usuario_autorizado() then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;

  v_tel_limpo := regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g');
  if length(v_tel_limpo) between 10 and 11 then
    v_tel_limpo := '55' || v_tel_limpo;
  end if;

  if length(v_tel_limpo) < 10 then
    raise exception 'Telefone inválido para cadastro do WhatsApp.';
  end if;

  select c.id into v_cliente_id
  from public.dados_cliente c
  where c.telefone = v_tel_limpo or c.sessionid = (v_tel_limpo || '@s.whatsapp.net')
  order by c.id desc
  limit 1;

  if v_cliente_id is not null then
    update public.dados_cliente
    set nome = coalesce(nullif(btrim(p_nome), ''), nome)
    where id = v_cliente_id;
  else
    insert into public.dados_cliente (nome, telefone, sessionid, created_at)
    values (btrim(p_nome), v_tel_limpo, v_tel_limpo || '@s.whatsapp.net', now())
    returning id into v_cliente_id;
  end if;

  if nullif(btrim(coalesce(p_nome_pet, '')), '') is not null then
    perform public.pets_capturar_do_cadastro(v_cliente_id, p_nome_pet, p_raca_pet, p_porte_pet);
  end if;

  return v_cliente_id;
end;
$body$
  $fn$;

  execute 'revoke all on function public.cadastrar_cliente_presencial(text, text, text, text, text) from public, anon';
  execute 'grant execute on function public.cadastrar_cliente_presencial(text, text, text, text, text) to authenticated';
end $$;

-- ---------------------------------------------------------------------------
-- 7. Raças distintas (filtro da tela de clientes) a partir dos pets
-- ---------------------------------------------------------------------------
create or replace function public.get_distinct_pet_breeds()
returns table (breed text)
language sql
stable
security invoker
set search_path = public
as $$
  select distinct btrim(p.raca) as breed
  from public.pets p
  where p.status = 'ativo' and p.raca is not null and btrim(p.raca) <> ''
  order by breed asc;
$$;
