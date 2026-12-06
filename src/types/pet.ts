/** Pet de um tutor (tabela public.pets). Um tutor (dados_cliente) pode ter vários pets. */
export type PetEspecie = 'canina' | 'felina' | 'silvestre';
export type PetSexo = 'macho' | 'femea' | 'indefinido';
export type PetStatus = 'ativo' | 'inativo' | 'obito';

export interface Pet {
  id: string;
  tutorId: number | null;
  nome: string;
  especie: string;
  raca: string | null;
  sexo: string | null;
  porte: string | null;
  dataNascimento: string | null;
  idade: number | null;
  peso: number | null;
  castrado: boolean;
  microchip: string | null;
  status: PetStatus;
  observacoes: string | null;
  createdAt: string | null;
}

/** Dados editáveis no formulário (o id e o tutor vêm de fora). */
export interface PetFormulario {
  nome: string;
  especie: string;
  raca: string;
  sexo: string;
  porte: string;
  dataNascimento: string;
  peso: string;
  castrado: boolean;
  microchip: string;
  status: PetStatus;
  observacoes: string;
}
