import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Cat, Dog, FileText, Loader2, MoreVertical, PawPrint, Pencil, Plus, RotateCcw, Trash2, UserX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import PetFormDialog from './PetFormDialog';
import { usePetsDoTutor } from '@/hooks/usePets';
import { descricaoPet, rotuloSexo, rotuloStatus } from '@/lib/pets';
import type { Pet } from '@/types/pet';

interface PetsSectionProps {
  tutorId: number;
  tutorNome?: string;
  tutorTelefone?: string | null;
  /** Chamado após qualquer mudança (para recarregar o resumo de pets do tutor). */
  onAlterado?: () => void;
  /** Versão compacta (painel lateral do chat): sem link para o prontuário. */
  compacto?: boolean;
}

function IconeEspecie({ especie, className }: { especie: string; className?: string }) {
  if (especie === 'felina') return <Cat className={className} />;
  if (especie === 'canina') return <Dog className={className} />;
  return <PawPrint className={className} />;
}

export default function PetsSection({ tutorId, tutorNome, tutorTelefone, onAlterado, compacto = false }: PetsSectionProps) {
  const { pets, carregando, erro, salvar, mudarStatus, remover } = usePetsDoTutor(tutorId, onAlterado);
  const [formAberto, setFormAberto] = useState(false);
  const [emEdicao, setEmEdicao] = useState<Pet | null>(null);
  const [paraExcluir, setParaExcluir] = useState<Pet | null>(null);
  const [mostrarInativos, setMostrarInativos] = useState(false);

  const ativos = useMemo(() => pets.filter((p) => p.status === 'ativo'), [pets]);
  const inativos = useMemo(() => pets.filter((p) => p.status !== 'ativo'), [pets]);
  const visiveis = mostrarInativos ? pets : ativos;

  const abrirNovo = () => {
    setEmEdicao(null);
    setFormAberto(true);
  };
  const abrirEdicao = (pet: Pet) => {
    setEmEdicao(pet);
    setFormAberto(true);
  };

  const linkProntuario = (pet: Pet) => {
    const params = new URLSearchParams({ petId: pet.id, clientId: String(tutorId), pet: pet.nome });
    if (tutorNome) params.set('tutor', tutorNome);
    if (tutorTelefone) params.set('telefone', tutorTelefone);
    return `/prontuario?${params.toString()}`;
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-muted-foreground">
          Pets {ativos.length > 0 && <span className="text-foreground">({ativos.length})</span>}
        </h3>
        <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={abrirNovo}>
          <Plus className="h-3.5 w-3.5" />
          Adicionar pet
        </Button>
      </div>

      {carregando ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando pets…
        </div>
      ) : erro ? (
        <p className="text-sm text-destructive">Não foi possível carregar os pets: {erro.message}</p>
      ) : visiveis.length === 0 ? (
        <div className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
          {inativos.length ? 'Nenhum pet ativo.' : 'Nenhum pet cadastrado para este tutor.'}
        </div>
      ) : (
        <ul className="space-y-2">
          {visiveis.map((pet) => (
            <li
              key={pet.id}
              className={`flex items-start gap-3 rounded-md border p-3 ${pet.status !== 'ativo' ? 'opacity-60' : ''}`}
            >
              <div className="mt-0.5 rounded-full bg-primary/10 p-2 text-primary">
                <IconeEspecie especie={pet.especie} className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    className="truncate text-sm font-semibold hover:underline"
                    onClick={() => abrirEdicao(pet)}
                  >
                    {pet.nome}
                  </button>
                  {pet.status !== 'ativo' && <Badge variant="secondary" className="h-5 text-[10px]">{rotuloStatus(pet.status)}</Badge>}
                  {pet.castrado && <Badge variant="outline" className="h-5 text-[10px]">Castrado</Badge>}
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {[descricaoPet(pet), rotuloSexo(pet.sexo), pet.peso ? `${String(pet.peso).replace('.', ',')} kg` : ''].filter(Boolean).join(' · ')}
                </p>
                {pet.observacoes && !compacto && <p className="mt-1 line-clamp-2 text-xs">{pet.observacoes}</p>}
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label={`Ações de ${pet.nome}`}>
                    <MoreVertical className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => abrirEdicao(pet)}>
                    <Pencil className="mr-2 h-4 w-4" /> Editar
                  </DropdownMenuItem>
                  {!compacto && (
                    <DropdownMenuItem asChild>
                      <Link to={linkProntuario(pet)}>
                        <FileText className="mr-2 h-4 w-4" /> Prontuário
                      </Link>
                    </DropdownMenuItem>
                  )}
                  {pet.status === 'ativo' ? (
                    <DropdownMenuItem onClick={() => mudarStatus.mutate({ pet, status: 'inativo' })}>
                      <UserX className="mr-2 h-4 w-4" /> Inativar
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onClick={() => mudarStatus.mutate({ pet, status: 'ativo' })}>
                      <RotateCcw className="mr-2 h-4 w-4" /> Reativar
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setParaExcluir(pet)}>
                    <Trash2 className="mr-2 h-4 w-4" /> Excluir
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
        </ul>
      )}

      {inativos.length > 0 && (
        <button
          type="button"
          className="text-xs text-muted-foreground underline-offset-2 hover:underline"
          onClick={() => setMostrarInativos((v) => !v)}
        >
          {mostrarInativos ? 'Ocultar inativos' : `Mostrar inativos e óbitos (${inativos.length})`}
        </button>
      )}

      <PetFormDialog
        open={formAberto}
        onOpenChange={setFormAberto}
        pet={emEdicao}
        tutorNome={tutorNome}
        outrosNomes={pets.filter((p) => p.id !== emEdicao?.id).map((p) => p.nome)}
        salvando={salvar.isPending}
        onSalvar={(form) => salvar.mutateAsync({ id: emEdicao?.id, form })}
      />

      <AlertDialog open={!!paraExcluir} onOpenChange={(open) => !open && setParaExcluir(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {paraExcluir?.nome}?</AlertDialogTitle>
            <AlertDialogDescription>
              Se o pet tiver prontuários, internações ou consentimentos, ele será apenas inativado para
              preservar o histórico clínico. Sem histórico, a exclusão é definitiva.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (paraExcluir) remover.mutate(paraExcluir);
                setParaExcluir(null);
              }}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
