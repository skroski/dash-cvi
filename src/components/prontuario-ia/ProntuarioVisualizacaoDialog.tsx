import React from 'react';
import {
  Printer,
  Edit3,
  PawPrint,
  User,
  Calendar,
  Stethoscope,
  Activity,
  ClipboardList,
  CheckCircle2,
  Hash,
  FileAudio,
  Sparkles,
  AlertCircle,
  RotateCcw,
  Eye,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import type {
  MedicalRecord,
  PetCadastro,
  DraftRow,
  ProntuarioAnexo,
} from '@/lib/prontuarioIaCore';

const ROTULO_STATUS: Record<string, string> = {
  em_andamento: 'Em andamento',
  finalizado: 'Finalizado',
  alta: 'Alta',
  obito: 'Óbito',
};

const ROTULO_TIPO: Record<string, string> = {
  consulta: 'Consulta',
  cirurgia: 'Cirurgia',
  internacao: 'Internação',
  emergencia: 'Emergência',
};

const ROTULO_APETITE: Record<string, string> = {
  normal: 'Normal',
  diminuido: 'Diminuído',
  aumentado: 'Aumentado',
  anorexia: 'Anorexia',
};

const ROTULO_MUCOSAS: Record<string, string> = {
  normocoradas: 'Normocoradas',
  hipocoradas: 'Hipocoradas',
  congestas: 'Congestas',
  cianoticas: 'Cianóticas',
  ictericas: 'Ictéricas',
};

interface ProntuarioVisualizacaoDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  record: MedicalRecord | null;
  pet: PetCadastro | null;
  drafts?: DraftRow[];
  onEdit?: () => void;
  onReviewDraft?: (draft: DraftRow) => void;
  onReprocessAnexo?: (anexo: ProntuarioAnexo) => void;
}

function CampoTexto({ label, valor }: { label: string; valor?: string | null }) {
  if (!valor || !valor.trim()) return null;
  return (
    <div className="space-y-0.5">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">{valor}</p>
    </div>
  );
}

export function ProntuarioVisualizacaoDialog({
  open,
  onOpenChange,
  record,
  pet,
  drafts = [],
  onEdit,
  onReviewDraft,
  onReprocessAnexo,
}: ProntuarioVisualizacaoDialogProps) {
  if (!record) return null;

  const anamnese = record.anamnese ?? {};
  const exame = record.exame_fisico ?? {};
  const anexos = Array.isArray(record.anexos) ? record.anexos : [];
  const hipoteses = Array.isArray(record.hipoteses_diagnosticas)
    ? record.hipoteses_diagnosticas.filter(Boolean)
    : [];

  const readyDraft = drafts.find((d) => d.status === 'ready') ?? null;
  const errorDraft = drafts.find((d) => d.status === 'error') ?? null;
  const latestTranscript =
    drafts.find((d) => typeof d.transcript === 'string' && d.transcript.trim())?.transcript ?? null;

  const peso = record.peso_atual ?? exame.peso;
  const temp = record.temperatura ?? exame.temperatura;
  const fc = record.frequencia_cardiaca ?? exame.fc;
  const fr = record.frequencia_respiratoria ?? exame.fr;

  const temAnamnese = Boolean(
    anamnese.queixa_principal ||
      anamnese.historico_doenca_atual ||
      anamnese.historico_medico_pregresso ||
      anamnese.vacinacao ||
      anamnese.apetite ||
      anamnese.urina_fezes
  );

  const temExame = Boolean(
    peso != null ||
      temp != null ||
      fc != null ||
      fr != null ||
      exame.tpc != null ||
      exame.hidratacao ||
      exame.mucosas ||
      exame.linfonodos ||
      exame.ausculta_cardiaca ||
      exame.ausculta_pulmonar ||
      exame.palpacao_abdominal ||
      exame.outros_achados
  );

  const temDiagnostico = Boolean(
    record.diagnostico_definitivo ||
      record.diagnostico ||
      record.cid_vet ||
      hipoteses.length > 0 ||
      record.sintomas ||
      record.tratamento ||
      record.medicamentos ||
      record.observacoes ||
      record.proxima_consulta
  );

  const handlePrint = () => {
    window.print();
  };

  const findAnexoForError = (): ProntuarioAnexo | null => {
    if (!errorDraft) return null;
    const match = anexos.find((a) => a.id === errorDraft.audio_anexo_id);
    if (match) return match;
    if (errorDraft.audio_path) {
      return {
        id: errorDraft.audio_anexo_id,
        url: errorDraft.audio_path,
        name: errorDraft.audio_path.split('/').pop() || 'audio_consulta.webm',
        type: 'audio',
        origem: 'audio_consulta',
        uploadedAt: errorDraft.created_at || new Date().toISOString(),
      };
    }
    return null;
  };

  const errorAnexo = findAnexoForError();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader className="border-b border-border pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3 pr-6">
            <div className="space-y-1">
              <DialogTitle className="text-base font-bold flex items-center gap-2">
                <ClipboardList className="h-4 w-4 text-primary" aria-hidden="true" />
                Prontuário Clínico — {pet?.nome || 'Paciente'}
              </DialogTitle>
              <DialogDescription className="text-xs flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3 w-3" aria-hidden="true" />
                  {new Date(record.data_consulta).toLocaleString('pt-BR')}
                </span>
                <span>·</span>
                <span>{ROTULO_TIPO[record.tipo_atendimento || 'consulta'] ?? record.tipo_atendimento}</span>
                <Badge variant={record.status === 'em_andamento' ? 'default' : 'secondary'} className="text-[10px]">
                  {ROTULO_STATUS[record.status || 'em_andamento'] ?? record.status}
                </Badge>
              </DialogDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2 print:hidden">
              {onEdit ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onOpenChange(false);
                    onEdit();
                  }}
                  className="gap-1.5 text-xs"
                >
                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  Editar ficha
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={handlePrint}
                className="gap-1.5 text-xs"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                Imprimir / PDF
              </Button>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {/* Alertas de Rascunho IA pendente ou erro */}
          {readyDraft && onReviewDraft ? (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
              <div className="flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200">
                <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Existe um <strong>rascunho da IA pronto</strong> aguardando revisão para preencher
                  este prontuário.
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  onOpenChange(false);
                  onReviewDraft(readyDraft);
                }}
                className="gap-1.5 text-xs h-7"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                Revisar rascunho agora
              </Button>
            </div>
          ) : null}

          {errorDraft && errorAnexo && onReprocessAnexo ? (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
              <div className="flex items-start gap-2 text-xs text-destructive">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Áudio anterior falhou no processamento</p>
                  <p className="text-[11px] opacity-90">{errorDraft.error_message}</p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={() => {
                  onOpenChange(false);
                  onReprocessAnexo(errorAnexo);
                }}
                className="gap-1.5 text-xs h-7"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reprocessar áudio
              </Button>
            </div>
          ) : null}

          {/* Identificação do Paciente e Profissional */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-lg border border-border bg-muted/20 p-3.5 text-xs">
            <div className="space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                <PawPrint className="h-3 w-3 text-primary" aria-hidden="true" />
                Paciente &amp; Tutor
              </p>
              <p className="font-bold text-sm text-foreground">
                {pet?.nome || '—'}{' '}
                <span className="font-normal text-xs text-muted-foreground capitalize">
                  ({pet?.especie || '—'}
                  {pet?.raca ? ` · ${pet.raca}` : ''}
                  {pet?.sexo ? ` · ${pet.sexo}` : ''})
                </span>
              </p>
              <p className="text-muted-foreground flex items-center gap-1.5">
                <User className="h-3 w-3" aria-hidden="true" />
                Tutor: <strong className="text-foreground">{pet?.tutor_nome || 'Não vinculado'}</strong>
                {pet?.tutor_telefone ? ` · ${pet.tutor_telefone.replace(/@.*$/, '')}` : ''}
              </p>
            </div>

            <div className="space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                <Stethoscope className="h-3 w-3 text-primary" aria-hidden="true" />
                Atendimento &amp; Responsável
              </p>
              <p className="font-semibold text-foreground">{record.motivo_consulta}</p>
              <p className="text-muted-foreground">
                Veterinário:{' '}
                <strong className="text-foreground">{record.veterinario || 'Não informado'}</strong>
                {record.crmv_responsavel ? ` · CRMV: ${record.crmv_responsavel}` : ''}
              </p>
            </div>
          </section>

          {/* Sinais Vitais e Exame Físico */}
          <section className="rounded-lg border border-border p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
              <Activity className="h-4 w-4 text-primary" aria-hidden="true" />
              Exame Físico &amp; Sinais Vitais
            </h3>
            {!temExame ? (
              <p className="text-xs text-muted-foreground">Nenhum dado de exame físico registrado.</p>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {[
                    { label: 'Peso', val: peso != null ? `${peso} kg` : null },
                    { label: 'Temperatura', val: temp != null ? `${temp} °C` : null },
                    { label: 'FC', val: fc != null ? `${fc} bpm` : null },
                    { label: 'FR', val: fr != null ? `${fr} mpm` : null },
                    { label: 'TPC', val: exame.tpc != null ? `${exame.tpc} s` : null },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-md border border-border/70 bg-muted/30 px-2.5 py-2 text-center"
                    >
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        {item.label}
                      </p>
                      <p className="text-sm font-bold text-foreground">{item.val ?? '—'}</p>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-2 text-xs">
                  {exame.hidratacao ? (
                    <Badge variant="outline">
                      Hidratação: {exame.hidratacao === 'normal' ? 'Normal' : 'Desidratado'}
                    </Badge>
                  ) : null}
                  {exame.mucosas ? (
                    <Badge variant="outline">
                      Mucosas: {ROTULO_MUCOSAS[exame.mucosas] ?? exame.mucosas}
                    </Badge>
                  ) : null}
                  {exame.linfonodos ? (
                    <Badge variant="outline">
                      Linfonodos: {exame.linfonodos === 'normais' ? 'Normais' : 'Aumentados'}
                    </Badge>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  <CampoTexto label="Ausculta cardíaca" valor={exame.ausculta_cardiaca} />
                  <CampoTexto label="Ausculta pulmonar" valor={exame.ausculta_pulmonar} />
                  <CampoTexto label="Palpação abdominal" valor={exame.palpacao_abdominal} />
                  <CampoTexto label="Outros achados" valor={exame.outros_achados} />
                </div>
              </>
            )}
          </section>

          {/* Anamnese */}
          <section className="rounded-lg border border-border p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
              <ClipboardList className="h-4 w-4 text-primary" aria-hidden="true" />
              Anamnese
            </h3>
            {!temAnamnese ? (
              <p className="text-xs text-muted-foreground">Nenhuma anamnese registrada.</p>
            ) : (
              <div className="space-y-3">
                <CampoTexto label="Queixa principal" valor={anamnese.queixa_principal} />
                <CampoTexto label="Histórico da doença atual (HDA)" valor={anamnese.historico_doenca_atual} />
                <CampoTexto label="Histórico médico pregresso" valor={anamnese.historico_medico_pregresso} />
                <div className="flex flex-wrap gap-2 text-xs">
                  {anamnese.vacinacao ? (
                    <Badge variant="outline">
                      Vacinação: {anamnese.vacinacao === 'sim' ? 'Em dia' : 'Não / Desatualizada'}
                    </Badge>
                  ) : null}
                  {anamnese.apetite ? (
                    <Badge variant="outline">
                      Apetite: {ROTULO_APETITE[anamnese.apetite] ?? anamnese.apetite}
                    </Badge>
                  ) : null}
                  {anamnese.urina_fezes ? (
                    <Badge variant="outline">
                      Urina / Fezes: {anamnese.urina_fezes === 'normal' ? 'Normal' : 'Alterada'}
                    </Badge>
                  ) : null}
                </div>
              </div>
            )}
          </section>

          {/* Diagnóstico e Conduta */}
          <section className="rounded-lg border border-border p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
              <Stethoscope className="h-4 w-4 text-primary" aria-hidden="true" />
              Diagnóstico &amp; Conduta Terapêutica
            </h3>
            {!temDiagnostico ? (
              <p className="text-xs text-muted-foreground">
                Nenhum diagnóstico ou tratamento registrado ainda.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="md:col-span-2">
                    <CampoTexto
                      label="Diagnóstico definitivo"
                      valor={record.diagnostico_definitivo || record.diagnostico}
                    />
                  </div>
                  <CampoTexto label="CID-Vet" valor={record.cid_vet} />
                </div>

                {hipoteses.length > 0 ? (
                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Hipóteses diagnósticas
                    </p>
                    <ul className="list-disc pl-5 text-xs space-y-0.5 text-foreground">
                      {hipoteses.map((h, i) => (
                        <li key={i}>{h}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <CampoTexto label="Sintomas relatados" valor={record.sintomas} />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <CampoTexto label="Tratamento / Conduta" valor={record.tratamento} />
                  <CampoTexto label="Medicamentos" valor={record.medicamentos} />
                </div>
                <CampoTexto label="Observações clínicas" valor={record.observacoes} />
                <CampoTexto label="Próxima consulta / Retorno" valor={record.proxima_consulta} />
              </div>
            )}
          </section>

          {/* Transcrição e Anexos */}
          {latestTranscript || anexos.length > 0 ? (
            <section className="rounded-lg border border-border p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                <FileAudio className="h-4 w-4 text-primary" aria-hidden="true" />
                Áudios, Transcrição e Anexos ({anexos.length})
              </h3>
              {latestTranscript ? (
                <details className="rounded-md border border-border bg-muted/30 p-3">
                  <summary className="cursor-pointer text-xs font-semibold text-foreground">
                    Ver transcrição do áudio da consulta
                  </summary>
                  <p className="mt-2 text-xs whitespace-pre-wrap leading-relaxed text-muted-foreground">
                    {latestTranscript}
                  </p>
                </details>
              ) : null}
              {anexos.length > 0 ? (
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {anexos.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-foreground">{a.name}</span>
                      <span className="text-[11px] shrink-0">
                        {new Date(a.uploadedAt).toLocaleString('pt-BR')}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          {/* Assinatura e integridade */}
          {record.confirmado_em || record.assinatura_digital ? (
            <footer className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-800 dark:text-emerald-300">
              {record.confirmado_em ? (
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Confirmado pelo veterinário em {new Date(record.confirmado_em).toLocaleString('pt-BR')}
                </span>
              ) : null}
              {record.assinatura_digital ? (
                <span className="inline-flex items-center gap-1 font-mono text-[10px]">
                  <Hash className="h-3 w-3" aria-hidden="true" />
                  SHA-256: {record.assinatura_digital}
                </span>
              ) : null}
            </footer>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
