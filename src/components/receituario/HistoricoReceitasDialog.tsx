import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, Copy, ExternalLink, Loader2, Printer, Search, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import type { PrescricaoHistorico } from '@/hooks/useReceituario';
import { imprimirOuExportarReceituarioPdf, montarDadosDoHistorico } from '@/lib/receituarioPdf';
import { filtroBuscaReceitas } from '@/lib/receituarioBusca';
import { descreverEnvio, listarEnviosWhatsapp, type EnvioWhatsapp } from '@/lib/receituarioEnvios';
import { PainelEnvioWhatsapp } from './PainelEnvioWhatsapp';

const POR_PAGINA = 20;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as unknown as { from: (table: string) => any };

const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** Selo do último envio de cada receita na lista. */
function SeloEnvio({ envio }: { envio?: EnvioWhatsapp }) {
  if (!envio) return <Badge variant="outline" className="text-[11px]">Sem envio registrado</Badge>;
  return envio.status === 'enviado' ? (
    <Badge className="bg-emerald-600 text-[11px] text-white hover:bg-emerald-600">WhatsApp enviado</Badge>
  ) : (
    <Badge variant="destructive" className="text-[11px]">Envio falhou</Badge>
  );
}

export function HistoricoReceitasDialog({
  aberto,
  onAbertoChange,
  receitaInicial,
  clinicaNome,
  clinicaLogoUrl,
  onCopiar,
}: {
  aberto: boolean;
  onAbertoChange: (aberto: boolean) => void;
  /** Abre direto no detalhe desta receita. */
  receitaInicial?: PrescricaoHistorico | null;
  clinicaNome: string;
  clinicaLogoUrl?: string | null;
  onCopiar: (receita: PrescricaoHistorico) => void;
}) {
  const baseId = useId();
  const [termo, setTermo] = useState('');
  const [de, setDe] = useState('');
  const [ate, setAte] = useState('');
  const [pagina, setPagina] = useState(0);
  const [receitas, setReceitas] = useState<PrescricaoHistorico[]>([]);
  const [total, setTotal] = useState(0);
  /** null = registro de envios indisponível. */
  const [envios, setEnvios] = useState<EnvioWhatsapp[] | null>([]);
  const [carregando, setCarregando] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const [selecionada, setSelecionada] = useState<PrescricaoHistorico | null>(null);
  const [enviandoPor, setEnviandoPor] = useState(false);
  const buscaAtualRef = useRef(0);

  useEffect(() => {
    if (!aberto) return;
    setSelecionada(receitaInicial ?? null);
    setEnviandoPor(false);
  }, [aberto, receitaInicial]);

  const carregar = useCallback(async () => {
    // Resposta de uma busca antiga não pode sobrescrever a mais nova.
    const busca = ++buscaAtualRef.current;
    setCarregando(true);
    setFalhou(false);
    try {
      let consulta = db
        .from('receituario_prescricoes')
        .select('*', { count: 'exact' })
        .order('assinado_em', { ascending: false });
      const filtro = filtroBuscaReceitas(termo);
      if (filtro) consulta = consulta.or(filtro);
      if (de) consulta = consulta.gte('assinado_em', new Date(`${de}T00:00:00`).toISOString());
      if (ate) consulta = consulta.lte('assinado_em', new Date(`${ate}T23:59:59.999`).toISOString());
      const { data, error, count } = await consulta.range(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA - 1);
      if (error) throw error;
      const lista = (data ?? []) as PrescricaoHistorico[];
      const listaEnvios = await listarEnviosWhatsapp(lista.map((r) => r.id));
      if (busca !== buscaAtualRef.current) return;
      setReceitas(lista);
      setTotal(count ?? lista.length);
      setEnvios(listaEnvios);
    } catch {
      if (busca !== buscaAtualRef.current) return;
      setReceitas([]);
      setTotal(0);
      setFalhou(true);
    } finally {
      if (busca === buscaAtualRef.current) setCarregando(false);
    }
  }, [termo, de, ate, pagina]);

  useEffect(() => {
    if (!aberto) return;
    const timer = window.setTimeout(carregar, 300);
    return () => window.clearTimeout(timer);
  }, [aberto, carregar]);

  const ultimoEnvio = (id: string) => envios?.find((e) => e.prescricao_id === id);
  const totalPaginas = Math.max(1, Math.ceil(total / POR_PAGINA));

  const dadosSelecionada = selecionada
    ? montarDadosDoHistorico(selecionada, {
        nome: clinicaNome,
        logoUrl: clinicaLogoUrl,
        origem: window.location.origin,
      })
    : null;
  const emitida = !selecionada?.status || selecionada.status === 'emitida';

  return (
    <Dialog open={aberto} onOpenChange={onAbertoChange}>
      <DialogContent className="flex max-h-[90vh] max-w-3xl flex-col gap-3">
        <DialogHeader>
          <DialogTitle className="text-base">
            {selecionada ? `Receita ${selecionada.codigo_verificacao}` : 'Histórico de receitas'}
          </DialogTitle>
          <DialogDescription>
            {selecionada
              ? `Emitida em ${dataHora(selecionada.assinado_em)} por ${selecionada.veterinario_nome} (${selecionada.veterinario_crmv}).`
              : 'Busque por pet, tutor, veterinário ou código.'}
          </DialogDescription>
        </DialogHeader>

        {selecionada && dadosSelecionada ? (
          <div className="min-h-0 space-y-3 overflow-y-auto pr-1 text-sm">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 px-2 text-xs"
              onClick={() => {
                setSelecionada(null);
                setEnviandoPor(false);
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Voltar à lista
            </Button>

            <div className="rounded-lg border bg-muted/40 p-3">
              <div>
                <strong>{selecionada.paciente_snapshot?.nome}</strong>
                {selecionada.paciente_snapshot?.raca ? ` · ${selecionada.paciente_snapshot.raca}` : ''} ·{' '}
                {String(selecionada.paciente_snapshot?.peso_kg ?? '').replace('.', ',')} kg
              </div>
              <div className="text-muted-foreground">Tutor: {selecionada.paciente_snapshot?.tutor_nome}</div>
              {!emitida ? <Badge variant="destructive" className="mt-1">{selecionada.status}</Badge> : null}
              {selecionada.hipotese_diagnostica ? (
                <p className="mt-1 text-muted-foreground">Indicação: {selecionada.hipotese_diagnostica}</p>
              ) : null}
            </div>

            <ol className="space-y-1.5">
              {dadosSelecionada.itens.map((item, i) => (
                <li key={item.id ?? i} className="rounded border p-2">
                  <div className="font-semibold">
                    {i + 1}. {item.nome_comercial_sugerido || item.principio_ativo}
                  </div>
                  <div className="text-muted-foreground">
                    {item.posologia.quantidade_por_tomada}, a cada {item.posologia.frequencia_horas}h, por{' '}
                    {item.posologia.duracao_dias} {item.posologia.duracao_dias === 1 ? 'dia' : 'dias'}
                  </div>
                  {item.orientacoes_tutor ? <div className="text-xs">{item.orientacoes_tutor}</div> : null}
                </li>
              ))}
            </ol>

            {dadosSelecionada.cronograma.length > 0 ? (
              <div className="rounded-lg border p-3">
                <div className="mb-1 font-semibold">Horários</div>
                {dadosSelecionada.cronograma.map((slot) => (
                  <div key={slot.horario} className="text-xs">
                    <strong>{slot.horario}</strong>{' '}
                    {slot.itens.map((i) => `${i.nome_exibicao} (${i.quantidade_por_tomada})`).join(' + ')}
                  </div>
                ))}
              </div>
            ) : null}

            {selecionada.observacoes_gerais ? (
              <p className="rounded-lg border p-3">
                <strong>Observações:</strong> {selecionada.observacoes_gerais}
              </p>
            ) : null}

            <p className="break-all font-mono text-[11px] text-muted-foreground">SHA-256: {selecionada.hash_sha256}</p>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                disabled={!emitida}
                onClick={() => setEnviandoPor(true)}
                className="gap-1.5 bg-teal-600 text-white hover:bg-teal-700"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                Enviar pelo WhatsApp
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => imprimirOuExportarReceituarioPdf(dadosSelecionada)}
                className="gap-1.5"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                Imprimir / PDF
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => onCopiar(selecionada)} className="gap-1.5">
                <Copy className="h-4 w-4" aria-hidden="true" />
                Copiar para nova receita
              </Button>
              <Button asChild size="sm" variant="outline" className="gap-1.5">
                <a href={dadosSelecionada.urlValidacaoPublica} target="_blank" rel="noreferrer">
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  Validação
                </a>
              </Button>
            </div>

            {enviandoPor ? (
              <PainelEnvioWhatsapp
                key={selecionada.id}
                dados={dadosSelecionada}
                onFechar={() => setEnviandoPor(false)}
                onRegistrado={carregar}
              />
            ) : null}
          </div>
        ) : (
          <>
            <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
              <div className="space-y-1">
                <Label htmlFor={`${baseId}-termo`} className="text-xs">Buscar</Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input
                    id={`${baseId}-termo`}
                    type="search"
                    value={termo}
                    onChange={(e) => {
                      setTermo(e.target.value);
                      setPagina(0);
                    }}
                    placeholder="Pet, tutor, veterinário ou código"
                    className="h-9 pl-8 text-sm"
                    autoComplete="off"
                  />
                </div>
              </div>
              {(
                [
                  ['de', 'De', de, setDe],
                  ['ate', 'Até', ate, setAte],
                ] as const
              ).map(([chave, rotulo, valor, definir]) => (
                <div key={chave} className="space-y-1">
                  <Label htmlFor={`${baseId}-${chave}`} className="text-xs">{rotulo}</Label>
                  <Input
                    id={`${baseId}-${chave}`}
                    type="date"
                    value={valor}
                    onChange={(e) => {
                      definir(e.target.value);
                      setPagina(0);
                    }}
                    className="h-9 text-sm"
                  />
                </div>
              ))}
            </div>

            <div className="min-h-0 space-y-2 overflow-y-auto pr-1" aria-busy={carregando}>
              {falhou ? (
                <div role="alert" className="rounded-lg border border-red-300 p-4 text-center text-sm">
                  Não foi possível carregar o histórico.{' '}
                  <button type="button" className="underline" onClick={carregar}>Tentar de novo</button>
                </div>
              ) : receitas.length === 0 ? (
                <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                  {carregando ? 'Carregando…' : termo || de || ate ? 'Nenhuma receita encontrada com esse filtro.' : 'Nenhuma receita emitida ainda.'}
                </div>
              ) : (
                receitas.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelecionada(r)}
                    className="block w-full rounded-lg border bg-card p-3 text-left text-sm hover:bg-accent"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        {r.paciente_snapshot?.nome || 'Paciente'} · {r.paciente_snapshot?.tutor_nome}
                      </span>
                      {envios !== null ? <SeloEnvio envio={ultimoEnvio(r.id)} /> : null}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {dataHora(r.assinado_em)} · {r.veterinario_nome} · <span className="font-mono">{r.codigo_verificacao}</span>
                    </div>
                    <div className="mt-0.5 truncate text-xs text-muted-foreground">
                      {(r.itens_prescricao || []).map((i) => i.nome_comercial_sugerido || i.principio_ativo).join(', ')}
                    </div>
                    {ultimoEnvio(r.id) ? (
                      <div className="mt-0.5 text-xs text-muted-foreground">{descreverEnvio(ultimoEnvio(r.id)!)}</div>
                    ) : null}
                  </button>
                ))
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t pt-2 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                {carregando ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
                {total} {total === 1 ? 'receita' : 'receitas'} · página {pagina + 1} de {totalPaginas}
              </span>
              <span className="flex gap-1.5">
                <Button type="button" variant="outline" size="sm" className="h-8 text-xs" disabled={pagina === 0 || carregando} onClick={() => setPagina((p) => p - 1)}>
                  Anterior
                </Button>
                <Button type="button" variant="outline" size="sm" className="h-8 text-xs" disabled={pagina + 1 >= totalPaginas || carregando} onClick={() => setPagina((p) => p + 1)}>
                  Próxima
                </Button>
              </span>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
