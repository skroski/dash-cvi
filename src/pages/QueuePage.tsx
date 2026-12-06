import { FormEvent, useMemo, useState, useEffect, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { cn } from '@/lib/utils';
import {
  Plus,
  Tv,
  Hourglass,
  Stethoscope,
  Megaphone,
  Settings2,
  DoorOpen,
  RotateCcw,
  CheckCircle2,
  ChevronDown,
  Clock,
  UserCheck,
  AlertTriangle,
  Building2,
  Tag,
  Volume2,
  Pencil,
  Trash2,
  Check,
  X,
  Smartphone,
  Share2,
  ExternalLink,
  Search,
  Filter,
  ArrowRightLeft,
  UserX,
  XCircle,
  Sparkles,
  BarChart3,
  Calendar,
  CalendarClock,
  CalendarDays,
  Dog,
  User,
  RefreshCw,
  Printer,
  MessageCircle,
  Sliders,
  Smartphone as SmartphoneIcon,
  Eye,
  EyeOff,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import QueueClientSearch, { type SelectedClientData } from '@/components/queue/QueueClientSearch';
import QueueConfigDialog from '@/components/queue/QueueConfigDialog';
import { useFilaConfig } from '@/hooks/useFilaConfig';
import { imprimirCupom, ROTULO_PRIORIDADE_CUPOM } from '@/lib/filaCupom';
import { useQueue } from '@/hooks/useFila';
import {
  QUEUE_ORIGIN_LABEL,
  QUEUE_PRIORITY_LABEL,
  QUEUE_STATUS_LABEL,
  type QueueItem,
  type QueueOrigin,
  type QueuePriority,
  type QueueRoom,
  type QueueService,
} from '@/types/fila';
import QueueEditDialog from '@/components/queue/QueueEditDialog';
import QueueMetricsTab from '@/components/queue/QueueMetricsTab';
import QueueTransferDialog from '@/components/queue/QueueTransferDialog';

const PRIORITY_ORDER: Record<QueuePriority, number> = {
  emergencia: 0,
  prioridade: 1,
  normal: 2,
};

function formatarHora(dataIso?: string | null): string {
  if (!dataIso) return '';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/Sao_Paulo',
    }).format(new Date(dataIso));
  } catch {
    return '';
  }
}

function calculaMinutosEspera(chegadaIso: string): number {
  const diffMs = Date.now() - new Date(chegadaIso).getTime();
  return Math.max(0, Math.floor(diffMs / 60000));
}

function tempoDecorrido(dataIso: string): string {
  const mins = calculaMinutosEspera(dataIso);
  if (mins < 1) return 'agora';
  if (mins === 1) return 'há 1 min';
  if (mins < 60) return `há ${mins} min`;
  const horas = Math.floor(mins / 60);
  return `há ${horas}h ${mins % 60}m`;
}

interface GoogleEventoHoje {
  id: string;
  summary: string;
  start_time: string;
  end_time: string;
  pet_name: string | null;
  owner_name: string | null;
  phone: string | null;
  service: string | null;
  calendar_name: string | null;
  status: string | null;
}

function formatarHoraEvento(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '--:--';
  }
}

function formatarTelefoneEvento(raw?: string | null): string {
  if (!raw) return '';
  const d = raw.replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return raw;
}

/** Ignora eventos de Bloqueio e Almoço vindos do Google Agenda para não irem à fila. */
function isEventoBloqueioOuAlmoco(
  evento: Pick<GoogleEventoHoje, 'summary' | 'service' | 'owner_name' | 'pet_name'>
): boolean {
  for (const texto of [evento.summary, evento.service, evento.owner_name, evento.pet_name]) {
    if (!texto) continue;
    const norm = texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (/almoco|bloquei[oa]s?/.test(norm)) return true;
  }
  return false;
}

function chaveOcultosGoogleHoje(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `fila_google_ocultos_${y}-${m}-${day}`;
}

function lerOcultosGoogleHoje(): string[] {
  try {
    const raw = localStorage.getItem(chaveOcultosGoogleHoje());
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function salvarOcultosGoogleHoje(ids: string[]): void {
  try {
    localStorage.setItem(chaveOcultosGoogleHoje(), JSON.stringify(ids));
  } catch {
    /* sem localStorage */
  }
}

interface GoogleCheckinPrefill {
  serviceId?: string;
  tutorName: string;
  petName: string;
  phone: string;
  motivoResumido?: string;
  origin: QueueOrigin;
}

/**
 * Procura na fila o paciente do agendamento (telefone, ou pet + tutor), para mostrar "Na fila".
 * Considera apenas senhas ativas ou finalizadas hoje (nunca canceladas, ausentes ou de dias anteriores).
 */
function encontrarItemNaFila(evento: GoogleEventoHoje, itens: QueueItem[]): QueueItem | undefined {
  const fone = evento.phone ? evento.phone.replace(/\D/g, '') : '';
  const pet = (evento.pet_name || '').trim().toLowerCase();
  const tutor = (evento.owner_name || evento.summary || '').trim().toLowerCase();
  const hojeStr = new Date().toDateString();

  const elegiveis = itens
    .filter(
      (item) =>
        ['aguardando', 'chamado', 'em_atendimento'].includes(item.status) ||
        (item.status === 'finalizado' && new Date(item.arrivedAt).toDateString() === hojeStr)
    )
    .sort((a, b) => {
      const aAtivo = ['aguardando', 'chamado', 'em_atendimento'].includes(a.status) ? 0 : 1;
      const bAtivo = ['aguardando', 'chamado', 'em_atendimento'].includes(b.status) ? 0 : 1;
      return aAtivo - bAtivo;
    });

  return elegiveis.find((item) => {
    if (fone.length >= 8 && item.phone) {
      const f = item.phone.replace(/\D/g, '');
      if (f.endsWith(fone.slice(-8)) || fone.endsWith(f.slice(-8))) return true;
    }
    const ip = (item.petName || '').trim().toLowerCase();
    const it = (item.tutorName || '').trim().toLowerCase();
    return !!(pet && ip && (pet.includes(ip) || ip.includes(pet)) && tutor && it && (tutor.includes(it) || it.includes(tutor)));
  });
}

function lerImprimirBalcaoSeguro(): boolean {
  try {
    return localStorage.getItem('fila_imprimir_balcao') === 'true';
  } catch {
    return false;
  }
}

function traduzirErro(err: unknown): string {
  if (!err) return 'Ocorreu um erro inesperado.';
  const msg = typeof err === 'string' ? err : (err as { message?: string }).message || '';
  if (msg.includes('permission denied') || msg.includes('42501')) {
    return 'Permissão negada. É necessário perfil de gestor ou aplicar as permissões no banco de dados.';
  }
  if (msg.includes('unique constraint') || msg.includes('duplicate key')) {
    return 'Já existe um registro cadastrado com este nome.';
  }
  if (msg.includes('row-level security') || msg.includes('violates row-level security')) {
    return 'Ação bloqueada pelas regras de acesso.';
  }
  if (msg.includes('Failed to fetch') || msg.includes('NetworkError')) {
    return 'Erro de conexão com o servidor. Verifique sua internet.';
  }
  if (msg.includes('Serviço indisponível')) {
    return 'Tipo de atendimento indisponível ou inativo.';
  }
  if (msg.includes('Nome do tutor é obrigatório')) {
    return 'O nome do tutor é obrigatório.';
  }
  if (msg.includes('Prioridade inválida')) {
    return 'Prioridade selecionada é inválida.';
  }
  return msg || 'Não foi possível completar a operação.';
}

export default function QueuePage() {
  const {
    services,
    rooms,
    items,
    createItem,
    act,
    createService,
    updateService,
    toggleService,
    deleteService,
    createRoom,
    updateRoom,
    toggleRoom,
    deleteRoom,
    changeRoom,
    transferItem,
    updateItem,
    deleteItem,
  } = useQueue();

  const { config: filaConfig, logoUrl } = useFilaConfig();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [ajustesOpen, setAjustesOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'ativos' | 'agendados' | 'historico' | 'indicadores'>('ativos');
  const queryClient = useQueryClient();
  const [sincronizandoGoogle, setSincronizandoGoogle] = useState(false);
  const [buscaGoogle, setBuscaGoogle] = useState('');
  const [ocultosGoogleIds, setOcultosGoogleIds] = useState<string[]>(lerOcultosGoogleHoje);
  const [mostrarOcultosGoogle, setMostrarOcultosGoogle] = useState(false);
  const [googleCheckinPrefill, setGoogleCheckinPrefill] = useState<GoogleCheckinPrefill | null>(null);

  // Agendamentos de hoje espelhados do Google Agenda (leitura leve; atualiza por realtime; sem Bloqueio/Almoço).
  const {
    data: googleEventosHoje = [],
    isFetching: isFetchingGoogle,
    refetch: recarregarGoogle,
  } = useQuery({
    queryKey: ['queue-google-events-today'],
    queryFn: async () => {
      const inicio = new Date();
      inicio.setHours(0, 0, 0, 0);
      const fim = new Date();
      fim.setHours(23, 59, 59, 999);
      const { data, error } = await (supabase as never as { from: (t: string) => any }) // eslint-disable-line @typescript-eslint/no-explicit-any
        .from('google_eventos_sincronizados')
        .select('id, summary, start_time, end_time, pet_name, owner_name, phone, service, calendar_name, status')
        .gte('start_time', inicio.toISOString())
        .lte('start_time', fim.toISOString())
        .neq('status', 'cancelled')
        .not('summary', 'ilike', '%bloqueio%')
        .not('summary', 'ilike', '%almoço%')
        .not('summary', 'ilike', '%almoco%')
        .order('start_time', { ascending: true });
      if (error) return [];
      return ((data || []) as GoogleEventoHoje[]).filter((e) => !isEventoBloqueioOuAlmoco(e));
    },
    refetchInterval: 60000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    const channel = supabase
      .channel('queue-google-events')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'google_eventos_sincronizados' }, () => {
        queryClient.invalidateQueries({ queryKey: ['queue-google-events-today'] });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

  const handleSyncGoogle = async () => {
    setSincronizandoGoogle(true);
    try {
      let { data, error } = await supabase.functions.invoke('sync-google-calendar', {
        body: { action: 'sync', source: 'painel' },
      });
      if (error && /404|not found|FunctionsHttpError/i.test(error.message || '')) {
        const fb = await supabase.functions.invoke('google-calendar-sync', {
          body: { action: 'sync', source: 'painel' },
        });
        data = fb.data;
        error = fb.error;
      }
      if (error || (data && data.success === false)) {
        throw new Error(data?.error || error?.message || 'Google Agenda não configurada neste painel.');
      }
      toast.success('Google Agenda sincronizada.');
      await recarregarGoogle();
    } catch (err) {
      toast.error(traduzirErro(err));
    } finally {
      setSincronizandoGoogle(false);
    }
  };

  // Filtros da Visão da Recepção
  const [filterSearch, setFilterSearch] = useState('');
  const [filterService, setFilterService] = useState('all');
  const [filterRoom, setFilterRoom] = useState('all');
  const [filterPriority, setFilterPriority] = useState('all');
  const [waitTimeThreshold, setWaitTimeThreshold] = useState<number>(30);

  // Diálogo de transferência
  const [transferDialogOpen, setTransferDialogOpen] = useState(false);
  const [itemToTransfer, setItemToTransfer] = useState<QueueItem | null>(null);

  // Diálogo de edição manual e confirmação de remoção da fila
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [itemToEdit, setItemToEdit] = useState<QueueItem | null>(null);
  const [itemToDelete, setItemToDelete] = useState<QueueItem | null>(null);
  const [deletingItem, setDeletingItem] = useState(false);

  // Sala padrão selecionada pelo usuário para chamadas rápidas
  const [currentRoomId, setCurrentRoomId] = useState<string>(() => {
    return localStorage.getItem('fila_queue_room_id') || '';
  });

  const allRooms = useMemo(() => rooms.data || [], [rooms.data]);
  const activeRooms = useMemo(() => allRooms.filter((r) => r.active), [allRooms]);

  const allServices = useMemo(() => services.data || [], [services.data]);
  const activeServices = useMemo(() => allServices.filter((s) => s.active), [allServices]);

  // Sincroniza sala padrão se a atual for desativada ou inexistente
  useEffect(() => {
    if (activeRooms.length > 0) {
      const exists = activeRooms.some((r) => r.id === currentRoomId);
      if (!exists) {
        const first = activeRooms[0].id;
        setCurrentRoomId(first);
        localStorage.setItem('fila_queue_room_id', first);
      }
    }
  }, [activeRooms, currentRoomId]);

  const handleRoomChange = (roomId: string) => {
    setCurrentRoomId(roomId);
    localStorage.setItem('fila_queue_room_id', roomId);
    const roomName = activeRooms.find((r) => r.id === roomId)?.name;
    if (roomName) {
      toast.info(`Sala padrão definida: ${roomName}`);
    }
  };

  const allItems = items.data || [];

  // Fila ativa (Aguardando, Chamado, Em atendimento)
  const activeItems = useMemo(
    () => allItems.filter((i) => ['aguardando', 'chamado', 'em_atendimento'].includes(i.status)),
    [allItems]
  );

  // Histórico (Finalizados, Ausentes, Cancelados)
  const historyItems = useMemo(
    () =>
      allItems
        .filter((i) => ['finalizado', 'ausente', 'cancelado'].includes(i.status))
        .sort(
          (a, b) =>
            new Date(b.finishedAt || b.arrivedAt).getTime() -
            new Date(a.finishedAt || a.arrivedAt).getTime()
        ),
    [allItems]
  );

  // Próximos da fila ordenados por prioridade (Urgente > Preferencial > Normal) e chegada
  const waitingItems = useMemo(
    () =>
      activeItems
        .filter((i) => i.status === 'aguardando')
        .sort(
          (a, b) =>
            PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
            new Date(a.arrivedAt).getTime() - new Date(b.arrivedAt).getTime()
        ),
    [activeItems]
  );

  // Fila ativa com filtros da recepção aplicados
  const filteredActiveItems = useMemo(() => {
    return activeItems.filter((item) => {
      if (filterService !== 'all' && item.serviceId !== filterService) return false;
      if (filterRoom !== 'all' && item.roomId !== filterRoom) return false;
      if (filterPriority !== 'all' && item.priority !== filterPriority) return false;
      if (filterSearch.trim()) {
        const q = filterSearch.toLowerCase().trim();
        const matchesTicket = item.ticket.toLowerCase().includes(q);
        const matchesTutor = item.tutorName.toLowerCase().includes(q);
        const matchesPet = (item.petName || '').toLowerCase().includes(q);
        const matchesMotivo = (item.motivoResumido || '').toLowerCase().includes(q);
        if (!matchesTicket && !matchesTutor && !matchesPet && !matchesMotivo) return false;
      }
      return true;
    });
  }, [activeItems, filterService, filterRoom, filterPriority, filterSearch]);

  const hasActiveFilters =
    filterSearch.trim() !== '' ||
    filterService !== 'all' ||
    filterRoom !== 'all' ||
    filterPriority !== 'all';

  const handleClearFilters = () => {
    setFilterSearch('');
    setFilterService('all');
    setFilterRoom('all');
    setFilterPriority('all');
  };

  const runAction = async (id: string, action: string, targetRoomId?: string | null) => {
    try {
      const roomToUse = targetRoomId || currentRoomId || activeRooms[0]?.id || null;
      await act.mutateAsync({ id, action, roomId: roomToUse });

      if (action === 'chamar') {
        const rName = allRooms.find((r) => r.id === roomToUse)?.name || 'consultório';
        toast.success(`Chamado para ${rName}! (Sinal enviado para a TV)`);
      } else if (action === 'iniciar') {
        toast.success('Atendimento iniciado');
      } else if (action === 'finalizar') {
        toast.success('Atendimento finalizado com sucesso');
      } else if (action === 'ausente') {
        toast.info('Paciente marcado como não compareceu');
      } else if (action === 'retornar') {
        toast.success('Paciente retornou para a fila de espera');
      } else if (action === 'cancelar') {
        toast.info('Atendimento cancelado');
      }
    } catch (err: unknown) {
      toast.error(traduzirErro(err));
    }
  };

  // Chamar o próximo da fila (mais urgente / mais antigo aguardando)
  const handleCallNext = async () => {
    if (waitingItems.length === 0) {
      toast.info('Nenhum paciente aguardando na fila.');
      return;
    }
    const nextItem = waitingItems[0];
    const targetRoom = currentRoomId || activeRooms[0]?.id || null;
    await runAction(nextItem.id, 'chamar', targetRoom);
  };

  const handleOpenTransfer = (item: QueueItem) => {
    setItemToTransfer(item);
    setTransferDialogOpen(true);
  };

  const handleConfirmTransfer = async (data: {
    itemId: string;
    newRoomId?: string | null;
    newServiceId?: string | null;
    reason?: string | null;
  }) => {
    try {
      await transferItem.mutateAsync(data);
      toast.success('Atendimento transferido com sucesso!', {
        description: 'Horário original de chegada preservado no histórico.',
      });
    } catch (err) {
      toast.error(traduzirErro(err));
    }
  };

  const handleTransferRoom = async (itemId: string, newRoomId: string) => {
    try {
      await changeRoom.mutateAsync({ itemId, roomId: newRoomId });
      const roomName = allRooms.find((r) => r.id === newRoomId)?.name || 'nova sala';
      toast.success(`Paciente transferido para ${roomName}`);
    } catch (err: unknown) {
      toast.error(traduzirErro(err));
    }
  };

  const handleOpenEdit = (item: QueueItem) => {
    setItemToEdit(item);
    setEditDialogOpen(true);
  };

  const handleSaveEditItem = async (data: {
    id: string;
    serviceId: string;
    tutorName: string;
    petName?: string | null;
    veterinarianName?: string | null;
    priority: QueuePriority;
    motivoResumido?: string | null;
    roomId?: string | null;
    phone?: string | null;
  }) => {
    try {
      const updated = await updateItem.mutateAsync(data);
      toast.success(`Atendimento ${updated.ticket} alterado!`);
    } catch (err: unknown) {
      toast.error(traduzirErro(err));
      throw err;
    }
  };

  const handleConfirmDeleteItem = async () => {
    if (!itemToDelete) return;
    try {
      setDeletingItem(true);
      await deleteItem.mutateAsync(itemToDelete.id);
      toast.success(`Senha ${itemToDelete.ticket} removida da fila.`);
      setItemToDelete(null);
    } catch (err: unknown) {
      toast.error(traduzirErro(err));
    } finally {
      setDeletingItem(false);
    }
  };

  const currentRoomName = activeRooms.find((r) => r.id === currentRoomId)?.name;

  // Cupom térmico: usa as opções de Ajustes da fila (largura, rodapé, logotipo).
  const imprimirSenha = (item: QueueItem) => {
    imprimirCupom({
      clinica: filaConfig.nomeExibicao || 'Clínica Veterinária',
      logoUrl: filaConfig.cupomLogo ? logoUrl : null,
      rodape: filaConfig.cupomRodape,
      larguraMm: Number(filaConfig.cupomLarguraMm),
      senha: item.ticket,
      servico: allServices.find((s) => s.id === item.serviceId)?.name || 'Atendimento',
      tutor: item.tutorName,
      pet: item.petName,
      prioridade: ROTULO_PRIORIDADE_CUPOM[item.priority],
      chegadaEm: item.arrivedAt,
    });
  };

  const resolverServicoDoEvento = (evento: GoogleEventoHoje): QueueService | undefined => {
    const texto = `${evento.service || ''} ${evento.summary} ${evento.calendar_name || ''}`.toLowerCase();
    return (
      activeServices.find((s) => texto.includes((s.name || '').toLowerCase())) ||
      activeServices.find((s) => (s.name || '').toLowerCase().includes('consulta')) ||
      activeServices[0]
    );
  };

  const handleQuickCheckinDoGoogle = async (evento: GoogleEventoHoje) => {
    const servico = resolverServicoDoEvento(evento);
    if (!servico) {
      toast.error('Nenhum tipo de atendimento ativo encontrado.');
      return;
    }
    const tutorNome = (evento.owner_name || evento.summary || '').trim();
    const petNome = (evento.pet_name || '').trim();
    const telefone = evento.phone ? evento.phone.replace(/\D/g, '') : null;
    try {
      const item = await createItem.mutateAsync({
        serviceId: servico.id,
        tutorName: tutorNome,
        petName: petNome,
        phone: telefone,
        motivoResumido: evento.service || null,
        priority: 'normal',
        origin: 'agenda',
      });
      if (lerImprimirBalcaoSeguro()) imprimirSenha(item);
      toast.success(
        item.phone && filaConfig.whatsappAtivo
          ? `Senha ${item.ticket} gerada para ${petNome || tutorNome}. O tutor será avisado no WhatsApp.`
          : `Senha ${item.ticket} gerada via Google Agenda!`
      );
    } catch (err) {
      toast.error(traduzirErro(err));
    }
  };

  const handleOpenManualCheckinDoGoogle = (evento: GoogleEventoHoje) => {
    const servico = resolverServicoDoEvento(evento);
    setGoogleCheckinPrefill({
      serviceId: servico?.id,
      tutorName: (evento.owner_name || evento.summary || '').trim(),
      petName: (evento.pet_name || '').trim(),
      phone: evento.phone ? evento.phone.replace(/\D/g, '') : '',
      motivoResumido: evento.service || '',
      origin: 'agenda',
    });
  };

  const handleOcultarEventoGoogle = (eventoId: string) => {
    const atualizados = Array.from(new Set([...ocultosGoogleIds, eventoId]));
    setOcultosGoogleIds(atualizados);
    salvarOcultosGoogleHoje(atualizados);
    toast.info('Agendamento removido da lista de check-in de hoje.');
  };

  const handleRestaurarEventoGoogle = (eventoId: string) => {
    const atualizados = ocultosGoogleIds.filter((id) => id !== eventoId);
    setOcultosGoogleIds(atualizados);
    salvarOcultosGoogleHoje(atualizados);
  };

  const ocultosGoogleSet = useMemo(() => new Set(ocultosGoogleIds), [ocultosGoogleIds]);

  const googleEventosVisiveis = useMemo(
    () => googleEventosHoje.filter((e) => !ocultosGoogleSet.has(e.id)),
    [googleEventosHoje, ocultosGoogleSet]
  );

  const qtdOcultosGoogleHoje = useMemo(
    () => googleEventosHoje.filter((e) => ocultosGoogleSet.has(e.id)).length,
    [googleEventosHoje, ocultosGoogleSet]
  );

  const googleEventosFiltrados = useMemo(() => {
    const base = mostrarOcultosGoogle ? googleEventosHoje : googleEventosVisiveis;
    const termo = buscaGoogle.trim().toLowerCase();
    if (!termo) return base;
    return base.filter((e) =>
      [e.pet_name, e.owner_name || e.summary, (e.phone || '').replace(/\D/g, ''), e.service || e.calendar_name]
        .some((v) => (v || '').toLowerCase().includes(termo))
    );
  }, [googleEventosHoje, googleEventosVisiveis, mostrarOcultosGoogle, buscaGoogle]);

  const hoje = new Date().toDateString();
  const finalizadosHoje = historyItems.filter(
    (i) => i.status === 'finalizado' && i.finishedAt && new Date(i.finishedAt).toDateString() === hoje
  ).length;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-screen-2xl p-4 md:p-6">
      <div data-tour="queue-header" className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Fila presencial</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Organize a recepção, chamada nos consultórios e o fluxo de atendimento em tempo real.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2" data-tour="queue-links">
            {/* Botão de Chamar Próximo */}
            <Button
              size="sm"
              className="h-9 gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-medium shadow-sm"
              onClick={handleCallNext}
              disabled={waitingItems.length === 0}
              title={
                waitingItems.length > 0
                  ? `Chamar próximo (${waitingItems[0].ticket}) para ${currentRoomName || 'minha sala'}`
                  : 'Nenhum paciente aguardando'
              }
            >
              <Megaphone className="h-4 w-4" />
              <span>Chamar Próximo</span>
              {waitingItems.length > 0 && (
                <Badge variant="secondary" className="ml-1 h-5 px-1.5 text-[10px] bg-white/20 text-white font-mono">
                  {waitingItems[0].ticket}
                </Badge>
              )}
            </Button>

            {/* Seletor rápido de Minha Sala */}
            {activeRooms.length === 0 ? (
              <Button
                variant="outline"
                size="sm"
                className="h-9 gap-1.5 text-xs text-amber-600 border-amber-300 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/20"
                onClick={() => setSettingsOpen(true)}
              >
                <DoorOpen className="h-4 w-4" />
                <span>Nenhuma sala (Cadastrar)</span>
              </Button>
            ) : (
              <div className="flex items-center">
                <Select
                  value={currentRoomId || activeRooms[0]?.id || ''}
                  onValueChange={handleRoomChange}
                >
                  <SelectTrigger className="h-9 w-auto min-w-[210px] max-w-[280px] bg-background text-xs font-medium shadow-sm gap-2">
                    <div className="flex items-center gap-1.5 truncate">
                      <DoorOpen className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="text-muted-foreground shrink-0 font-normal">Minha Sala:</span>
                      <SelectValue placeholder="Selecione a sala" />
                    </div>
                  </SelectTrigger>
                  <SelectContent align="start" className="min-w-[210px]">
                    {activeRooms.map((r) => (
                      <SelectItem key={r.id} value={r.id} className="text-xs font-medium cursor-pointer">
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <Button asChild variant="outline" size="sm" className="h-9">
              <Link to="/tv" target="_blank" rel="noopener noreferrer">
                <Tv className="mr-1.5 h-4 w-4 text-primary" />
                Painel TV
              </Link>
            </Button>

            <Button asChild variant="outline" size="sm">
              <Link to="/totem" target="_blank" rel="noopener noreferrer" title="Abrir o totem de autoatendimento">
                <SmartphoneIcon className="mr-1.5 h-4 w-4" />
                Totem
              </Link>
            </Button>

            <Button variant="outline" size="sm" onClick={() => setAjustesOpen(true)} title="Aparência, TV, cupom, WhatsApp e totem">
              <Sliders className="mr-1.5 h-4 w-4" />
              Ajustes
            </Button>

            {currentRoomId && (
              <div className="flex items-center gap-1">
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="h-9 gap-1.5 text-xs text-emerald-700 dark:text-emerald-300 border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20"
                >
                  <Link
                    to={`/chamar?sala=${currentRoomId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Abrir chamador do consultório no celular ou desktop"
                  >
                    <Smartphone className="h-4 w-4" />
                    <span className="hidden sm:inline">Chamador da Sala</span>
                  </Link>
                </Button>

                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    const url = `${window.location.origin}/chamar?sala=${currentRoomId}`;
                    navigator.clipboard.writeText(url);
                    toast.success(`Link da sala "${currentRoomName}" copiado!`, {
                      description: 'Envie para o WhatsApp do veterinário chamar os pacientes.',
                    });
                  }}
                  title="Copiar link desta sala para WhatsApp do veterinário"
                >
                  <Share2 className="h-4 w-4" />
                </Button>
              </div>
            )}

            <QueueSettingsDialog
              open={settingsOpen}
              onOpenChange={setSettingsOpen}
              services={allServices}
              rooms={allRooms}
              onCreateService={async (v) => {
                await createService.mutateAsync(v);
              }}
              onUpdateService={async (v) => {
                await updateService.mutateAsync(v);
              }}
              onToggleService={async (id, active) => {
                await toggleService.mutateAsync({ id, active });
              }}
              onDeleteService={async (id) => {
                await deleteService.mutateAsync(id);
              }}
              onCreateRoom={async (v) => {
                await createRoom.mutateAsync(v);
              }}
              onUpdateRoom={async (v) => {
                await updateRoom.mutateAsync(v);
              }}
              onToggleRoom={async (id, active) => {
                await toggleRoom.mutateAsync({ id, active });
              }}
              onDeleteRoom={async (id) => {
                await deleteRoom.mutateAsync(id);
              }}
            />

            <NewQueueItem
              services={activeServices}
              rooms={activeRooms}
              whatsappAtivo={filaConfig.whatsappAtivo}
              onOpenSettings={() => setSettingsOpen(true)}
              prefill={googleCheckinPrefill}
              onClearPrefill={() => setGoogleCheckinPrefill(null)}
              onCreate={async ({ imprimir, ...dados }) => {
                try {
                  const item = await createItem.mutateAsync(dados);
                  toast.success(
                    item.phone && filaConfig.whatsappAtivo
                      ? `Senha ${item.ticket} gerada. O tutor será avisado pelo WhatsApp.`
                      : `Senha ${item.ticket} gerada com sucesso!`
                  );
                  if (imprimir) imprimirSenha(item);
                } catch (err: unknown) {
                  toast.error(traduzirErro(err));
                }
              }}
            />

            <QueueConfigDialog open={ajustesOpen} onOpenChange={setAjustesOpen} />
        </div>
      </div>

      {/* Diálogo de Transferência de Fila/Sala */}
      <QueueTransferDialog
        open={transferDialogOpen}
        onOpenChange={setTransferDialogOpen}
        item={itemToTransfer}
        services={allServices}
        rooms={allRooms}
        onConfirmTransfer={handleConfirmTransfer}
      />

      {/* Diálogo de Edição Manual de Item da Fila */}
      <QueueEditDialog
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
        item={itemToEdit}
        services={allServices}
        rooms={allRooms}
        onSave={handleSaveEditItem}
      />

      {/* Diálogo de Confirmação de Remoção da Fila */}
      <Dialog open={!!itemToDelete} onOpenChange={(o) => !o && !deletingItem && setItemToDelete(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Trash2 className="h-4 w-4 text-destructive" />
              Remover senha {itemToDelete?.ticket} da fila?
            </DialogTitle>
            <DialogDescription className="text-xs">
              Esta ação remove permanentemente o atendimento de{' '}
              <strong className="text-foreground">{itemToDelete?.petName || itemToDelete?.tutorName}</strong> da fila.
              {itemToDelete?.origin === 'agenda'
                ? ' Como veio do Google Agenda, o agendamento voltará a ficar disponível na aba Agendados para novo check-in.'
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setItemToDelete(null)}
              disabled={deletingItem}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleConfirmDeleteItem}
              disabled={deletingItem}
            >
              {deletingItem ? 'Removendo...' : 'Remover da fila'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cards de Métricas e Visão Geral */}
      <div className="mb-6 grid gap-3 sm:grid-cols-4">
        <FilaStatCard title="Aguardando" value={waitingItems.length} icon={<Hourglass className="h-5 w-5" />} tone="warning" />
        <FilaStatCard title="Chamados" value={activeItems.filter((i) => i.status === 'chamado').length} icon={<Megaphone className="h-5 w-5" />} />
        <FilaStatCard title="Em atendimento" value={activeItems.filter((i) => i.status === 'em_atendimento').length} icon={<Stethoscope className="h-5 w-5" />} tone="success" />
        <FilaStatCard title="Finalizados hoje" value={finalizadosHoje} icon={<CheckCircle2 className="h-5 w-5" />} />
      </div>

      {activeTab === 'indicadores' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b pb-2">
            <Tabs
              value={activeTab}
              onValueChange={(v) => setActiveTab(v as 'ativos' | 'agendados' | 'historico' | 'indicadores')}
            >
              <TabsList className="grid w-full sm:w-[560px] grid-cols-4">
                <TabsTrigger value="ativos" className="text-xs">
                  Fila Ativa ({activeItems.length})
                </TabsTrigger>
                <TabsTrigger value="agendados" className="text-xs flex items-center gap-1.5">
                    <CalendarClock className="h-3.5 w-3.5" />
                    Agendados ({googleEventosVisiveis.length})
                  </TabsTrigger>
                  <TabsTrigger value="historico" className="text-xs">
                  Histórico ({historyItems.length})
                </TabsTrigger>
                <TabsTrigger value="indicadores" className="text-xs">
                  Indicadores
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          <QueueMetricsTab items={allItems} services={allServices} rooms={allRooms} />
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1.3fr_.7fr]">
          {/* Painel Principal com Abas */}
          <Card className="shadow-sm" data-tour="queue-board">
            <div className="border-b px-4 pt-3">
              <Tabs
                value={activeTab}
                onValueChange={(v) => setActiveTab(v as 'ativos' | 'agendados' | 'historico' | 'indicadores')}
              >
                <div className="flex items-center justify-between">
                  <TabsList className="grid w-full sm:w-[560px] grid-cols-4">
                    <TabsTrigger value="ativos" className="text-xs">
                      Fila Ativa ({activeItems.length})
                    </TabsTrigger>
                    <TabsTrigger value="agendados" className="text-xs flex items-center gap-1.5">
                    <CalendarClock className="h-3.5 w-3.5" />
                    Agendados ({googleEventosVisiveis.length})
                  </TabsTrigger>
                  <TabsTrigger value="historico" className="text-xs">
                      Histórico ({historyItems.length})
                    </TabsTrigger>
                    <TabsTrigger value="indicadores" className="text-xs">
                      Indicadores
                    </TabsTrigger>
                  </TabsList>

                  {activeTab === 'ativos' && activeRooms.length === 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-xs text-amber-600 hover:text-amber-700 dark:text-amber-400"
                      onClick={() => setSettingsOpen(true)}
                    >
                      <AlertTriangle className="mr-1 h-3.5 w-3.5" />
                      Nenhuma sala cadastrada
                    </Button>
                  )}
                </div>
              </Tabs>
            </div>

            <CardContent className="p-0">
              {activeTab === 'ativos' ? (
                <div>
                  {/* Barra de Filtros da Recepção */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 p-3">
                    <div className="flex flex-1 flex-wrap items-center gap-2">
                      <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
                        <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                        <Input
                          placeholder="Buscar senha, tutor ou pet..."
                          value={filterSearch}
                          onChange={(e) => setFilterSearch(e.target.value)}
                          className="h-8 pl-8 text-xs"
                        />
                      </div>

                      {/* Filtro por Fila / Serviço */}
                      <Select value={filterService} onValueChange={setFilterService}>
                        <SelectTrigger className="h-8 w-32 text-xs">
                          <SelectValue placeholder="Fila" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todas as Filas</SelectItem>
                          {allServices.map((s) => (
                            <SelectItem key={s.id} value={s.id}>
                              {s.name || s.nome}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      {/* Filtro por Sala */}
                      <Select value={filterRoom} onValueChange={setFilterRoom}>
                        <SelectTrigger className="h-8 w-32 text-xs">
                          <SelectValue placeholder="Sala" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todas as Salas</SelectItem>
                          {allRooms.map((r) => (
                            <SelectItem key={r.id} value={r.id}>
                              {r.name || r.nome}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      {/* Filtro por Prioridade */}
                      <Select value={filterPriority} onValueChange={setFilterPriority}>
                        <SelectTrigger className="h-8 w-32 text-xs">
                          <SelectValue placeholder="Prioridade" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todas as Prioridades</SelectItem>
                          <SelectItem value="emergencia">Urgente</SelectItem>
                          <SelectItem value="prioridade">Preferencial</SelectItem>
                          <SelectItem value="normal">Normal</SelectItem>
                        </SelectContent>
                      </Select>

                      {hasActiveFilters && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 text-xs text-muted-foreground hover:text-foreground"
                          onClick={handleClearFilters}
                        >
                          <X className="mr-1 h-3.5 w-3.5" />
                          Limpar
                        </Button>
                      )}
                    </div>

                    {/* Alerta de Espera Configurável */}
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Clock className="h-3.5 w-3.5" />
                      <span>Alerta de espera:</span>
                      <Select
                        value={String(waitTimeThreshold)}
                        onValueChange={(v) => setWaitTimeThreshold(Number(v))}
                      >
                        <SelectTrigger className="h-7 w-20 text-[11px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="15">15 min</SelectItem>
                          <SelectItem value="30">30 min</SelectItem>
                          <SelectItem value="45">45 min</SelectItem>
                          <SelectItem value="60">60 min</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Lista de Itens Ativos */}
                  <div className="divide-y">
                    {filteredActiveItems.length === 0 ? (
                      <div className="p-12 text-center">
                        <Hourglass className="mx-auto h-8 w-8 text-muted-foreground/50" />
                        <p className="mt-2 text-sm font-medium">
                          {hasActiveFilters
                            ? 'Nenhum paciente corresponde aos filtros aplicados.'
                            : 'Fila vazia no momento'}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {hasActiveFilters
                            ? 'Tente remover ou alterar os filtros acima.'
                            : 'Clique em "Adicionar à fila" para gerar a senha de um paciente.'}
                        </p>
                      </div>
                    ) : (
                      filteredActiveItems.map((item) => (
                        <QueueItemRow
                          key={item.id}
                          item={item}
                          services={allServices}
                          allRooms={allRooms}
                          activeRooms={activeRooms}
                          currentRoomId={currentRoomId}
                          currentRoomName={currentRoomName}
                          waitTimeThreshold={waitTimeThreshold}
                          onAction={runAction}
                          onTransferRoom={handleTransferRoom}
                          onOpenTransferDialog={handleOpenTransfer}
                          onEdit={handleOpenEdit}
                          onDelete={setItemToDelete}
                          onPrint={imprimirSenha}
                        />
                      ))
                    )}
                  </div>
                </div>
              ) : activeTab === 'agendados' ? (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 p-3">
                    <div className="relative min-w-[200px] flex-1">
                      <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                      <Input
                        placeholder="Filtrar agendados por pet, tutor ou telefone..."
                        value={buscaGoogle}
                        onChange={(e) => setBuscaGoogle(e.target.value)}
                        className="h-8 pl-8 text-xs"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      {qtdOcultosGoogleHoje > 0 && (
                        <Button
                          size="sm"
                          variant={mostrarOcultosGoogle ? 'secondary' : 'ghost'}
                          onClick={() => setMostrarOcultosGoogle((v) => !v)}
                          className="h-8 gap-1.5 text-xs"
                          title="Alternar visualização dos agendamentos removidos desta lista hoje"
                        >
                          {mostrarOcultosGoogle ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                          Ocultos ({qtdOcultosGoogleHoje})
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={handleSyncGoogle} disabled={sincronizandoGoogle} className="h-8 gap-1.5 text-xs" title="Sincronizar com Google Agenda">
                        <RefreshCw className={cn('h-3 w-3', (sincronizandoGoogle || isFetchingGoogle) && 'animate-spin')} />
                        {sincronizandoGoogle ? 'Sincronizando...' : 'Atualizar'}
                      </Button>
                    </div>
                  </div>
                  {googleEventosFiltrados.length === 0 ? (
                    <div className="p-12 text-center">
                      <CalendarClock className="mx-auto h-8 w-8 text-muted-foreground/50" />
                      <p className="mt-2 text-sm font-medium">
                        {buscaGoogle ? 'Nenhum agendamento encontrado para esta busca.' : 'Nenhum agendamento do Google para hoje.'}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Os agendamentos das agendas sincronizadas (exceto Bloqueio e Almoço) aparecem aqui para check-in ou edição manual.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y">
                      {googleEventosFiltrados.map((evento) => {
                        const itemNaFila = encontrarItemNaFila(evento, allItems);
                        const fone = evento.phone ? evento.phone.replace(/\D/g, '') : '';
                        const isOculto = ocultosGoogleSet.has(evento.id);
                        return (
                          <div key={evento.id} className={cn('flex flex-wrap items-center justify-between gap-3 p-4 transition hover:bg-muted/20', isOculto && 'opacity-60 bg-muted/20')}>
                            <div className="flex min-w-[220px] flex-1 items-center gap-3.5">
                              <div className="flex flex-col items-center justify-center rounded-lg bg-blue-500/10 px-2.5 py-1.5 font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                                <Clock className="mb-0.5 h-3 w-3 opacity-70" />
                                {formatarHoraEvento(evento.start_time)}
                              </div>
                              <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                  <span className="flex items-center gap-1.5 text-sm font-semibold">
                                    <Dog className="h-4 w-4 text-primary" />
                                    {evento.pet_name || 'Pet sem nome'}
                                  </span>
                                  <span className="text-xs text-muted-foreground">·</span>
                                  <span className="flex items-center gap-1 text-xs text-foreground/80">
                                    <User className="h-3 w-3 text-muted-foreground" />
                                    {evento.owner_name || evento.summary}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                  <Badge variant="outline" className="px-1.5 py-0 text-[11px]">
                                    <CalendarDays className="mr-1 h-3 w-3 text-primary/70" />
                                    {evento.service || evento.calendar_name || 'Agendamento'}
                                  </Badge>
                                  {fone && (
                                    <a
                                      href={`https://wa.me/55${fone.replace(/^55/, '')}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="flex items-center gap-1 text-[11px] text-emerald-600 hover:underline dark:text-emerald-400"
                                      title="Abrir WhatsApp"
                                    >
                                      <MessageCircle className="h-3 w-3" />
                                      {formatarTelefoneEvento(evento.phone)}
                                    </a>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {itemNaFila ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge className="gap-1 border-emerald-500/30 bg-emerald-500/15 text-xs text-emerald-700 dark:text-emerald-400">
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Na fila: {itemNaFila.ticket} ({QUEUE_STATUS_LABEL[itemNaFila.status]})
                                  </Badge>
                                  {itemNaFila.roomId && (
                                    <Badge variant="secondary" className="text-xs">
                                      {allRooms.find((r) => r.id === itemNaFila.roomId)?.name || 'Consultório'}
                                    </Badge>
                                  )}
                                  {!['finalizado', 'cancelado'].includes(itemNaFila.status) && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-8 gap-1 text-xs"
                                      onClick={() => handleOpenEdit(itemNaFila)}
                                      title="Alterar dados, prioridade, fila ou sala"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                      Alterar
                                    </Button>
                                  )}
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                    onClick={() => setItemToDelete(itemNaFila)}
                                    title="Remover da fila"
                                    aria-label={`Remover senha ${itemNaFila.ticket} da fila`}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              ) : (
                                <>
                                  <Badge variant="outline" className="border-amber-300 text-xs text-amber-600 dark:text-amber-400">
                                    Aguardando chegada
                                  </Badge>
                                  <Button size="sm" className="h-8 gap-1 text-xs" onClick={() => handleQuickCheckinDoGoogle(evento)} disabled={createItem.isPending}>
                                    <Plus className="h-3.5 w-3.5" />
                                    Fazer check-in
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 gap-1 text-xs"
                                    onClick={() => handleOpenManualCheckinDoGoogle(evento)}
                                    title="Ajustar dados, prioridade ou sala antes de colocar na fila"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                    Ajustar e incluir
                                  </Button>
                                  {isOculto ? (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-8 gap-1 text-xs"
                                      onClick={() => handleRestaurarEventoGoogle(evento.id)}
                                      title="Restaurar na lista de agendados"
                                    >
                                      <RotateCcw className="h-3.5 w-3.5" />
                                      Restaurar
                                    </Button>
                                  ) : (
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                      onClick={() => handleOcultarEventoGoogle(evento.id)}
                                      title="Remover da lista de hoje"
                                      aria-label="Remover agendamento da lista de hoje"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div className="divide-y">
                  {historyItems.length === 0 ? (
                    <div className="p-12 text-center">
                      <CheckCircle2 className="mx-auto h-8 w-8 text-muted-foreground/50" />
                      <p className="mt-2 text-sm font-medium">Nenhum histórico hoje</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Atendimentos finalizados, não comparecimentos ou cancelados aparecerão aqui.
                      </p>
                    </div>
                  ) : (
                    historyItems.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-3 p-4 opacity-85 transition hover:opacity-100"
                      >
                        <div className="flex items-center gap-3">
                          <span className="font-mono text-base font-bold text-muted-foreground">
                            {item.ticket}
                          </span>
                          <div>
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-medium">{item.petName || item.tutorName}</p>
                              <Badge
                                variant={item.priority === 'emergencia' ? 'destructive' : 'outline'}
                                className="text-[10px]"
                              >
                                {QUEUE_PRIORITY_LABEL[item.priority]}
                              </Badge>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              Tutor: {item.tutorName}
                              {item.motivoResumido && ` · Motivo: ${item.motivoResumido}`}
                              {item.veterinarianName && ` · Vet: ${item.veterinarianName}`}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground pt-0.5">
                              <span>Chegada: {formatarHora(item.arrivedAt)}</span>
                              {item.finishedAt && (
                                <span>· Fim: {formatarHora(item.finishedAt)}</span>
                              )}
                              {item.status === 'ausente' && item.ausenteEm && (
                                <span>· Ausente em: {formatarHora(item.ausenteEm)}</span>
                              )}
                              {item.status === 'cancelado' && item.canceladoEm && (
                                <span>· Cancelado em: {formatarHora(item.canceladoEm)}</span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <Badge
                            variant={
                              item.status === 'finalizado'
                                ? 'outline'
                                : item.status === 'ausente'
                                ? 'secondary'
                                : 'destructive'
                            }
                            className="text-xs"
                          >
                            {QUEUE_STATUS_LABEL[item.status]}
                          </Badge>
                          {item.status === 'ausente' && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 text-xs gap-1"
                              onClick={() => runAction(item.id, 'retornar')}
                              title="Retornar paciente para a fila de espera"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Retornar à fila
                            </Button>
                          )}
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 text-muted-foreground hover:text-destructive"
                            onClick={() => setItemToDelete(item)}
                            title="Remover permanentemente da fila"
                            aria-label={`Remover senha ${item.ticket} da fila`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Próximos da Fila */}
          <Card className="shadow-sm">
            <CardContent className="p-5">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-sm">Próximos Chamados</h3>
                <Badge variant="secondary" className="text-xs">
                  {waitingItems.length} aguardando
                </Badge>
              </div>

              <div className="mt-4 space-y-3">
                {waitingItems.slice(0, 6).map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-lg border bg-muted/30 p-2.5 transition hover:bg-muted/60"
                  >
                    <div className="flex items-center gap-3">
                      <span className="grid h-6 w-6 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                        {idx + 1}
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-bold">{item.ticket}</span>
                          <span className="text-xs font-medium">
                            {item.petName || item.tutorName}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          {tempoDecorrido(item.arrivedAt)}
                          {item.motivoResumido && ` · ${item.motivoResumido}`}
                        </p>
                      </div>
                    </div>

                    <Badge
                      variant={item.priority === 'emergencia' ? 'destructive' : item.priority === 'prioridade' ? 'secondary' : 'outline'}
                      className="text-[10px]"
                    >
                      {QUEUE_PRIORITY_LABEL[item.priority]}
                    </Badge>
                  </div>
                ))}

                {waitingItems.length === 0 && (
                  <p className="py-4 text-center text-xs text-muted-foreground">
                    Nenhum paciente aguardando no momento.
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
      </div>
    </div>
  );
}

function FilaStatCard({
  title,
  value,
  icon,
  tone = 'default',
}: {
  title: string;
  value: number;
  icon: ReactNode;
  tone?: 'default' | 'warning' | 'success';
}) {
  const chip =
    tone === 'warning'
      ? 'bg-amber-500/10 text-amber-600'
      : tone === 'success'
      ? 'bg-emerald-500/10 text-emerald-600'
      : 'bg-accent text-accent-foreground';
  return (
    <Card className="shadow-sm">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-between">
          <div className="text-3xl font-bold tabular-nums">{value}</div>
          <div className={cn('rounded-full p-2', chip)} aria-hidden="true">
            {icon}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// Linha de cada paciente com ações contextuais e troca de sala/fila
function QueueItemRow({
  item,
  services,
  allRooms,
  activeRooms,
  currentRoomId,
  currentRoomName,
  waitTimeThreshold = 30,
  onAction,
  onTransferRoom,
  onOpenTransferDialog,
  onEdit,
  onDelete,
  onPrint,
}: {
  item: QueueItem;
  services: QueueService[];
  allRooms: QueueRoom[];
  activeRooms: QueueRoom[];
  currentRoomId: string;
  currentRoomName?: string;
  waitTimeThreshold?: number;
  onAction: (id: string, action: string, roomId?: string | null) => Promise<void>;
  onTransferRoom: (itemId: string, newRoomId: string) => Promise<void>;
  onOpenTransferDialog: (item: QueueItem) => void;
  onEdit: (item: QueueItem) => void;
  onDelete: (item: QueueItem) => void;
  onPrint: (item: QueueItem) => void;
}) {
  const service = services.find((s) => s.id === item.serviceId);
  const room = allRooms.find((r) => r.id === item.roomId);
  const minutesWaiting = calculaMinutosEspera(item.arrivedAt);
  const isOverWaitThreshold = item.status === 'aguardando' && minutesWaiting >= waitTimeThreshold;

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 p-4 transition ${
        item.priority === 'emergencia'
          ? 'bg-rose-50/40 dark:bg-rose-950/20 hover:bg-rose-50/70'
          : isOverWaitThreshold
          ? 'bg-amber-50/30 dark:bg-amber-950/10 hover:bg-amber-50/60'
          : 'hover:bg-muted/20'
      }`}
    >
      {/* Informações do Paciente */}
      <div className="flex min-w-[220px] flex-1 items-center gap-3.5">
        <div
          className={`flex flex-col items-center justify-center rounded-lg px-2.5 py-1.5 font-mono text-base font-bold shadow-sm ${
            item.priority === 'emergencia'
              ? 'bg-red-600 text-white animate-pulse'
              : 'bg-primary/10 text-primary'
          }`}
        >
          {item.ticket}
        </div>

        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <b className="text-sm font-semibold">{item.petName || item.tutorName}</b>

            {/* Badges de Prioridade */}
            {item.priority === 'emergencia' ? (
              <Badge
                variant="destructive"
                className="text-[10px] font-bold uppercase tracking-wider bg-red-600 hover:bg-red-700 shadow-sm gap-1"
              >
                <AlertTriangle className="h-3 w-3" />
                Urgente
              </Badge>
            ) : item.priority === 'prioridade' ? (
              <Badge
                variant="secondary"
                className="text-[10px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
              >
                Preferencial
              </Badge>
            ) : (
              <Badge variant="outline" className="text-[10px] text-muted-foreground">
                Normal
              </Badge>
            )}

            {/* Fila / Serviço */}
            {service && (
              <Badge variant="outline" className="text-[10px] font-medium">
                {service.name || service.nome}
              </Badge>
            )}

            {item.origin && item.origin !== 'balcao' && (
              <Badge variant="outline" className="border-sky-300 text-[10px] text-sky-700 dark:text-sky-300">
                {QUEUE_ORIGIN_LABEL[item.origin]}
              </Badge>
            )}

            {/* Alerta de Espera Prolongada */}
            {isOverWaitThreshold && (
              <Badge
                variant="destructive"
                className="text-[10px] bg-amber-600 hover:bg-amber-700 gap-1 text-white animate-pulse"
                title={`Tempo de espera de ${minutesWaiting} min excede o limite de ${waitTimeThreshold} min`}
              >
                <Clock className="h-3 w-3" />
                Espera &gt; {waitTimeThreshold} min
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>Tutor: {item.tutorName}</span>
            {item.motivoResumido && (
              <span className="font-medium text-foreground">
                · Motivo: <span className="text-muted-foreground font-normal">{item.motivoResumido}</span>
              </span>
            )}
            {item.veterinarianName && <span>· Vet: {item.veterinarianName}</span>}
            {item.phone && (
              <a
                href={`https://wa.me/${item.phone}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-emerald-700 hover:underline dark:text-emerald-400"
                title={
                  item.notices && Object.keys(item.notices).length > 0
                    ? `Avisos por WhatsApp enviados: ${Object.keys(item.notices).join(', ')}`
                    : 'Abrir conversa no WhatsApp'
                }
              >
                <MessageCircle className="h-3 w-3" />
                {item.phone.replace(/^55(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3')}
                {item.notices && Object.keys(item.notices).length > 0 && <Check className="h-3 w-3" />}
              </a>
            )}
            <span className="flex items-center gap-1">
              <Clock className="h-3 w-3 opacity-60" />
              {formatarHora(item.arrivedAt)} ({tempoDecorrido(item.arrivedAt)})
            </span>

            {/* Sala com opção rápida de transferir */}
            {['chamado', 'em_atendimento'].includes(item.status) && (
              <div className="flex items-center">
                {activeRooms.length > 1 ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        className="flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
                        title="Clique para trocar de sala"
                      >
                        <DoorOpen className="h-3 w-3" />
                        {room ? room.name : 'Sem sala definida'}
                        <ChevronDown className="h-2.5 w-2.5 opacity-60" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      <DropdownMenuLabel className="text-xs">
                        Transferir para sala:
                      </DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {activeRooms.map((r) => (
                        <DropdownMenuItem
                          key={r.id}
                          onClick={() => onTransferRoom(item.id, r.id)}
                          className="text-xs font-medium"
                        >
                          <DoorOpen className="mr-2 h-3.5 w-3.5 text-emerald-600" />
                          {r.name}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : room ? (
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    · {room.name}
                  </span>
                ) : null}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Ações da Fila */}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="icon"
          variant="ghost"
          className="h-8 w-8 text-muted-foreground"
          onClick={() => onPrint(item)}
          title="Imprimir cupom da senha"
          aria-label={`Imprimir cupom da senha ${item.ticket}`}
        >
          <Printer className="h-4 w-4" />
        </Button>

        <Button
          size="icon"
          variant="ghost"
          className="h-8 w-8 text-muted-foreground hover:text-foreground"
          onClick={() => onEdit(item)}
          title="Alterar dados, prioridade, fila ou sala"
          aria-label={`Alterar senha ${item.ticket}`}
        >
          <Pencil className="h-4 w-4" />
        </Button>

        {/* Status: Aguardando */}
        {item.status === 'aguardando' && (
          <div className="flex items-center gap-1">
            {activeRooms.length > 1 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" className="h-8 gap-1 shadow-sm">
                    <Megaphone className="h-3.5 w-3.5" />
                    Chamar
                    <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel className="text-xs">Chamar para:</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {activeRooms.map((r) => (
                    <DropdownMenuItem
                      key={r.id}
                      onClick={() => onAction(item.id, 'chamar', r.id)}
                      className="text-xs font-medium"
                    >
                      <DoorOpen className="mr-2 h-3.5 w-3.5 text-emerald-600" />
                      {r.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Button
                size="sm"
                className="h-8 gap-1 shadow-sm"
                onClick={() => onAction(item.id, 'chamar', currentRoomId || activeRooms[0]?.id)}
              >
                <Megaphone className="h-3.5 w-3.5" />
                Chamar {currentRoomName ? `(${currentRoomName})` : ''}
              </Button>
            )}

            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1 text-xs"
              onClick={() => onOpenTransferDialog(item)}
              title="Transferir para outra fila ou sala"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              Transferir
            </Button>

            <Button
              size="sm"
              variant="ghost"
              className="h-8 text-xs text-muted-foreground hover:text-destructive"
              onClick={() => onAction(item.id, 'cancelar')}
            >
              Cancelar
            </Button>

            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 text-muted-foreground hover:text-destructive"
              onClick={() => onDelete(item)}
              title="Remover da fila"
              aria-label={`Remover senha ${item.ticket} da fila`}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        )}

        {/* Status: Chamado */}
        {item.status === 'chamado' && (
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1 text-xs"
              onClick={() => onAction(item.id, 'chamar', item.roomId || currentRoomId)}
              title="Tocar sinal sonoro novamente no painel da TV"
            >
              <Volume2 className="h-3.5 w-3.5 text-emerald-600" />
              Rechamar
            </Button>

            <Button
              size="sm"
              className="h-8 gap-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
              onClick={() => onAction(item.id, 'iniciar')}
            >
              <UserCheck className="h-3.5 w-3.5" />
              Iniciar
            </Button>

            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1 text-xs"
              onClick={() => onOpenTransferDialog(item)}
              title="Transferir para outra sala ou fila"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              Transferir
            </Button>

            <Button
              size="sm"
              variant="ghost"
              className="h-8 gap-1 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => onAction(item.id, 'retornar')}
              title="Retornar paciente para a fila de espera"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Retornar
            </Button>

            <Button
              size="sm"
              variant="ghost"
              className="h-8 text-xs text-muted-foreground hover:text-amber-600"
              onClick={() => onAction(item.id, 'ausente')}
              title="Registrar que o paciente não compareceu"
            >
              Não compareceu
            </Button>

            <Button
              size="sm"
              variant="ghost"
              className="h-8 text-xs text-muted-foreground hover:text-destructive"
              onClick={() => onAction(item.id, 'cancelar')}
            >
              Cancelar
            </Button>

            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 text-muted-foreground hover:text-destructive"
              onClick={() => onDelete(item)}
              title="Remover da fila"
              aria-label={`Remover senha ${item.ticket} da fila`}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        )}

        {/* Status: Em Atendimento */}
        {item.status === 'em_atendimento' && (
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              className="h-8 gap-1 text-xs bg-blue-600 hover:bg-blue-700 text-white shadow-sm"
              onClick={() => onAction(item.id, 'finalizar')}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Finalizar
            </Button>

            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1 text-xs"
              onClick={() => onOpenTransferDialog(item)}
              title="Transferir para outra sala ou setor"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              Transferir
            </Button>

            <Button
              size="sm"
              variant="ghost"
              className="h-8 gap-1 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => onAction(item.id, 'retornar')}
              title="Retornar paciente para a fila de espera"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Retornar
            </Button>

            <Button
              size="sm"
              variant="ghost"
              className="h-8 text-xs text-muted-foreground hover:text-amber-600"
              onClick={() => onAction(item.id, 'ausente')}
            >
              Não compareceu
            </Button>

            <Button
              size="sm"
              variant="ghost"
              className="h-8 text-xs text-muted-foreground hover:text-destructive"
              onClick={() => onAction(item.id, 'cancelar')}
            >
              Cancelar
            </Button>

            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 text-muted-foreground hover:text-destructive"
              onClick={() => onDelete(item)}
              title="Remover da fila"
              aria-label={`Remover senha ${item.ticket} da fila`}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

// Modal de Configuração da Fila com Edição de Salas e Tipos de Atendimento
function QueueSettingsDialog({
  open,
  onOpenChange,
  services,
  rooms,
  onCreateService,
  onUpdateService,
  onToggleService,
  onDeleteService,
  onCreateRoom,
  onUpdateRoom,
  onToggleRoom,
  onDeleteRoom,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  services: QueueService[];
  rooms: QueueRoom[];
  onCreateService: (v: { name: string; prefix: string; order?: number }) => Promise<void>;
  onUpdateService: (v: { id: string; name: string; prefix: string; order?: number }) => Promise<void>;
  onToggleService: (id: string, active: boolean) => Promise<void>;
  onDeleteService: (id: string) => Promise<void>;
  onCreateRoom: (v: { name: string }) => Promise<void>;
  onUpdateRoom: (v: { id: string; name: string }) => Promise<void>;
  onToggleRoom: (id: string, active: boolean) => Promise<void>;
  onDeleteRoom: (id: string) => Promise<void>;
}) {
  // Estado para nova sala
  const [newRoomName, setNewRoomName] = useState('');
  const [isSavingRoom, setIsSavingRoom] = useState(false);

  // Estado para edição de sala
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [editingRoomName, setEditingRoomName] = useState('');

  // Estado para novo serviço
  const [newServiceName, setNewServiceName] = useState('');
  const [newServicePrefix, setNewServicePrefix] = useState('');
  const [isSavingService, setIsSavingService] = useState(false);

  // Estado para edição de serviço
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [editingServiceName, setEditingServiceName] = useState('');
  const [editingServicePrefix, setEditingServicePrefix] = useState('');
  const [editingServiceOrder, setEditingServiceOrder] = useState<number>(0);

  const handleAddRoom = async (e: FormEvent) => {
    e.preventDefault();
    if (!newRoomName.trim()) {
      toast.error('Informe o nome da sala/consultório.');
      return;
    }
    try {
      setIsSavingRoom(true);
      await onCreateRoom({ name: newRoomName.trim() });
      toast.success(`Sala "${newRoomName}" adicionada com sucesso!`);
      setNewRoomName('');
    } catch (err: unknown) {
      toast.error(traduzirErro(err));
    } finally {
      setIsSavingRoom(false);
    }
  };

  const handleSaveEditRoom = async (id: string) => {
    if (!editingRoomName.trim()) {
      toast.error('O nome da sala não pode ficar vazio.');
      return;
    }
    try {
      await onUpdateRoom({ id, name: editingRoomName.trim() });
      toast.success('Sala atualizada com sucesso!');
      setEditingRoomId(null);
      setEditingRoomName('');
    } catch (err: unknown) {
      toast.error(traduzirErro(err));
    }
  };

  const handleDeleteRoomItem = async (r: QueueRoom) => {
    if (!window.confirm(`Deseja realmente excluir ou desativar a sala "${r.name}"?`)) {
      return;
    }
    try {
      await onDeleteRoom(r.id);
      toast.success(`Sala "${r.name}" removida com sucesso!`);
    } catch (err: unknown) {
      toast.error(traduzirErro(err));
    }
  };

  const handleAddService = async (e: FormEvent) => {
    e.preventDefault();
    if (!newServiceName.trim() || !newServicePrefix.trim()) {
      toast.error('Informe o nome e o prefixo da senha.');
      return;
    }
    try {
      setIsSavingService(true);
      await onCreateService({
        name: newServiceName.trim(),
        prefix: newServicePrefix.trim().toUpperCase(),
        order: services.length + 1,
      });
      toast.success(`Tipo de atendimento "${newServiceName}" cadastrado com sucesso!`);
      setNewServiceName('');
      setNewServicePrefix('');
    } catch (err: unknown) {
      toast.error(traduzirErro(err));
    } finally {
      setIsSavingService(false);
    }
  };

  const handleSaveEditService = async (id: string) => {
    if (!editingServiceName.trim() || !editingServicePrefix.trim()) {
      toast.error('Nome e prefixo são obrigatórios.');
      return;
    }
    try {
      await onUpdateService({
        id,
        name: editingServiceName.trim(),
        prefix: editingServicePrefix.trim().toUpperCase(),
        order: editingServiceOrder,
      });
      toast.success('Tipo de atendimento atualizado com sucesso!');
      setEditingServiceId(null);
    } catch (err: unknown) {
      toast.error(traduzirErro(err));
    }
  };

  const handleDeleteServiceItem = async (s: QueueService) => {
    const label = s.name || s.nome || 'Atendimento';
    if (!window.confirm(`Deseja realmente remover o tipo de atendimento "${label}"?`)) {
      return;
    }
    try {
      await onDeleteService(s.id);
      toast.success(`Tipo "${label}" removido com sucesso!`);
    } catch (err: unknown) {
      toast.error(traduzirErro(err));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Settings2 className="mr-1.5 h-4 w-4" />
          Configurar Fila
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-primary" />
            Configurações da Fila
          </DialogTitle>
          <DialogDescription>
            Cadastre, edite ou alterne salas/consultórios e tipos de atendimento.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="salas" className="mt-2">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="salas" className="gap-2">
              <DoorOpen className="h-4 w-4" />
              Salas / Consultórios ({rooms.length})
            </TabsTrigger>
            <TabsTrigger value="servicos" className="gap-2">
              <Tag className="h-4 w-4" />
              Tipos de Atendimento ({services.length})
            </TabsTrigger>
          </TabsList>

          {/* ABA SALAS */}
          <TabsContent value="salas" className="space-y-4 pt-3">
            <form onSubmit={handleAddRoom} className="flex gap-2">
              <Input
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                placeholder="Nome da nova sala (ex: Consultório 03, Sala de Vacinas...)"
                className="h-9 text-sm"
              />
              <Button type="submit" size="sm" className="shrink-0" disabled={isSavingRoom}>
                <Plus className="mr-1 h-3.5 w-3.5" />
                {isSavingRoom ? 'Salvando...' : 'Adicionar Sala'}
              </Button>
            </form>

            <div className="max-h-64 space-y-2 overflow-y-auto rounded-md border p-2">
              {rooms.length === 0 ? (
                <p className="p-4 text-center text-xs text-muted-foreground">
                  Nenhuma sala cadastrada. Adicione sua primeira sala acima.
                </p>
              ) : (
                rooms.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between rounded-lg border bg-muted/40 px-3 py-2 text-sm"
                  >
                    {editingRoomId === r.id ? (
                      <div className="flex flex-1 items-center gap-2 mr-2">
                        <Input
                          value={editingRoomName}
                          onChange={(e) => setEditingRoomName(e.target.value)}
                          className="h-8 text-xs font-medium"
                          autoFocus
                        />
                        <Button
                          size="icon"
                          className="h-8 w-8 shrink-0 bg-emerald-600 hover:bg-emerald-700 text-white"
                          onClick={() => handleSaveEditRoom(r.id)}
                          title="Salvar alterações"
                        >
                          <Check className="h-4 w-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 shrink-0"
                          onClick={() => setEditingRoomId(null)}
                          title="Cancelar edição"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <DoorOpen className="h-4 w-4 text-muted-foreground" />
                        <span
                          className={
                            r.active ? 'font-medium' : 'text-muted-foreground line-through'
                          }
                        >
                          {r.name}
                        </span>
                      </div>
                    )}

                    {editingRoomId !== r.id && (
                      <div className="flex items-center gap-2">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-500/10"
                          onClick={() => {
                            const url = `${window.location.origin}/chamar?sala=${r.id}`;
                            navigator.clipboard.writeText(url);
                            toast.success(`Link da sala "${r.name}" copiado!`, {
                              description: 'Envie para o WhatsApp ou celular do veterinário.',
                            });
                          }}
                          title="Copiar link do chamador para WhatsApp do veterinário"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                        </Button>

                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-muted-foreground hover:text-foreground"
                          asChild
                          title="Abrir tela de chamada deste consultório"
                        >
                          <Link to={`/chamar?sala=${r.id}`} target="_blank" rel="noopener noreferrer">
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                        </Button>

                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-muted-foreground hover:text-foreground"
                          onClick={() => {
                            setEditingRoomId(r.id);
                            setEditingRoomName(r.name);
                          }}
                          title="Editar nome da sala"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>

                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          onClick={() => handleDeleteRoomItem(r)}
                          title="Remover sala"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>

                        <div className="flex items-center gap-1 pl-2 border-l">
                          <span className="text-[11px] text-muted-foreground">
                            {r.active ? 'Ativa' : 'Inativa'}
                          </span>
                          <Switch
                            checked={r.active}
                            onCheckedChange={async (checked) => {
                              try {
                                await onToggleRoom(r.id, checked);
                                toast.success(
                                  `Sala ${r.name} ${checked ? 'ativada' : 'desativada'}`
                                );
                              } catch (err: unknown) {
                                toast.error(traduzirErro(err));
                              }
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </TabsContent>

          {/* ABA TIPOS DE ATENDIMENTO */}
          <TabsContent value="servicos" className="space-y-4 pt-3">
            <form onSubmit={handleAddService} className="space-y-2">
              <div className="grid grid-cols-[1fr_120px] gap-2">
                <Input
                  value={newServiceName}
                  onChange={(e) => setNewServiceName(e.target.value)}
                  placeholder="Nome do tipo (ex: Cirurgia, Consulta Geral...)"
                  className="h-9 text-sm"
                />
                <Input
                  value={newServicePrefix}
                  onChange={(e) => setNewServicePrefix(e.target.value)}
                  placeholder="Prefixo (ex: C)"
                  maxLength={3}
                  className="h-9 text-center text-sm uppercase font-mono"
                />
              </div>
              <Button
                type="submit"
                size="sm"
                className="w-full"
                disabled={isSavingService || !newServiceName.trim() || !newServicePrefix.trim()}
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                {isSavingService ? 'Salvando...' : 'Adicionar Tipo de Atendimento'}
              </Button>
            </form>

            <div className="max-h-64 space-y-2 overflow-y-auto rounded-md border p-2">
              {services.length === 0 ? (
                <p className="p-4 text-center text-xs text-muted-foreground">
                  Nenhum tipo cadastrado. Adicione o primeiro tipo acima.
                </p>
              ) : (
                services.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-lg border bg-muted/40 px-3 py-2 text-sm"
                  >
                    {editingServiceId === s.id ? (
                      <div className="flex flex-1 items-center gap-2 mr-2">
                        <Input
                          value={editingServiceName}
                          onChange={(e) => setEditingServiceName(e.target.value)}
                          placeholder="Nome"
                          className="h-8 text-xs font-medium"
                          autoFocus
                        />
                        <Input
                          value={editingServicePrefix}
                          onChange={(e) => setEditingServicePrefix(e.target.value)}
                          placeholder="Prefixo"
                          maxLength={3}
                          className="h-8 w-20 text-center text-xs uppercase font-mono"
                        />
                        <Button
                          size="icon"
                          className="h-8 w-8 shrink-0 bg-emerald-600 hover:bg-emerald-700 text-white"
                          onClick={() => handleSaveEditService(s.id)}
                          title="Salvar alterações"
                        >
                          <Check className="h-4 w-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 shrink-0"
                          onClick={() => setEditingServiceId(null)}
                          title="Cancelar edição"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span
                          className={
                            s.active ? 'font-medium' : 'text-muted-foreground line-through'
                          }
                        >
                          {s.name || s.nome}
                        </span>
                        <Badge variant="outline" className="font-mono text-xs">
                          Senha {s.prefix || s.prefixo || 'A'}...
                        </Badge>
                      </div>
                    )}

                    {editingServiceId !== s.id && (
                      <div className="flex items-center gap-2">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-muted-foreground hover:text-foreground"
                          onClick={() => {
                            setEditingServiceId(s.id);
                            setEditingServiceName(s.name || s.nome || '');
                            setEditingServicePrefix(s.prefix || s.prefixo || 'A');
                            setEditingServiceOrder(s.order || 0);
                          }}
                          title="Editar tipo de atendimento"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>

                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          onClick={() => handleDeleteServiceItem(s)}
                          title="Remover tipo de atendimento"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>

                        <div className="flex items-center gap-1 pl-2 border-l">
                          <span className="text-[11px] text-muted-foreground">
                            {s.active ? 'Ativo' : 'Inativo'}
                          </span>
                          <Switch
                            checked={s.active}
                            onCheckedChange={async (checked) => {
                              try {
                                await onToggleService(s.id, checked);
                                toast.success(
                                  `Serviço ${s.name || s.nome} ${checked ? 'ativado' : 'desativado'}`
                                );
                              } catch (err: unknown) {
                                toast.error(traduzirErro(err));
                              }
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

// Modal de Adicionar à Fila (Gerar Senha com busca de cliente e dados mínimos)
const CHAVE_IMPRIMIR_BALCAO = 'fila_imprimir_balcao';

function lerImprimirBalcao(): boolean {
  try {
    return localStorage.getItem(CHAVE_IMPRIMIR_BALCAO) === 'true';
  } catch {
    return false;
  }
}

function NewQueueItem({
  services,
  rooms = [],
  whatsappAtivo,
  onOpenSettings,
  prefill,
  onClearPrefill,
  onCreate,
}: {
  services: QueueService[];
  rooms?: QueueRoom[];
  whatsappAtivo: boolean;
  onOpenSettings: () => void;
  prefill?: GoogleCheckinPrefill | null;
  onClearPrefill?: () => void;
  onCreate: (v: {
    serviceId: string;
    tutorName: string;
    petName: string;
    veterinarianName: string;
    priority: QueuePriority;
    clienteId?: number | null;
    petId?: string | null;
    motivoResumido?: string | null;
    roomId?: string | null;
    phone?: string | null;
    origin?: QueueOrigin;
    imprimir: boolean;
  }) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [service, setService] = useState('');
  const [tutor, setTutor] = useState('');
  const [pet, setPet] = useState('');
  const [vet, setVet] = useState('');
  const [phone, setPhone] = useState('');
  const [imprimir, setImprimir] = useState(lerImprimirBalcao);
  const [motivoResumido, setMotivoResumido] = useState('');
  const [roomId, setRoomId] = useState<string>('none');
  const [priority, setPriority] = useState<QueuePriority>('normal');
  const [origin, setOrigin] = useState<QueueOrigin>('balcao');
  const [urgentConfirmed, setUrgentConfirmed] = useState(false);
  const [selectedClient, setSelectedClient] = useState<SelectedClientData | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Auto-seleciona primeiro serviço se houver
  useEffect(() => {
    if (services.length > 0 && !service) {
      setService(services[0].id);
    }
  }, [services, service]);

  // Preenche o modal quando acionado via "Ajustar e incluir" na aba Agendados
  useEffect(() => {
    if (!prefill) return;
    setService(prefill.serviceId || services[0]?.id || '');
    setTutor(prefill.tutorName || '');
    setPet(prefill.petName || '');
    setPhone(prefill.phone || '');
    setMotivoResumido(prefill.motivoResumido || '');
    setVet('');
    setRoomId('none');
    setPriority('normal');
    setUrgentConfirmed(false);
    setSelectedClient(null);
    setOrigin(prefill.origin || 'agenda');
    setOpen(true);
  }, [prefill, services]);

  const handleOpenChange = (isOpen: boolean) => {
    setOpen(isOpen);
    if (!isOpen) {
      setOrigin('balcao');
      onClearPrefill?.();
    }
  };

  const handleSelectClient = (data: SelectedClientData) => {
    setSelectedClient(data);
    setTutor(data.tutorName);
    setPet(data.petName);
    // O telefone do cadastro costuma vir como JID (5541...@s.whatsapp.net): ficam só os dígitos.
    setPhone(data.phone ? data.phone.replace(/@.*$/, '').replace(/\D/g, '') : '');
  };

  const handleClearClient = () => {
    setSelectedClient(null);
    setPhone('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!service) {
      toast.error('Selecione o tipo de atendimento.');
      return;
    }
    if (!tutor.trim()) {
      toast.error('Informe ou selecione o nome do tutor.');
      return;
    }

    if (priority === 'emergencia' && !urgentConfirmed) {
      toast.error('Confirmação obrigatória', {
        description: 'A prioridade Urgente deve ser confirmada por membro autorizado da equipe.',
      });
      return;
    }

    try {
      setSubmitting(true);
      try {
        localStorage.setItem(CHAVE_IMPRIMIR_BALCAO, String(imprimir));
      } catch {
        /* sem armazenamento: vale só nesta sessão */
      }
      await onCreate({
        serviceId: service,
        tutorName: tutor.trim(),
        petName: pet.trim(),
        veterinarianName: vet.trim(),
        priority,
        clienteId: selectedClient?.clienteId ?? null,
        petId: selectedClient?.petId ?? null,
        motivoResumido: motivoResumido.trim() || null,
        roomId: roomId !== 'none' ? roomId : null,
        phone: phone.replace(/\D/g, '') || null,
        origin,
        imprimir,
      });

      // Limpa formulário e fecha
      setOpen(false);
      setTutor('');
      setPet('');
      setVet('');
      setPhone('');
      setMotivoResumido('');
      setRoomId('none');
      setPriority('normal');
      setOrigin('balcao');
      setUrgentConfirmed(false);
      setSelectedClient(null);
      onClearPrefill?.();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm" className="h-9 shadow-sm" data-tour="queue-btn-emitir">
          <Plus className="mr-1.5 h-4 w-4" />
          Adicionar à fila
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Tag className="h-5 w-5 text-primary" />
            Novo Atendimento Presencial
          </DialogTitle>
          <DialogDescription>
            Busque o tutor/pet no cadastro ou preencha manualmente para gerar a senha.
          </DialogDescription>
        </DialogHeader>

        {services.length === 0 ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
            <p className="font-semibold">Nenhum tipo de atendimento ativo encontrado</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Cadastre pelo menos um tipo de atendimento (ex: Consulta, Retorno, Vacinação) para gerar senhas.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => {
                setOpen(false);
                onOpenSettings();
              }}
            >
              <Settings2 className="mr-1.5 h-3.5 w-3.5" />
              Configurar Tipos de Atendimento
            </Button>
          </div>
        ) : (
          <form className="space-y-4 pt-1" onSubmit={handleSubmit}>
            {/* Busca Integrada nos Dados Existentes */}
            <QueueClientSearch
              selectedClient={selectedClient}
              onSelectClient={handleSelectClient}
              onClearSelection={handleClearClient}
            />

            {/* Fila / Tipo de Atendimento */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Tipo de atendimento / Fila *</Label>
              <Select value={service} onValueChange={setService}>
                <SelectTrigger className="text-xs">
                  <SelectValue placeholder="Selecione o tipo de atendimento" />
                </SelectTrigger>
                <SelectContent>
                  {services.map((s) => {
                    const label = s.name || s.nome || 'Atendimento';
                    const prefix = s.prefix || s.prefixo || 'A';
                    return (
                      <SelectItem key={s.id} value={s.id} className="text-xs">
                        {label} (Senha {prefix}...)
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>

            {/* Dados do Tutor e Pet (Preenchidos ou Manuais) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <Label className="text-xs">Nome do tutor *</Label>
                <Input
                  value={tutor}
                  onChange={(e) => setTutor(e.target.value)}
                  placeholder="Ex: Carlos Oliveira"
                  required
                  className="text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Nome do pet</Label>
                <Input
                  value={pet}
                  onChange={(e) => setPet(e.target.value)}
                  placeholder="Ex: Pipoca"
                  className="text-xs"
                />
              </div>
            </div>

            {/* Motivo Resumido do Atendimento */}
            <div className="space-y-1">
              <Label className="text-xs">Motivo resumido do atendimento</Label>
              <Input
                value={motivoResumido}
                onChange={(e) => setMotivoResumido(e.target.value)}
                placeholder="Ex: Vacina V10, Retorno dermatologia, Vômito e diarreia..."
                className="text-xs"
              />
            </div>

            {/* Prioridade e Local de Atendimento */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Prioridade *</Label>
                <Select
                  value={priority}
                  onValueChange={(v) => {
                    setPriority(v as QueuePriority);
                    if (v !== 'emergencia') setUrgentConfirmed(false);
                  }}
                >
                  <SelectTrigger className="text-xs">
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
                      Urgente (Requer confirmação)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Sala/Consultório inicial (opcional)</Label>
                <Select value={roomId} onValueChange={setRoomId}>
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Sem sala definida" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none" className="text-xs text-muted-foreground">
                      Sem sala definida
                    </SelectItem>
                    {rooms.map((r) => (
                      <SelectItem key={r.id} value={r.id} className="text-xs">
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Alerta e Confirmação Obrigatória para Urgência */}
            {priority === 'emergencia' && (
              <div className="rounded-lg border border-rose-300 bg-rose-50/80 p-3 text-xs text-rose-950 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400 mt-0.5 shrink-0" />
                  <div className="space-y-1.5">
                    <p className="font-semibold text-rose-900 dark:text-rose-200">
                      Confirmação de Prioridade Urgente
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      A prioridade urgente deve ser confirmada por um membro autorizado da equipe clínica.
                    </p>
                    <label className="flex items-center gap-2 pt-1 font-medium text-rose-900 dark:text-rose-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={urgentConfirmed}
                        onChange={(e) => setUrgentConfirmed(e.target.checked)}
                        className="h-4 w-4 rounded border-rose-300 text-rose-600 focus:ring-rose-500"
                      />
                      <span>Confirmado por membro autorizado da equipe clínica</span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-1">
              <Label className="text-xs">WhatsApp do tutor (opcional)</Label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(41) 99999-0000"
                inputMode="tel"
              />
              <p className="text-[11px] text-muted-foreground">
                {whatsappAtivo
                  ? 'Com o número, o tutor recebe os avisos da fila pelo WhatsApp (senha, sua vez está chegando e chamada).'
                  : 'Fica salvo na senha. Para avisar o tutor, ligue os avisos em Ajustes → WhatsApp.'}
              </p>
            </div>

            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Veterinário responsável (opcional)</Label>
              <Input
                value={vet}
                onChange={(e) => setVet(e.target.value)}
                placeholder="Ex: Dra. Mariana"
                className="text-xs"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <input type="checkbox" checked={imprimir} onChange={(e) => setImprimir(e.target.checked)} className="h-4 w-4" />
              Imprimir o cupom da senha (lembra a escolha neste computador)
            </label>

            <Button
              type="submit"
              className="w-full h-10 font-medium"
              disabled={submitting || !service || (priority === 'emergencia' && !urgentConfirmed)}
            >
              {submitting ? 'Gerando senha...' : 'Gerar Senha e Incluir na Fila'}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
