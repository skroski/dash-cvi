/**
 * Pets do tutor para o assistente: um tutor pode ter vários pets (tabela public.pets).
 * Puro: decide o que gravar, qual pet um agendamento envolve e como apresentar os pets ao modelo.
 */

import { nomesDePets } from './agenda_agendamento.ts';
export { nomesDePets };

export interface PetAssistente {
  id?: string | null;
  nome: string;
  especie?: string | null;
  raca?: string | null;
  porte?: string | null;
  sexo?: string | null;
}

export type CamposPet = Partial<Record<'raca' | 'porte' | 'especie' | 'sexo', string>>;

export type AcaoPet =
  | { acao: 'criar'; nome: string; campos: CamposPet }
  | { acao: 'atualizar'; id: string; nome: string; campos: CamposPet };

export interface PlanoGravacaoPets {
  acoes: AcaoPet[];
  rejeitados: Array<{ campo: string; motivo: string; mensagem?: string; pets?: string[] }>;
}

/** Compara nomes sem diferenciar maiúsculas, acentos e espaços extras. */
export function normalizarNomePet(nome: unknown): string {
  return String(nome ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function encontrarPet(nome: unknown, pets: PetAssistente[]): PetAssistente | undefined {
  const alvo = normalizarNomePet(nome);
  return alvo ? pets.find((p) => normalizarNomePet(p.nome) === alvo) : undefined;
}

/** Espécie em texto livre ("cachorro", "gata") -> valor do cadastro. */
export function normalizarEspecie(valor: unknown): string | undefined {
  const t = normalizarNomePet(valor);
  if (!t) return undefined;
  if (/^(cao|caes|cachorr|cadel|canin|dog|filhote de cachorro)/.test(t)) return 'canina';
  if (/^(gat|felin|cat)/.test(t)) return 'felina';
  return 'silvestre';
}

export function normalizarSexo(valor: unknown): string | undefined {
  const t = normalizarNomePet(valor);
  if (!t) return undefined;
  if (/^(f|femea|menina|gata|cadela)/.test(t)) return 'femea';
  if (/^(m|macho|menino|gato|cachorro)/.test(t)) return 'macho';
  return 'indefinido';
}

/**
 * Decide o que grava_info faz com os dados de pet informados.
 * - nome_pet com um nome: cria o pet ou atualiza o existente com raça/porte/espécie/sexo.
 * - nome_pet com vários nomes: cria os que faltam; detalhes ficam para um pet por vez.
 * - só detalhes, sem nome: valem para o único pet do tutor; com vários, pergunta qual.
 */
export function planejarGravacaoPets(
  valores: Partial<Record<'nome_pet' | 'raca_pet' | 'porte_pet' | 'especie_pet' | 'sexo_pet', string>>,
  pets: PetAssistente[],
): PlanoGravacaoPets {
  const campos: CamposPet = {};
  if (valores.raca_pet) campos.raca = valores.raca_pet;
  if (valores.porte_pet) campos.porte = valores.porte_pet;
  const especie = normalizarEspecie(valores.especie_pet);
  if (especie) campos.especie = especie;
  const sexo = normalizarSexo(valores.sexo_pet);
  if (sexo) campos.sexo = sexo;
  const temDetalhes = Object.keys(campos).length > 0;
  const nomes = nomesDePets(valores.nome_pet);
  const acoes: AcaoPet[] = [];
  const rejeitados: PlanoGravacaoPets['rejeitados'] = [];

  if (!nomes.length) {
    if (!temDetalhes) return { acoes, rejeitados };
    if (pets.length === 1 && pets[0].id) {
      acoes.push({ acao: 'atualizar', id: pets[0].id, nome: pets[0].nome, campos });
    } else {
      rejeitados.push(pets.length > 1
        ? { campo: 'nome_pet', motivo: 'qual_pet', pets: pets.map((p) => p.nome), mensagem: 'O tutor tem mais de um pet: pergunte de qual pet são esses dados e envie nome_pet junto.' }
        : { campo: 'nome_pet', motivo: 'nome_pet_obrigatorio', mensagem: 'Pergunte o nome do pet e envie nome_pet junto com os dados dele.' });
    }
    return { acoes, rejeitados };
  }

  for (const nome of nomes) {
    const existente = encontrarPet(nome, pets);
    const detalhes = nomes.length === 1 ? campos : {};
    if (existente?.id) {
      if (Object.keys(detalhes).length) acoes.push({ acao: 'atualizar', id: existente.id, nome: existente.nome, campos: detalhes });
    } else if (!existente) {
      acoes.push({ acao: 'criar', nome: nome.slice(0, 80), campos: detalhes });
    }
  }
  if (nomes.length > 1 && temDetalhes) {
    rejeitados.push({ campo: 'raca_pet', motivo: 'um_pet_por_vez', mensagem: 'Raça, porte, espécie e sexo são gravados um pet por vez: chame grava_info para cada pet com o nome_pet dele.' });
  }
  return { acoes, rejeitados };
}

export type ResolucaoPets =
  | { ok: true; pets: PetAssistente[]; nomePet: string }
  | { ok: false; erro: 'qual_pet'; pets: string[] };

/**
 * Pets de um agendamento: os citados pelo modelo (mesmo que ainda não cadastrados) ou,
 * sem citação, o único pet do tutor. Com vários pets e nenhuma citação, é preciso perguntar.
 */
export function resolverPetsAgendamento(citados: string, pets: PetAssistente[]): ResolucaoPets {
  const nomes = nomesDePets(citados);
  if (nomes.length) {
    const resolvidos = nomes.map((nome) => encontrarPet(nome, pets) ?? { nome });
    return { ok: true, pets: resolvidos, nomePet: resolvidos.map((p) => p.nome).join(', ') };
  }
  if (pets.length === 1) return { ok: true, pets, nomePet: pets[0].nome };
  if (pets.length > 1) return { ok: false, erro: 'qual_pet', pets: pets.map((p) => p.nome) };
  return { ok: true, pets: [], nomePet: '' };
}

const limpar = (valor: unknown, limite: number) => String(valor ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limite);

const ESPECIE_TEXTO: Record<string, string> = { canina: 'cão', felina: 'gato', silvestre: 'silvestre/exótico' };

/** Linha curta de um pet: "Thor (cão, Labrador, porte grande)". */
export function descreverPet(pet: PetAssistente): string {
  const partes = [
    ESPECIE_TEXTO[String(pet.especie ?? '')] ?? limpar(pet.especie, 30),
    limpar(pet.raca, 60),
    pet.porte ? `porte ${limpar(pet.porte, 30)}` : '',
  ].filter(Boolean);
  return `${limpar(pet.nome, 80)}${partes.length ? ` (${partes.join(', ')})` : ''}`;
}

/** Valores das variáveis {{pet_nome}}, {{pet_raca}} e {{pet_porte}} para um ou vários pets. */
export function resumoPetsVariaveis(pets: PetAssistente[]): { petNome: string | null; petRaca: string | null; petPorte: string | null } {
  if (!pets.length) return { petNome: null, petRaca: null, petPorte: null };
  if (pets.length === 1) return { petNome: pets[0].nome, petRaca: pets[0].raca ?? null, petPorte: pets[0].porte ?? null };
  const porPet = (campo: 'raca' | 'porte') => {
    const itens = pets.filter((p) => p[campo]).map((p) => `${p.nome}: ${p[campo]}`);
    return itens.length ? itens.join('; ') : null;
  };
  return { petNome: pets.map((p) => p.nome).join(', '), petRaca: porPet('raca'), petPorte: porPet('porte') };
}

/** Bloco do prompt de sistema com os pets do tutor desta conversa. */
export function contextoPetsDoTutor(pets: PetAssistente[]): string {
  if (!pets.length) {
    return 'Pets do tutor desta conversa: nenhum cadastrado ainda. Quando o tutor disser o nome do pet, grave com grava_info (um pet por vez; o tutor pode ter vários).';
  }
  const linhas = pets.slice(0, 15).map((pet) => `- ${descreverPet(pet)}`);
  const orientacao = pets.length > 1
    ? 'O tutor tem mais de um pet: confirme para qual pet (ou quais) é o atendimento antes de agendar, e use exatamente estes nomes em nome_pet. Pet novo: grave com grava_info.'
    : 'Use este nome em nome_pet. Se o tutor falar de outro pet, grave o novo pet com grava_info (o tutor pode ter vários).';
  return `Pets cadastrados do tutor desta conversa:\n${linhas.join('\n')}\n${orientacao}`;
}
