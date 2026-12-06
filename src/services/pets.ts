/**
 * Pets dos tutores (public.pets). Um tutor pode ter vários pets; o resumo antigo em
 * dados_cliente.nome_pet ("Thor, Mel") é mantido pelo banco a partir desta tabela.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { linhaDoFormulario, petDaLinha } from '@/lib/pets';
import type { Pet, PetFormulario } from '@/types/pet';

// public.pets ainda não está nos tipos gerados do projeto.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as unknown as SupabaseClient<any>;

const COLUNAS = 'id,tutor_id,nome,especie,raca,sexo,porte,data_nascimento,idade,peso,castrado,microchip,status,observacoes,created_at';

const ordenar = (pets: Pet[]) =>
  pets.sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || a.nome.localeCompare(b.nome));

/** Todos os pets de um tutor (ativos, inativos e óbitos), do mais antigo ao mais novo. */
export async function listarPetsDoTutor(tutorId: number): Promise<Pet[]> {
  const { data, error } = await db.from('pets').select(COLUNAS).eq('tutor_id', tutorId);
  if (error) throw new Error(error.message);
  return ordenar((data ?? []).map(petDaLinha));
}

/** Pets de vários tutores de uma vez (uma consulta só, para a página visível da tabela). */
export async function listarPetsDosTutores(tutorIds: number[]): Promise<Map<number, Pet[]>> {
  const mapa = new Map<number, Pet[]>();
  const ids = [...new Set(tutorIds.filter((id) => Number.isFinite(id)))];
  if (!ids.length) return mapa;
  const { data, error } = await db
    .from('pets')
    .select('id,tutor_id,nome,especie,raca,sexo,porte,data_nascimento,idade,status,created_at')
    .in('tutor_id', ids);
  if (error) throw new Error(error.message);
  for (const pet of ordenar((data ?? []).map(petDaLinha))) {
    if (pet.tutorId == null) continue;
    mapa.set(pet.tutorId, [...(mapa.get(pet.tutorId) ?? []), pet]);
  }
  return mapa;
}

function mensagemErro(error: { code?: string; message?: string }): string {
  if (error.code === '23505') return 'Este tutor já tem um pet com esse nome.';
  if (error.code === '42501') return 'Sem permissão para alterar pets.';
  return error.message || 'Não foi possível salvar o pet.';
}

export async function criarPet(tutorId: number, form: PetFormulario): Promise<Pet> {
  const { data, error } = await db
    .from('pets')
    .insert({ ...linhaDoFormulario(form), tutor_id: tutorId })
    .select(COLUNAS)
    .single();
  if (error || !data) throw new Error(mensagemErro(error ?? {}));
  return petDaLinha(data);
}

export async function atualizarPet(petId: string, form: PetFormulario): Promise<Pet> {
  const { data, error } = await db.from('pets').update(linhaDoFormulario(form)).eq('id', petId).select(COLUNAS).single();
  if (error || !data) throw new Error(mensagemErro(error ?? {}));
  return petDaLinha(data);
}

export async function alterarStatusPet(petId: string, status: Pet['status']): Promise<void> {
  const { error } = await db.from('pets').update({ status }).eq('id', petId);
  if (error) throw new Error(mensagemErro(error));
}

export type ResultadoRemocao = 'excluido' | 'inativado';

/** O banco recusa excluir pet com histórico clínico (gatilho pets_proteger_historico). */
const temHistorico = (error: { message?: string }) => String(error.message ?? '').includes('pet_com_historico');

/**
 * Remove o pet do tutor: exclui de vez quando não há histórico clínico; com histórico,
 * apenas inativa (prontuários e internações são preservados).
 */
export async function removerPet(petId: string): Promise<ResultadoRemocao> {
  const { error } = await db.from('pets').delete().eq('id', petId);
  if (!error) return 'excluido';
  if (!temHistorico(error)) throw new Error(mensagemErro(error));
  await alterarStatusPet(petId, 'inativo');
  return 'inativado';
}

/** Antes de excluir um tutor: apaga os pets sem histórico; os com histórico ficam (sem tutor). */
export async function prepararExclusaoDoTutor(tutorId: number): Promise<{ excluidos: number; preservados: number }> {
  const pets = await listarPetsDoTutor(tutorId);
  let excluidos = 0;
  let preservados = 0;
  for (const pet of pets) {
    const { error } = await db.from('pets').delete().eq('id', pet.id);
    if (error) preservados++;
    else excluidos++;
  }
  return { excluidos, preservados };
}

/** Linha de busca tutor + pet (uma por pet ativo), via RPC — funciona também para o totem. */
export interface TutorPetBusca {
  id: number;
  nome: string | null;
  telefone: string | null;
  nome_pet: string | null;
  raca_pet: string | null;
  porte_pet: string | null;
  pet_id: string | null;
  pet_especie: string | null;
}

export async function buscarTutoresEPets(termo: string): Promise<TutorPetBusca[]> {
  const limpo = termo.trim();
  if (limpo.length < 2) return [];
  const { data, error } = await db.rpc('buscar_clientes_fila', { termo: limpo });
  if (error) throw new Error(error.message);
  return (data ?? []) as TutorPetBusca[];
}

/** Pets ativos de um tutor via RPC (fila, totem e banho e tosa não leem a tabela direto). */
export async function listarPetsAtivosDoTutor(tutorId: number): Promise<Array<{ id: string; nome: string; especie: string | null; raca: string | null; porte: string | null }>> {
  const { data, error } = await db.rpc('listar_pets_tutor', { p_tutor_id: tutorId });
  if (error) throw new Error(error.message);
  return (data ?? []) as Array<{ id: string; nome: string; especie: string | null; raca: string | null; porte: string | null }>;
}
