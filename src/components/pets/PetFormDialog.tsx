import { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2 } from 'lucide-react';
import {
  ESPECIES_PET,
  PORTES_PET,
  SEXOS_PET,
  STATUS_PET,
  formularioDoPet,
  formularioPetVazio,
  rotuloPorte,
  validarFormularioPet,
} from '@/lib/pets';
import type { Pet, PetFormulario } from '@/types/pet';

const SEM_PORTE = '__sem_porte__';

interface PetFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pet em edição; ausente = novo pet. */
  pet?: Pet | null;
  tutorNome?: string;
  /** Nomes dos outros pets do tutor, para avisar nome repetido antes de salvar. */
  outrosNomes?: string[];
  salvando?: boolean;
  onSalvar: (form: PetFormulario) => Promise<unknown> | void;
}

export default function PetFormDialog({
  open,
  onOpenChange,
  pet,
  tutorNome,
  outrosNomes = [],
  salvando = false,
  onSalvar,
}: PetFormDialogProps) {
  const [form, setForm] = useState<PetFormulario>(formularioPetVazio);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setForm(pet ? formularioDoPet(pet) : formularioPetVazio());
      setErro(null);
    }
  }, [open, pet]);

  const alterar = <K extends keyof PetFormulario>(campo: K, valor: PetFormulario[K]) =>
    setForm((atual) => ({ ...atual, [campo]: valor }));

  const enviar = async () => {
    const problema = validarFormularioPet(form, outrosNomes);
    if (problema) {
      setErro(problema);
      return;
    }
    setErro(null);
    try {
      await onSalvar(form);
      onOpenChange(false);
    } catch {
      // O hook já mostra o erro; o formulário fica aberto para correção.
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{pet ? `Editar ${pet.nome}` : 'Novo pet'}</DialogTitle>
          <DialogDescription>
            {tutorNome ? `Pet de ${tutorNome}. ` : ''}Um tutor pode ter quantos pets precisar.
          </DialogDescription>
        </DialogHeader>

        <form
          className="grid gap-4 py-2"
          onSubmit={(e) => {
            e.preventDefault();
            void enviar();
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="pet-nome">Nome*</Label>
            <Input
              id="pet-nome"
              value={form.nome}
              maxLength={80}
              autoFocus
              onChange={(e) => alterar('nome', e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="pet-especie">Espécie</Label>
              <Select value={form.especie} onValueChange={(v) => alterar('especie', v)}>
                <SelectTrigger id="pet-especie"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ESPECIES_PET.map((e) => <SelectItem key={e.valor} value={e.valor}>{e.rotulo}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pet-raca">Raça</Label>
              <Input id="pet-raca" value={form.raca} maxLength={80} onChange={(e) => alterar('raca', e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pet-sexo">Sexo</Label>
              <Select value={form.sexo} onValueChange={(v) => alterar('sexo', v)}>
                <SelectTrigger id="pet-sexo"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SEXOS_PET.map((s) => <SelectItem key={s.valor} value={s.valor}>{s.rotulo}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pet-porte">Porte</Label>
              <Select value={form.porte || SEM_PORTE} onValueChange={(v) => alterar('porte', v === SEM_PORTE ? '' : v)}>
                <SelectTrigger id="pet-porte"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={SEM_PORTE}>Não informado</SelectItem>
                  {PORTES_PET.map((p) => <SelectItem key={p} value={p}>{rotuloPorte(p)}</SelectItem>)}
                  {form.porte && !(PORTES_PET as readonly string[]).includes(form.porte) && (
                    <SelectItem value={form.porte}>{rotuloPorte(form.porte)}</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pet-nascimento">Nascimento</Label>
              <Input
                id="pet-nascimento"
                type="date"
                value={form.dataNascimento}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(e) => alterar('dataNascimento', e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pet-peso">Peso (kg)</Label>
              <Input
                id="pet-peso"
                inputMode="decimal"
                placeholder="Ex.: 12,5"
                value={form.peso}
                onChange={(e) => alterar('peso', e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pet-microchip">Microchip</Label>
              <Input id="pet-microchip" value={form.microchip} maxLength={40} onChange={(e) => alterar('microchip', e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pet-status">Situação</Label>
              <Select value={form.status} onValueChange={(v) => alterar('status', v as PetFormulario['status'])}>
                <SelectTrigger id="pet-status"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STATUS_PET.map((s) => <SelectItem key={s.valor} value={s.valor}>{s.rotulo}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Switch id="pet-castrado" checked={form.castrado} onCheckedChange={(v) => alterar('castrado', v)} />
            <Label htmlFor="pet-castrado">Castrado</Label>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="pet-obs">Observações</Label>
            <Textarea id="pet-obs" rows={3} value={form.observacoes} onChange={(e) => alterar('observacoes', e.target.value)} />
          </div>

          {erro && <p className="text-sm text-destructive" role="alert">{erro}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button type="submit" disabled={salvando}>
              {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {pet ? 'Salvar pet' : 'Cadastrar pet'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
