-- ============================================================================
-- FILA PRESENCIAL: EDITAR E REMOVER ITENS DA FILA (MANIPULAÇÃO MANUAL)
-- Idempotente. Permite alterar dados/prioridade/sala/serviço de itens ativos
-- (inclusive após check-in do Google Agenda) e remover itens da fila com
-- segurança (bloqueado para anon e papel totem).
-- ============================================================================

create or replace function public.editar_item_fila(
  p_item_id uuid,
  p_tutor_nome text,
  p_pet_nome text default null,
  p_veterinario_nome text default null,
  p_prioridade text default null,
  p_motivo_resumido text default null,
  p_servico_id uuid default null,
  p_sala_id uuid default null,
  p_telefone text default null,
  p_limpar_sala boolean default false
)
returns public.fila_itens
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.fila_itens;
  v_tutor text;
  v_prioridade text;
  v_servico_id uuid;
  v_sala_id uuid;
  v_telefone text;
begin
  perform public.fila_exige_equipe();

  select * into v_item from public.fila_itens where id = p_item_id for update;
  if not found then
    raise exception 'Item da fila não encontrado' using errcode = 'P0002';
  end if;
  if v_item.status in ('finalizado', 'cancelado') then
    raise exception 'Não é possível editar atendimento já finalizado ou cancelado.' using errcode = '55000';
  end if;

  v_tutor := nullif(btrim(p_tutor_nome), '');
  if v_tutor is null then
    raise exception 'Nome do tutor é obrigatório' using errcode = '22023';
  end if;

  v_prioridade := coalesce(p_prioridade, v_item.prioridade);
  if v_prioridade not in ('normal', 'prioridade', 'emergencia') then
    raise exception 'Prioridade inválida' using errcode = '22023';
  end if;

  v_servico_id := coalesce(p_servico_id, v_item.servico_id);
  if not exists (select 1 from public.fila_servicos s where s.id = v_servico_id) then
    raise exception 'Serviço inexistente' using errcode = '22023';
  end if;

  if p_limpar_sala then
    v_sala_id := null;
  else
    v_sala_id := coalesce(p_sala_id, v_item.sala_id);
  end if;
  if v_sala_id is not null and not exists (select 1 from public.fila_salas s where s.id = v_sala_id) then
    raise exception 'Sala inexistente' using errcode = '22023';
  end if;

  if nullif(btrim(p_telefone), '') is not null then
    v_telefone := public.fila_normalizar_telefone(p_telefone);
    if v_telefone is null then
      raise exception 'Telefone inválido (informe DDD + número).' using errcode = '22023';
    end if;
  else
    v_telefone := null;
  end if;

  update public.fila_itens
  set tutor_nome = v_tutor,
      pet_nome = nullif(btrim(p_pet_nome), ''),
      veterinario_nome = nullif(btrim(p_veterinario_nome), ''),
      prioridade = v_prioridade,
      motivo_resumido = nullif(btrim(p_motivo_resumido), ''),
      servico_id = v_servico_id,
      sala_id = v_sala_id,
      telefone = v_telefone,
      updated_at = now()
  where id = p_item_id
  returning * into v_item;

  return v_item;
end $$;

revoke all on function public.editar_item_fila(uuid, text, text, text, text, text, uuid, uuid, text, boolean) from public, anon;
grant execute on function public.editar_item_fila(uuid, text, text, text, text, text, uuid, uuid, text, boolean) to authenticated;

create or replace function public.excluir_item_fila(p_item_id uuid)
returns public.fila_itens
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.fila_itens;
begin
  perform public.fila_exige_equipe();

  delete from public.fila_itens
  where id = p_item_id
  returning * into v_item;

  if not found then
    raise exception 'Item da fila não encontrado' using errcode = 'P0002';
  end if;

  return v_item;
end $$;

revoke all on function public.excluir_item_fila(uuid) from public, anon;
grant execute on function public.excluir_item_fila(uuid) to authenticated;

notify pgrst, 'reload schema';
