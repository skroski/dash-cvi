import React, { useMemo, useState } from 'react';
import {
  Search,
  RefreshCw,
  Eye,
  Edit3,
  Sparkles,
  AlertCircle,
  RotateCcw,
  PawPrint,
  User,
  Clock,
  FileAudio,
  CheckCircle2,
  ClipboardList,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import type { DraftRow, ProntuarioAnexo } from '@/lib/prontuarioIaCore';
import type { ProntuarioResumoGlobal } from '@/services/prontuarioIaAdapters';

type FiltroProntuario = 'todos' | 'em_andamento' | 'finalizado' | 'rascunho_pronto' | 'erro_audio';

const ROTULO_STATUS: Record<string, string> = {
  em_andamento: 'Em andamento',
  finalizado: 'Finalizado',
  alta: 'Alta',
  obito: 'Óbito',
};

interface TodosProntuariosTabProps {
  items: ProntuarioResumoGlobal[];
  loading: boolean;
  selectedRecordId: string | null;
  onRefresh: () => void;
  onOpenRecord: (item: ProntuarioResumoGlobal) => void;
  onViewRecord: (item: ProntuarioResumoGlobal) => void;
  onReviewDraft: (item: ProntuarioResumoGlobal, draft: DraftRow) => void;
  onReprocessAudio: (item: ProntuarioResumoGlobal, anexo: ProntuarioAnexo) => void;
}

function encontrarAnexoParaReprocessar(item: ProntuarioResumoGlobal): ProntuarioAnexo | null {
  const anexos = Array.isArray(item.record.anexos) ? item.record.anexos : [];
  if (item.latestErrorDraft) {
    const match = anexos.find((a) => a.id === item.latestErrorDraft?.audio_anexo_id);
    if (match) return match;
    if (item.latestErrorDraft.audio_path) {
      return {
        id: item.latestErrorDraft.audio_anexo_id,
        url: item.latestErrorDraft.audio_path,
        name: item.latestErrorDraft.audio_path.split('/').pop() || 'audio_consulta.webm',
        type: 'audio',
        origem: 'audio_consulta',
        uploadedAt: item.latestErrorDraft.created_at || new Date().toISOString(),
      };
    }
  }
  const ultimoAudio = [...anexos]
    .reverse()
    .find((a) => a.type === 'audio' || a.origem === 'audio_consulta');
  return ultimoAudio ?? null;
}

export function TodosProntuariosTab({
  items,
  loading,
  selectedRecordId,
  onRefresh,
  onOpenRecord,
  onViewRecord,
  onReviewDraft,
  onReprocessAudio,
}: TodosProntuariosTabProps) {
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<FiltroProntuario>('todos');

  const contadores = useMemo(() => {
    let emAndamento = 0;
    let finalizados = 0;
    let rascunhoPronto = 0;
    let erroAudio = 0;

    for (const item of items) {
      if ((item.record.status || 'em_andamento') === 'em_andamento') emAndamento += 1;
      else finalizados += 1;
      if (item.readyDraftCount > 0) rascunhoPronto += 1;
      if (item.errorDraftCount > 0) erroAudio += 1;
    }

    return {
      todos: items.length,
      emAndamento,
      finalizados,
      rascunhoPronto,
      erroAudio,
    };
  }, [items]);

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return items.filter((item) => {
      if (filtro === 'em_andamento' && (item.record.status || 'em_andamento') !== 'em_andamento') {
        return false;
      }
      if (filtro === 'finalizado' && (item.record.status || 'em_andamento') === 'em_andamento') {
        return false;
      }
      if (filtro === 'rascunho_pronto' && item.readyDraftCount === 0) {
        return false;
      }
      if (filtro === 'erro_audio' && item.errorDraftCount === 0) {
        return false;
      }

      if (!termo) return true;
      const campos = [
        item.pet?.nome,
        item.pet?.raca,
        item.pet?.tutor_nome,
        item.pet?.tutor_telefone,
        item.record.motivo_consulta,
        item.record.diagnostico_definitivo,
        item.record.diagnostico,
        item.record.veterinario,
        item.record.anamnese?.queixa_principal,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return campos.includes(termo);
    });
  }, [items, busca, filtro]);

  return (
    <div className="space-y-4">
      {/* Cartões de filtro rápido */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
        <button
          type="button"
          onClick={() => setFiltro('todos')}
          className={`rounded-lg border p-3 text-left transition-colors ${
            filtro === 'todos'
              ? 'border-primary bg-primary/5'
              : 'border-border bg-card hover:bg-muted/40'
          }`}
        >
          <p className="text-[11px] font-medium text-muted-foreground">Total de consultas</p>
          <p className="text-xl font-black text-foreground">{contadores.todos}</p>
        </button>

        <button
          type="button"
          onClick={() => setFiltro('em_andamento')}
          className={`rounded-lg border p-3 text-left transition-colors ${
            filtro === 'em_andamento'
              ? 'border-primary bg-primary/5'
              : 'border-border bg-card hover:bg-muted/40'
          }`}
        >
          <p className="text-[11px] font-medium text-muted-foreground">Em andamento</p>
          <p className="text-xl font-black text-foreground">{contadores.emAndamento}</p>
        </button>

        <button
          type="button"
          onClick={() => setFiltro('finalizado')}
          className={`rounded-lg border p-3 text-left transition-colors ${
            filtro === 'finalizado'
              ? 'border-primary bg-primary/5'
              : 'border-border bg-card hover:bg-muted/40'
          }`}
        >
          <p className="text-[11px] font-medium text-muted-foreground">Finalizados / Alta</p>
          <p className="text-xl font-black text-foreground">{contadores.finalizados}</p>
        </button>

        <button
          type="button"
          onClick={() => setFiltro('rascunho_pronto')}
          className={`rounded-lg border p-3 text-left transition-colors ${
            filtro === 'rascunho_pronto'
              ? 'border-amber-500 bg-amber-500/10'
              : 'border-amber-500/30 bg-amber-500/5 hover:bg-amber-500/10'
          }`}
        >
          <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1">
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            Rascunhos IA prontos
          </p>
          <p className="text-xl font-black text-amber-800 dark:text-amber-200">
            {contadores.rascunhoPronto}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFiltro('erro_audio')}
          className={`rounded-lg border p-3 text-left transition-colors ${
            filtro === 'erro_audio'
              ? 'border-destructive bg-destructive/10'
              : 'border-destructive/30 bg-destructive/5 hover:bg-destructive/10'
          }`}
        >
          <p className="text-[11px] font-semibold text-destructive flex items-center gap-1">
            <AlertCircle className="h-3 w-3" aria-hidden="true" />
            Áudios para reprocessar
          </p>
          <p className="text-xl font-black text-destructive">{contadores.erroAudio}</p>
        </button>
      </div>

      {/* Barra de busca + atualizar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[240px]">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Filtrar por pet, tutor, motivo, diagnóstico ou veterinário…"
            className="pl-9 text-xs h-9"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={loading}
          className="h-9 gap-1.5 text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Atualizar lista
        </Button>
      </div>

      {/* Lista de prontuários */}
      {loading && items.length === 0 ? (
        <Card className="border-dashed shadow-none">
          <CardContent className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
            Carregando prontuários recentes…
          </CardContent>
        </Card>
      ) : filtrados.length === 0 ? (
        <Card className="border-dashed shadow-none">
          <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <ClipboardList className="h-9 w-9 text-muted-foreground/50" aria-hidden="true" />
            <p className="text-sm font-semibold text-foreground">
              Nenhum prontuário encontrado para esse filtro
            </p>
            <p className="text-xs text-muted-foreground">
              Tente limpar a busca ou trocar o filtro acima.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {filtrados.map((item) => {
            const { record, pet } = item;
            const audioParaReprocessar = encontrarAnexoParaReprocessar(item);
            const isSelected = selectedRecordId === record.id;

            return (
              <Card
                key={record.id}
                className={`transition-colors ${
                  isSelected ? 'border-primary/60 bg-primary/[0.02]' : 'border-border/80'
                }`}
              >
                <CardContent className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-bold text-foreground">
                        <PawPrint className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
                        {pet?.nome || 'Pet sem nome'}
                      </span>
                      {pet?.especie ? (
                        <Badge variant="secondary" className="text-[10px] uppercase">
                          {pet.especie}
                        </Badge>
                      ) : null}
                      <Badge
                        variant={record.status === 'em_andamento' ? 'default' : 'outline'}
                        className="text-[10px]"
                      >
                        {ROTULO_STATUS[record.status || 'em_andamento'] ?? record.status}
                      </Badge>
                      {record.confirmado_em ? (
                        <Badge className="text-[10px] bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20 gap-1">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Assinado
                        </Badge>
                      ) : null}
                      {item.readyDraftCount > 0 ? (
                        <Badge className="text-[10px] bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30 hover:bg-amber-500/20 gap-1">
                          <Sparkles className="h-3 w-3" aria-hidden="true" />
                          Rascunho IA pronto
                        </Badge>
                      ) : null}
                      {item.pendingDraftCount > 0 ? (
                        <Badge variant="secondary" className="text-[10px] gap-1">
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                          Processando áudio…
                        </Badge>
                      ) : null}
                      {item.errorDraftCount > 0 ? (
                        <Badge variant="destructive" className="text-[10px] gap-1">
                          <AlertCircle className="h-3 w-3" aria-hidden="true" />
                          Erro no áudio
                        </Badge>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <User className="h-3 w-3" aria-hidden="true" />
                        {pet?.tutor_nome || 'Tutor não vinculado'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {new Date(record.data_consulta).toLocaleString('pt-BR')}
                      </span>
                      {record.veterinario ? <span>Vet: {record.veterinario}</span> : null}
                      {item.audioCount > 0 ? (
                        <span className="inline-flex items-center gap-1 text-foreground/80">
                          <FileAudio className="h-3 w-3 text-primary" aria-hidden="true" />
                          {item.audioCount} áudio(s)
                        </span>
                      ) : null}
                    </div>

                    <p className="text-xs text-foreground">
                      <strong>{record.motivo_consulta}</strong>
                      {record.diagnostico_definitivo || record.diagnostico
                        ? ` · Diagnóstico: ${record.diagnostico_definitivo || record.diagnostico}`
                        : record.anamnese?.queixa_principal
                        ? ` · Queixa: ${record.anamnese.queixa_principal}`
                        : ''}
                    </p>

                    {item.latestErrorDraft?.error_message ? (
                      <p className="text-[11px] text-destructive">
                        Último erro: {item.latestErrorDraft.error_message}
                      </p>
                    ) : null}
                  </div>

                  {/* Ações rápidas */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {item.latestReadyDraft ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => onReviewDraft(item, item.latestReadyDraft!)}
                        className="h-8 text-xs gap-1.5"
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        Revisar rascunho
                      </Button>
                    ) : null}

                    {audioParaReprocessar ? (
                      <Button
                        type="button"
                        size="sm"
                        variant={item.errorDraftCount > 0 ? 'destructive' : 'outline'}
                        onClick={() => onReprocessAudio(item, audioParaReprocessar)}
                        className="h-8 text-xs gap-1.5"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        {item.errorDraftCount > 0 ? 'Reprocessar áudio' : 'Processar novamente'}
                      </Button>
                    ) : null}

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onViewRecord(item)}
                      className="h-8 text-xs gap-1.5"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      Ver prontuário
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => onOpenRecord(item)}
                      className="h-8 text-xs gap-1.5"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      Editar ficha
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
