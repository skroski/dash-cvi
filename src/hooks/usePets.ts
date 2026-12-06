import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  alterarStatusPet,
  atualizarPet,
  criarPet,
  listarPetsDoTutor,
  removerPet,
} from '@/services/pets';
import type { Pet, PetFormulario } from '@/types/pet';

export const chavePetsDoTutor = (tutorId: number | null | undefined) => ['pets', 'tutor', tutorId ?? null] as const;

/** CRUD dos pets de um tutor. `onAlterado` avisa quem mostra o resumo (ex.: tabela de clientes). */
export function usePetsDoTutor(tutorId: number | null | undefined, onAlterado?: () => void) {
  const queryClient = useQueryClient();
  const chave = chavePetsDoTutor(tutorId);
  const habilitado = typeof tutorId === 'number' && Number.isFinite(tutorId);

  const consulta = useQuery({
    queryKey: chave,
    queryFn: () => listarPetsDoTutor(tutorId as number),
    enabled: habilitado,
    staleTime: 30_000,
  });

  const aposMudanca = () => {
    queryClient.invalidateQueries({ queryKey: chave });
    queryClient.invalidateQueries({ queryKey: ['pets', 'tutores'] });
    onAlterado?.();
  };

  const salvar = useMutation({
    mutationFn: async ({ id, form }: { id?: string; form: PetFormulario }) =>
      id ? atualizarPet(id, form) : criarPet(tutorId as number, form),
    onSuccess: (pet, { id }) => {
      toast.success(id ? 'Pet atualizado' : 'Pet cadastrado', { description: pet.nome });
      aposMudanca();
    },
    onError: (e: Error) => toast.error('Não foi possível salvar o pet', { description: e.message }),
  });

  const mudarStatus = useMutation({
    mutationFn: ({ pet, status }: { pet: Pet; status: Pet['status'] }) => alterarStatusPet(pet.id, status),
    onSuccess: (_, { pet, status }) => {
      toast.success(status === 'ativo' ? 'Pet reativado' : 'Pet inativado', { description: pet.nome });
      aposMudanca();
    },
    onError: (e: Error) => toast.error('Não foi possível alterar o pet', { description: e.message }),
  });

  const remover = useMutation({
    mutationFn: (pet: Pet) => removerPet(pet.id),
    onSuccess: (resultado, pet) => {
      if (resultado === 'excluido') toast.success('Pet excluído', { description: pet.nome });
      else toast.info('Pet inativado', { description: `${pet.nome} tem histórico clínico, então foi inativado em vez de excluído.` });
      aposMudanca();
    },
    onError: (e: Error) => toast.error('Não foi possível excluir o pet', { description: e.message }),
  });

  return {
    pets: consulta.data ?? [],
    carregando: consulta.isLoading && habilitado,
    erro: consulta.error as Error | null,
    salvar,
    mudarStatus,
    remover,
  };
}
