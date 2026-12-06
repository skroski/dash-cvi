import { FormEvent, useEffect, useState } from 'react';
import { Pencil, Check } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  QUEUE_ORIGIN_LABEL,
  type QueueItem,
  type QueuePriority,
  type QueueRoom,
  type QueueService,
} from '@/types/fila';

interface QueueEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: QueueItem | null;
  services: QueueService[];
  rooms: QueueRoom[];
  onSave: (data: {
    id: string;
    serviceId: string;
    tutorName: string;
    petName?: string | null;
    veterinarianName?: string | null;
    priority: QueuePriority;
    motivoResumido?: string | null;
    roomId?: string | null;
    phone?: string | null;
  }) => Promise<void>;
}

export default function QueueEditDialog({
  open,
  onOpenChange,
  item,
  services,
  rooms,
  onSave,
}: QueueEditDialogProps) {
  const [serviceId, setServiceId] = useState('');
  const [roomId, setRoomId] = useState('none');
  const [priority, setPriority] = useState<QueuePriority>('normal');
  const [tutorName, setTutorName] = useState('');
  const [petName, setPetName] = useState('');
  const [phone, setPhone] = useState('');
  const [veterinarianName, setVeterinarianName] = useState('');
  const [motivoResumido, setMotivoResumido] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && item) {
      setServiceId(item.serviceId || '');
      setRoomId(item.roomId || 'none');
      setPriority(item.priority || 'normal');
      setTutorName(item.tutorName || '');
      setPetName(item.petName || '');
      setPhone(item.phone || '');
      setVeterinarianName(item.veterinarianName || '');
      setMotivoResumido(item.motivoResumido || '');
    }
  }, [open, item]);

  if (!item) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!serviceId || !tutorName.trim()) return;
    try {
      setSubmitting(true);
      await onSave({
        id: item.id,
        serviceId,
        tutorName: tutorName.trim(),
        petName: petName.trim() || null,
        veterinarianName: veterinarianName.trim() || null,
        priority,
        motivoResumido: motivoResumido.trim() || null,
        roomId: roomId !== 'none' ? roomId : null,
        phone: phone.replace(/\D/g, '') || null,
      });
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="grid h-8 w-8 place-items-center rounded-lg bg-primary/10 text-primary">
              <Pencil className="h-4 w-4" />
            </div>
            <div>
              <DialogTitle className="flex items-center gap-2 text-base">
                <span>Alterar Atendimento</span>
                <Badge variant="outline" className="font-mono text-xs">
                  {item.ticket}
                </Badge>
                {item.origin && item.origin !== 'balcao' && (
                  <Badge variant="secondary" className="text-[10px]">
                    {QUEUE_ORIGIN_LABEL[item.origin]}
                  </Badge>
                )}
              </DialogTitle>
              <DialogDescription className="text-xs">
                Edite os dados, prioridade, fila ou sala mantendo a senha e a ordem de chegada originais.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5 py-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Tipo de atendimento / Fila *</Label>
              <Select value={serviceId} onValueChange={setServiceId}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Selecione o atendimento" />
                </SelectTrigger>
                <SelectContent>
                  {services.map((s) => (
                    <SelectItem key={s.id} value={s.id} className="text-xs">
                      {s.name || s.nome} ({s.prefix || s.prefixo})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Prioridade *</Label>
              <Select value={priority} onValueChange={(v) => setPriority(v as QueuePriority)}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="normal" className="text-xs">
                    Normal
                  </SelectItem>
                  <SelectItem value="prioridade" className="text-xs">
                    Preferencial (Filhotes/Idosos)
                  </SelectItem>
                  <SelectItem value="emergencia" className="text-xs font-semibold text-rose-600">
                    Urgente
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Nome do tutor *</Label>
              <Input
                value={tutorName}
                onChange={(e) => setTutorName(e.target.value)}
                placeholder="Ex: Carlos Oliveira"
                required
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs">Nome do pet</Label>
              <Input
                value={petName}
                onChange={(e) => setPetName(e.target.value)}
                placeholder="Ex: Pipoca"
                className="h-9 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <Label className="text-xs">WhatsApp do tutor</Label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(41) 99999-0000"
                inputMode="tel"
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs">Sala / Consultório</Label>
              <Select value={roomId} onValueChange={setRoomId}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Sem sala definida" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none" className="text-xs text-muted-foreground">
                    Sem sala definida (Fila geral)
                  </SelectItem>
                  {rooms.map((r) => (
                    <SelectItem key={r.id} value={r.id} className="text-xs">
                      {r.name || r.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Veterinário responsável (opcional)</Label>
            <Input
              value={veterinarianName}
              onChange={(e) => setVeterinarianName(e.target.value)}
              placeholder="Ex: Dra. Mariana"
              className="h-9 text-xs"
            />
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Motivo resumido do atendimento</Label>
            <Input
              value={motivoResumido}
              onChange={(e) => setMotivoResumido(e.target.value)}
              placeholder="Ex: Vacina V10, Retorno dermatologia..."
              className="h-9 text-xs"
            />
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              size="sm"
              className="gap-1.5"
              disabled={submitting || !serviceId || !tutorName.trim()}
            >
              <Check className="h-3.5 w-3.5" />
              {submitting ? 'Salvando...' : 'Salvar alterações'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
