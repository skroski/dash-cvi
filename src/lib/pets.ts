import type { Pet, PetFormulario, PetStatus } from '@/types/pet';

export const ESPECIES_PET = [
  { valor: 'canina', rotulo: 'Cão' },
  { valor: 'felina', rotulo: 'Gato' },
  { valor: 'silvestre', rotulo: 'Silvestre / exótico' },
] as const;

export const SEXOS_PET = [
  { valor: 'macho', rotulo: 'Macho' },
  { valor: 'femea', rotulo: 'Fêmea' },
  { valor: 'indefinido', rotulo: 'Não informado' },
] as const;

export const PORTES_PET = ['mini', 'pequeno', 'médio', 'grande', 'gigante'] as const;

export const STATUS_PET: Array<{ valor: PetStatus; rotulo: string }> = [
  { valor: 'ativo', rotulo: 'Ativo' },
  { valor: 'inativo', rotulo: 'Inativo' },
  { valor: 'obito', rotulo: 'Óbito' },
];

export const rotuloEspecie = (valor?: string | null) =>
  ESPECIES_PET.find((e) => e.valor === valor)?.rotulo ?? (valor || 'Espécie não informada');

export const rotuloSexo = (valor?: string | null) => SEXOS_PET.find((s) => s.valor === valor)?.rotulo ?? '';

export const rotuloStatus = (valor?: string | null) => STATUS_PET.find((s) => s.valor === valor)?.rotulo ?? 'Ativo';

export const rotuloPorte = (valor?: string | null) =>
  valor ? valor.charAt(0).toUpperCase() + valor.slice(1) : '';

/** Normaliza para comparar nomes (mesma ideia do índice único do banco). */
export const normalizarNomePet = (nome: string) => nome.replace(/\s+/g, ' ').trim().toLowerCase();

/** Idade aproximada a partir da data de nascimento, ou da idade em anos salva. */
export function idadeTexto(pet: Pick<Pet, 'dataNascimento' | 'idade'>, hoje = new Date()): string {
  if (pet.dataNascimento) {
    const nasc = new Date(`${pet.dataNascimento}T12:00:00`);
    if (!Number.isNaN(nasc.getTime())) {
      let meses = (hoje.getFullYear() - nasc.getFullYear()) * 12 + (hoje.getMonth() - nasc.getMonth());
      if (hoje.getDate() < nasc.getDate()) meses -= 1;
      if (meses < 0) return '';
      if (meses < 12) return meses <= 1 ? `${Math.max(meses, 0)} mês` : `${meses} meses`;
      const anos = Math.floor(meses / 12);
      return anos === 1 ? '1 ano' : `${anos} anos`;
    }
  }
  if (pet.idade != null) return pet.idade === 1 ? '1 ano' : `${pet.idade} anos`;
  return '';
}

/** Resumo curto: "Gato · Siamês · pequeno · 3 anos". */
export function descricaoPet(pet: Pet): string {
  return [rotuloEspecie(pet.especie), pet.raca, pet.porte, idadeTexto(pet)].filter(Boolean).join(' · ');
}

export const formularioPetVazio = (): PetFormulario => ({
  nome: '',
  especie: 'canina',
  raca: '',
  sexo: 'macho',
  porte: '',
  dataNascimento: '',
  peso: '',
  castrado: false,
  microchip: '',
  status: 'ativo',
  observacoes: '',
});

export const formularioDoPet = (pet: Pet): PetFormulario => ({
  nome: pet.nome,
  especie: pet.especie || 'canina',
  raca: pet.raca ?? '',
  sexo: pet.sexo ?? 'macho',
  porte: pet.porte ?? '',
  dataNascimento: pet.dataNascimento ?? '',
  peso: pet.peso != null ? String(pet.peso).replace('.', ',') : '',
  castrado: pet.castrado,
  microchip: pet.microchip ?? '',
  status: pet.status,
  observacoes: pet.observacoes ?? '',
});

/** Valida o formulário e devolve a mensagem do primeiro problema (ou null). */
export function validarFormularioPet(form: PetFormulario, outrosNomes: string[] = []): string | null {
  const nome = form.nome.trim();
  if (!nome) return 'Informe o nome do pet.';
  if (nome.length > 80) return 'O nome do pet pode ter até 80 caracteres.';
  if (outrosNomes.some((n) => normalizarNomePet(n) === normalizarNomePet(nome))) {
    return 'Este tutor já tem um pet com esse nome.';
  }
  if (form.peso.trim()) {
    const peso = Number(form.peso.replace(',', '.'));
    if (!Number.isFinite(peso) || peso <= 0 || peso > 250) return 'Peso inválido (use kg, até 250).';
  }
  if (form.dataNascimento && new Date(`${form.dataNascimento}T12:00:00`) > new Date()) {
    return 'A data de nascimento não pode estar no futuro.';
  }
  return null;
}

/** Linha do banco (public.pets) -> Pet. */
export function petDaLinha(row: Record<string, unknown>): Pet {
  const status = String(row.status ?? 'ativo') as PetStatus;
  return {
    id: String(row.id),
    tutorId: row.tutor_id == null ? null : Number(row.tutor_id),
    nome: String(row.nome ?? ''),
    especie: String(row.especie ?? 'canina'),
    raca: (row.raca as string | null) ?? null,
    sexo: (row.sexo as string | null) ?? null,
    porte: (row.porte as string | null) ?? null,
    dataNascimento: (row.data_nascimento as string | null) ?? null,
    idade: row.idade == null ? null : Number(row.idade),
    peso: row.peso == null ? null : Number(row.peso),
    castrado: Boolean(row.castrado),
    microchip: (row.microchip as string | null) ?? null,
    status: STATUS_PET.some((s) => s.valor === status) ? status : 'ativo',
    observacoes: (row.observacoes as string | null) ?? null,
    createdAt: (row.created_at as string | null) ?? null,
  };
}

/** Formulário -> colunas de public.pets. */
export function linhaDoFormulario(form: PetFormulario): Record<string, unknown> {
  const texto = (v: string) => v.trim() || null;
  return {
    nome: form.nome.replace(/\s+/g, ' ').trim(),
    especie: form.especie || 'canina',
    raca: texto(form.raca),
    sexo: form.sexo || 'macho',
    porte: texto(form.porte),
    data_nascimento: form.dataNascimento || null,
    peso: form.peso.trim() ? Number(form.peso.replace(',', '.')) : null,
    castrado: form.castrado,
    microchip: texto(form.microchip),
    status: form.status,
    observacoes: texto(form.observacoes),
  };
}

/** Nomes separados por vírgula, ponto e vírgula, "e" ou "&" (mesma regra do banco). */
export function nomesDePets(valor: unknown): string[] {
  return String(valor ?? '')
    .split(/\s*(?:,|;|&|\s+e\s+)\s*/i)
    .map((nome) => nome.trim())
    .filter(Boolean);
}
