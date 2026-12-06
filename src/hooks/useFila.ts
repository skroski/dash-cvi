/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { QueueItem, QueueOrigin, QueuePriority, QueueRoom, QueueService } from '@/types/fila';

const db = supabase as never as {
  from: (table: string) => any;
  rpc: (fn: string, args?: Record<string, unknown>) => any;
  channel: typeof supabase.channel;
  removeChannel: typeof supabase.removeChannel;
};

async function fetchAllRows<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
  pageSize = 1000
): Promise<T[]> {
  const rows: T[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) throw error;
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) break;
    from += page.length;
  }
  return rows;
}

const mapService = (r: any): QueueService => ({
  id: r.id,
  name: r.nome ?? r.name ?? '',
  prefix: r.prefixo ?? r.prefix ?? 'A',
  active: r.ativo ?? r.active ?? true,
  order: r.ordem ?? r.order ?? 0,
  nome: r.nome,
  prefixo: r.prefixo,
  ativo: r.ativo,
});

const mapRoom = (r: any): QueueRoom => ({
  id: r.id,
  name: r.nome ?? r.name ?? '',
  active: r.ativa ?? r.active ?? true,
  nome: r.nome,
  ativa: r.ativa,
});

const mapItem = (r: any): QueueItem => ({
  id: r.id,
  ticket: r.senha,
  serviceId: r.servico_id,
  roomId: r.sala_id,
  tutorName: r.tutor_nome,
  petName: r.pet_nome,
  veterinarianName: r.veterinario_nome,
  priority: r.prioridade,
  status: r.status,
  arrivedAt: r.chegada_em,
  calledAt: r.chamado_em,
  startedAt: r.iniciado_em,
  finishedAt: r.finalizado_em,
  clienteId: r.cliente_id,
  petId: r.pet_id,
  motivoResumido: r.motivo_resumido,
  chamadoPor: r.chamado_por,
  iniciadoPor: r.iniciado_por,
  finalizadoPor: r.finalizado_por,
  ausenteEm: r.ausente_em,
  ausentePor: r.ausente_por,
  canceladoEm: r.cancelado_em,
  canceladoPor: r.cancelado_por,
  historicoTransferencias: r.historico_transferencias || [],
  phone: r.telefone ?? null,
  origin: r.origem ?? 'balcao',
  cycle: r.ciclo,
  notices: r.avisos || {},
});

/**
 * Consulta o papel do usuário autenticado diretamente em `public.profiles`,
 * evitando acoplamento a um AuthContext específico do dashboard.
 */
export function usePerfilFila() {
  const { data } = useQuery({
    queryKey: ['fila-perfil-usuario'],
    staleTime: 60_000,
    queryFn: async () => {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData?.user?.id;
      if (!userId) return { papel: null as string | null, isGestor: false };
      const { data: profile } = await db
        .from('profiles')
        .select('papel')
        .eq('id', userId)
        .maybeSingle();
      const papel = (profile?.papel as string | undefined) ?? null;
      return {
        papel,
        isGestor: papel === 'admin' || papel === 'lider',
      };
    },
  });

  return data ?? { papel: null as string | null, isGestor: false };
}

export function useQueue() {
  const client = useQueryClient();

  const services = useQuery({
    queryKey: ['queue-services'],
    queryFn: async () => {
      const { data, error } = await db.from('fila_servicos').select('*').order('ordem');
      if (error) throw error;
      return (data || []).map(mapService);
    },
  });

  const rooms = useQuery({
    queryKey: ['queue-rooms'],
    queryFn: async () => {
      const { data, error } = await db.from('fila_salas').select('*').order('nome');
      if (error) throw error;
      return (data || []).map(mapRoom);
    },
  });

  const items = useQuery({
    queryKey: ['queue-items'],
    queryFn: async () => {
      const corte = new Date(Date.now() - 30 * 86400000).toISOString();
      const [ativos, recentes] = await Promise.all([
        fetchAllRows<any>((from, to) =>
          db
            .from('fila_itens')
            .select('*')
            .in('status', ['aguardando', 'chamado', 'em_atendimento'])
            .order('chegada_em')
            .order('id')
            .range(from, to)
        ),
        fetchAllRows<any>((from, to) =>
          db
            .from('fila_itens')
            .select('*')
            .gte('chegada_em', corte)
            .order('chegada_em')
            .order('id')
            .range(from, to)
        ),
      ]);
      const porId = new Map<string, any>();
      for (const linha of [...ativos, ...recentes]) porId.set(linha.id, linha);
      return [...porId.values()]
        .sort((a, b) => String(a.chegada_em).localeCompare(String(b.chegada_em)))
        .map(mapItem);
    },
  });

  useEffect(() => {
    const c = db
      .channel('queue-dashboard')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'fila_itens' }, () =>
        client.invalidateQueries({ queryKey: ['queue-items'] })
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'fila_servicos' }, () =>
        client.invalidateQueries({ queryKey: ['queue-services'] })
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'fila_salas' }, () =>
        client.invalidateQueries({ queryKey: ['queue-rooms'] })
      )
      .subscribe();
    return () => {
      db.removeChannel(c);
    };
  }, [client]);

  const createItem = useMutation({
    mutationFn: async (input: {
      serviceId: string;
      tutorName: string;
      petName?: string;
      veterinarianName?: string;
      priority: QueuePriority;
      clienteId?: number | null;
      petId?: string | null;
      motivoResumido?: string | null;
      roomId?: string | null;
      phone?: string | null;
      origin?: QueueOrigin;
    }) => {
      try {
        const { data, error } = await db.rpc('adicionar_item_fila', {
          p_servico_id: input.serviceId,
          p_tutor_nome: input.tutorName,
          p_pet_nome: input.petName || null,
          p_veterinario_nome: input.veterinarianName || null,
          p_prioridade: input.priority,
          p_cliente_id: input.clienteId || null,
          p_pet_id: input.petId || null,
          p_motivo_resumido: input.motivoResumido || null,
          p_sala_id: input.roomId || null,
          p_telefone: input.phone || null,
          p_origem: input.origin || 'balcao',
        });
        if (error) throw error;
        return mapItem(data);
      } catch (err: any) {
        if (err?.message?.includes('adicionar_item_fila') || err?.code === 'PGRST202') {
          const { data: fbData, error: fbErr } = await db.rpc('adicionar_item_fila', {
            p_servico_id: input.serviceId,
            p_tutor_nome: input.tutorName,
            p_pet_nome: input.petName || null,
            p_veterinario_nome: input.veterinarianName || null,
            p_prioridade: input.priority,
          });
          if (fbErr) throw fbErr;
          return mapItem(fbData);
        }
        throw err;
      }
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['queue-items'] }),
  });

  const act = useMutation({
    mutationFn: async (input: {
      id: string;
      action: string;
      roomId?: string | null;
      serviceId?: string | null;
      reason?: string | null;
    }) => {
      try {
        const { error } = await db.rpc('alterar_status_fila', {
          p_item_id: input.id,
          p_acao: input.action,
          p_sala_id: input.roomId || null,
          p_novo_servico_id: input.serviceId || null,
          p_motivo: input.reason || null,
        });
        if (error) throw error;
      } catch (err: any) {
        if (err?.message?.includes('alterar_status_fila') || err?.code === 'PGRST202') {
          const { error: fbErr } = await db.rpc('alterar_status_fila', {
            p_item_id: input.id,
            p_acao: input.action,
            p_sala_id: input.roomId || null,
          });
          if (fbErr) throw fbErr;
          return;
        }
        throw err;
      }
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['queue-items'] }),
  });

  const createService = useMutation({
    mutationFn: async (input: { name: string; prefix: string; order?: number }) => {
      const { data, error } = await db
        .from('fila_servicos')
        .insert({
          nome: input.name.trim(),
          prefixo: input.prefix.trim().toUpperCase(),
          ordem: input.order ?? 0,
          ativo: true,
        })
        .select()
        .single();
      if (error) {
        const { data: rpcData, error: rpcError } = await db.rpc('salvar_servico_fila', {
          p_nome: input.name.trim(),
          p_prefixo: input.prefix.trim().toUpperCase(),
          p_ordem: input.order ?? 0,
        });
        if (rpcError) throw error;
        return mapService(rpcData);
      }
      return mapService(data);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['queue-services'] }),
  });

  const updateService = useMutation({
    mutationFn: async (input: { id: string; name: string; prefix: string; order?: number; active?: boolean }) => {
      const { data, error } = await db
        .from('fila_servicos')
        .update({
          nome: input.name.trim(),
          prefixo: input.prefix.trim().toUpperCase(),
          ordem: input.order ?? 0,
          ativo: input.active ?? true,
        })
        .eq('id', input.id)
        .select()
        .single();
      if (error) {
        const { data: rpcData, error: rpcError } = await db.rpc('salvar_servico_fila', {
          p_nome: input.name.trim(),
          p_prefixo: input.prefix.trim().toUpperCase(),
          p_ordem: input.order ?? 0,
          p_id: input.id,
        });
        if (rpcError) throw error;
        return mapService(rpcData);
      }
      return mapService(data);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['queue-services'] }),
  });

  const toggleService = useMutation({
    mutationFn: async (input: { id: string; active: boolean }) => {
      const { error } = await db.from('fila_servicos').update({ ativo: input.active }).eq('id', input.id);
      if (error) {
        const { error: rpcError } = await db.rpc('alternar_servico_fila', {
          p_id: input.id,
          p_ativo: input.active,
        });
        if (rpcError) throw error;
      }
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['queue-services'] }),
  });

  const deleteService = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from('fila_servicos').delete().eq('id', id);
      if (error) {
        const { error: rpcError } = await db.rpc('excluir_servico_fila', { p_id: id });
        if (rpcError) throw error;
      }
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['queue-services'] }),
  });

  const createRoom = useMutation({
    mutationFn: async (input: { name: string }) => {
      const { data, error } = await db
        .from('fila_salas')
        .insert({ nome: input.name.trim(), ativa: true })
        .select()
        .single();
      if (error) {
        const { data: rpcData, error: rpcError } = await db.rpc('salvar_sala_fila', {
          p_nome: input.name.trim(),
          p_ativa: true,
        });
        if (rpcError) throw error;
        return mapRoom(rpcData);
      }
      return mapRoom(data);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['queue-rooms'] }),
  });

  const updateRoom = useMutation({
    mutationFn: async (input: { id: string; name: string; active?: boolean }) => {
      const { data, error } = await db
        .from('fila_salas')
        .update({ nome: input.name.trim(), ativa: input.active ?? true })
        .eq('id', input.id)
        .select()
        .single();
      if (error) {
        const { data: rpcData, error: rpcError } = await db.rpc('salvar_sala_fila', {
          p_nome: input.name.trim(),
          p_ativa: input.active ?? true,
          p_id: input.id,
        });
        if (rpcError) throw error;
        return mapRoom(rpcData);
      }
      return mapRoom(data);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['queue-rooms'] }),
  });

  const toggleRoom = useMutation({
    mutationFn: async (input: { id: string; active: boolean }) => {
      const { error } = await db.from('fila_salas').update({ ativa: input.active }).eq('id', input.id);
      if (error) {
        const { error: rpcError } = await db.rpc('alternar_sala_fila', {
          p_id: input.id,
          p_ativa: input.active,
        });
        if (rpcError) throw error;
      }
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['queue-rooms'] }),
  });

  const deleteRoom = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from('fila_salas').delete().eq('id', id);
      if (error) {
        const { error: rpcError } = await db.rpc('excluir_sala_fila', { p_id: id });
        if (rpcError) throw error;
      }
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['queue-rooms'] }),
  });

  const changeRoom = useMutation({
    mutationFn: async (input: { itemId: string; roomId: string }) => {
      const { error } = await db.rpc('alterar_status_fila', {
        p_item_id: input.itemId,
        p_acao: 'transferir',
        p_sala_id: input.roomId,
      });
      if (error) throw error;
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['queue-items'] }),
  });

  const transferItem = useMutation({
    mutationFn: async (input: {
      itemId: string;
      newRoomId?: string | null;
      newServiceId?: string | null;
      reason?: string | null;
    }) => {
      try {
        const { error } = await db.rpc('alterar_status_fila', {
          p_item_id: input.itemId,
          p_acao: 'transferir',
          p_sala_id: input.newRoomId || null,
          p_novo_servico_id: input.newServiceId || null,
          p_motivo: input.reason || null,
        });
        if (error) throw error;
      } catch (err: any) {
        const updates: Record<string, any> = { updated_at: new Date().toISOString() };
        if (input.newRoomId) updates.sala_id = input.newRoomId;
        if (input.newServiceId) updates.servico_id = input.newServiceId;
        const { error: updErr } = await db.from('fila_itens').update(updates).eq('id', input.itemId);
        if (updErr) throw err;
      }
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['queue-items'] }),
  });

  const updateItem = useMutation({
    mutationFn: async (input: {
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
      const { data, error } = await db.rpc('editar_item_fila', {
        p_item_id: input.id,
        p_tutor_nome: input.tutorName,
        p_pet_nome: input.petName || null,
        p_veterinario_nome: input.veterinarianName || null,
        p_prioridade: input.priority,
        p_motivo_resumido: input.motivoResumido || null,
        p_servico_id: input.serviceId,
        p_sala_id: input.roomId || null,
        p_telefone: input.phone || null,
        p_limpar_sala: !input.roomId,
      });
      if (error) throw error;
      return mapItem(data);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['queue-items'] }),
  });

  const deleteItem = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.rpc('excluir_item_fila', {
        p_item_id: id,
      });
      if (error) throw error;
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['queue-items'] }),
  });

  return {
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
  };
}
