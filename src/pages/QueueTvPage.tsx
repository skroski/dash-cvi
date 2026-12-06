import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Columns2,
  LayoutGrid,
  Lock,
  Maximize,
  Minimize,
  Monitor,
  MonitorPlay,
  PawPrint,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Unlock,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import TvVideo from '@/components/queue/TvVideo';
import { useFilaTv } from '@/hooks/useFilaTv';
import { urlPublicaFila } from '@/hooks/useFilaConfig';
import { desbloquearAudioFila, tocarSinalFila } from '@/lib/filaAudio';
import { estiloMarca } from '@/lib/filaCores';
import type { TvChamada, TvLayout, TvPainel, TvVideoSize } from '@/types/filaConfig';

type ProximoTv = TvPainel['proximos'][number];

const CHAVE_SOM = 'fila_tv_som';
const CHAVE_PRIVACIDADE = 'fila_tv_privacidade';
const CHAVE_LAYOUT = 'fila_tv_layout';
const CHAVE_VIDEO_SIZE = 'fila_tv_video_size';
const CHAVE_VIDEO_MUDO = 'fila_tv_video_mudo';

function lerBooleano(chave: string): boolean | null {
  try {
    const valor = localStorage.getItem(chave);
    return valor === null ? null : valor === 'true';
  } catch {
    return null;
  }
}

function lerTexto<T extends string>(chave: string, validos: readonly T[]): T | null {
  try {
    const valor = localStorage.getItem(chave);
    return valor && (validos as readonly string[]).includes(valor) ? (valor as T) : null;
  } catch {
    return null;
  }
}

function guardarPreferencia(chave: string, valor: string | boolean) {
  try {
    localStorage.setItem(chave, String(valor));
  } catch {
    /* navegador da TV sem armazenamento: vale só até recarregar */
  }
}

function limparPreferencia(chave: string) {
  try {
    localStorage.removeItem(chave);
  } catch {
    /* ignora */
  }
}

function nomeExibido(atual: TvChamada | null, privacidade: boolean): string {
  if (!atual) return 'Aguardando próxima chamada';
  if (privacidade) return `Senha ${atual.senha}`;
  if (atual.pet && atual.tutor) return `${atual.pet} (${atual.tutor})`;
  return atual.pet || atual.tutor || 'Paciente chamado';
}

const rotuloVet = (nome: string) => (/^dra?\.?\s/i.test(nome) ? nome : `Dr(a). ${nome}`);

function BadgePrioridade({ prioridade }: { prioridade?: TvChamada['prioridade'] }) {
  if (prioridade === 'emergencia') {
    return (
      <span className="inline-flex items-center rounded-full border border-rose-400/40 bg-rose-500/20 px-3 py-0.5 text-xs font-bold uppercase tracking-wider text-rose-200">
        Urgência
      </span>
    );
  }
  if (prioridade === 'prioridade') {
    return (
      <span className="inline-flex items-center rounded-full border border-amber-400/40 bg-amber-500/20 px-3 py-0.5 text-xs font-bold uppercase tracking-wider text-amber-200">
        Preferencial
      </span>
    );
  }
  return null;
}

function Marca({ logoUrl, className = 'h-9 w-9' }: { logoUrl: string | null; className?: string }) {
  return logoUrl ? (
    <img src={logoUrl} alt="" className={`${className} shrink-0 rounded-lg object-contain`} />
  ) : (
    <span className={`${className} grid shrink-0 place-items-center rounded-xl bg-fila-600 text-white shadow-md`}>
      <PawPrint className="h-3/5 w-3/5" aria-hidden="true" />
    </span>
  );
}

/** Card principal da chamada atual — adapta escala conforme a largura disponível (1/3, 1/2, 2/3 ou tela cheia). */
function BlocoChamadaCard({
  atual,
  privacidade,
  pulsando,
  escala = 'medio',
  emVidro = false,
  segundosAviso = 12,
}: {
  atual: TvChamada | null;
  privacidade: boolean;
  pulsando: boolean;
  escala?: 'compacto' | 'medio' | 'grande' | 'hero';
  emVidro?: boolean;
  segundosAviso?: number;
}) {
  const tamanhoSenha =
    escala === 'hero'
      ? 'clamp(5.5rem, min(18vw, 34vh), 22rem)'
      : escala === 'grande'
        ? 'clamp(4.5rem, min(11vw, 22vh), 12rem)'
        : escala === 'medio'
          ? 'clamp(3.75rem, min(8.5vw, 18vh), 9.5rem)'
          : 'clamp(3.25rem, min(7vw, 15vh), 7.5rem)';

  const tamanhoNome =
    escala === 'hero'
      ? 'clamp(1.75rem, 3.4vw, 4rem)'
      : escala === 'grande'
        ? 'clamp(1.4rem, 2.4vw, 2.75rem)'
        : escala === 'medio'
          ? 'clamp(1.25rem, 2vw, 2.25rem)'
          : 'clamp(1.1rem, 1.6vw, 1.75rem)';

  const tamanhoSala =
    escala === 'hero'
      ? 'clamp(1.35rem, 2.6vw, 3rem)'
      : escala === 'grande'
        ? 'clamp(1.15rem, 1.8vw, 2rem)'
        : 'clamp(1rem, 1.4vw, 1.5rem)';

  return (
    <section
      key={atual ? `${atual.id}_${atual.chamado_em || ''}` : 'vazio'}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      aria-label="Chamada atual"
      className={`fila-chamada-enter relative flex h-full min-h-0 flex-col items-center justify-center overflow-hidden rounded-2xl border px-5 py-4 text-center transition-colors duration-500 ${
        emVidro
          ? 'border-fila-400/60 bg-slate-950/80 backdrop-blur-2xl'
          : 'border-white/15 bg-gradient-to-b from-slate-900/95 to-slate-950/95 shadow-2xl'
      } ${pulsando ? 'fila-anel-pulso border-amber-400/80' : ''}`}
    >
      <div className="flex flex-wrap items-center justify-center gap-2">
        <span className="inline-flex items-center gap-2 rounded-full border border-fila-400/30 bg-fila-500/15 px-4 py-1 text-xs font-bold uppercase tracking-widest text-fila-300 md:text-sm">
          <Bell className={`h-4 w-4 ${pulsando ? 'animate-bounce text-amber-300' : ''}`} aria-hidden="true" />
          <span>Chamada atual</span>
        </span>
        <BadgePrioridade prioridade={atual?.prioridade} />
      </div>

      <div
        className={`mt-2 font-mono font-black leading-none tabular-nums tracking-tighter transition-transform duration-500 ${
          pulsando ? 'scale-105 text-amber-200' : 'text-white'
        }`}
        style={{ fontSize: tamanhoSenha, textShadow: '0 10px 35px rgb(var(--fila-500) / 0.35)' }}
      >
        {atual?.senha || '— —'}
      </div>

      <p className="mt-2 max-w-full truncate px-2 font-extrabold tracking-tight text-white" style={{ fontSize: tamanhoNome }}>
        {nomeExibido(atual, privacidade)}
      </p>

      {atual ? (
        <div
          className="mt-3 flex max-w-full flex-wrap items-baseline justify-center gap-x-3 gap-y-1 rounded-xl bg-white px-5 py-2 text-slate-950 shadow-lg"
          style={{ fontSize: tamanhoSala }}
        >
          <span className="font-semibold text-slate-600">Dirija-se ao</span>
          <strong className="font-black text-slate-950">{atual.sala || 'Recepção'}</strong>
          {atual.veterinario && !privacidade && (
            <span className="border-l border-slate-300 pl-3 text-[0.78em] font-bold text-slate-700">
              {rotuloVet(atual.veterinario)}
            </span>
          )}
        </div>
      ) : (
        <p className="mt-3 text-sm text-white/65 md:text-base">Por favor, aguarde no saguão. Acompanhe a chamada na tela.</p>
      )}

      {emVidro && (
        <div
          aria-hidden="true"
          className="fila-aviso-barra absolute inset-x-0 bottom-0 h-1.5 bg-gradient-to-r from-fila-400 via-amber-300 to-fila-500"
          style={{ ['--fila-aviso-duracao' as string]: `${segundosAviso}s` }}
        />
      )}
    </section>
  );
}

/** Listas de chamadas recentes e próximos — adapta colunas conforme largura do painel. */
function PainelListas({
  recentes,
  proximos,
  privacidade,
  ladoALado,
  quantidade = 4,
}: {
  recentes: TvChamada[];
  proximos: ProximoTv[];
  privacidade: boolean;
  ladoALado: boolean;
  quantidade?: number;
}) {
  const senhaCls = ladoALado ? 'text-2xl xl:text-3xl' : 'text-xl xl:text-2xl';
  return (
    <div className={`grid gap-3 ${ladoALado ? 'grid-cols-2' : 'grid-cols-1'}`}>
      <section aria-label="Chamadas recentes" className="rounded-2xl border border-white/10 bg-slate-900/90 p-3">
        <h2 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white/70">
          <Monitor className="h-3.5 w-3.5 text-fila-300" aria-hidden="true" />
          Chamadas recentes
        </h2>
        <div className="grid grid-cols-2 gap-2">
          {recentes.slice(0, quantidade).map((item) => (
            <div key={item.id} className="rounded-xl border border-white/10 bg-slate-800/80 px-2.5 py-2 text-center">
              <div className={`font-mono font-black leading-tight tabular-nums text-white ${senhaCls}`}>{item.senha}</div>
              <div className="mt-0.5 truncate text-xs font-semibold text-fila-300">{item.sala || 'Recepção'}</div>
            </div>
          ))}
          {recentes.length === 0 && <div className="col-span-full py-2 text-center text-xs text-white/50">Nenhuma outra chamada</div>}
        </div>
      </section>

      <section aria-label="Próximos a serem atendidos" className="rounded-2xl border border-white/10 bg-slate-900/90 p-3">
        <h2 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white/70">
          <Sparkles className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
          Próximos
        </h2>
        <div className="grid grid-cols-2 gap-2">
          {proximos.slice(0, quantidade).map((item) => (
            <div key={item.id} className="rounded-xl border border-white/10 bg-slate-800/80 px-2.5 py-2 text-center">
              <div className={`font-mono font-black leading-tight tabular-nums text-white/95 ${senhaCls}`}>{item.senha}</div>
              <div className="mt-0.5 truncate text-xs text-white/65">{privacidade ? 'Aguardando' : item.pet || 'Aguardando'}</div>
            </div>
          ))}
          {proximos.length === 0 && <div className="col-span-full py-2 text-center text-xs text-white/50">Nenhum paciente aguardando</div>}
        </div>
      </section>
    </div>
  );
}

/** Coluna de listas grandes no modo "Senha gigante + vídeo". */
function ListasGrandes({
  recentes,
  proximos,
  privacidade,
  amplo,
}: {
  recentes: TvChamada[];
  proximos: ProximoTv[];
  privacidade: boolean;
  amplo: boolean;
}) {
  const senhaGrande = amplo
    ? { fontSize: 'clamp(1.75rem, min(2.8vw, 4.6vh), 3.25rem)' }
    : { fontSize: 'clamp(1.5rem, min(2.4vw, 4vh), 2.75rem)' };

  return (
    <div className={`grid min-h-0 flex-1 gap-3 overflow-hidden ${amplo ? 'grid-cols-2' : 'grid-cols-1'}`}>
      <section aria-label="Chamadas anteriores" className="flex min-h-0 flex-col rounded-2xl border border-white/10 bg-slate-900/90 p-3.5">
        <h2 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white/70">
          <Monitor className="h-3.5 w-3.5 text-fila-300" aria-hidden="true" />
          Chamadas recentes
        </h2>
        <ul className="flex min-h-0 flex-1 flex-col justify-center gap-1.5">
          {recentes.slice(0, 3).map((item, i) => (
            <li
              key={item.id}
              className={`items-baseline justify-between gap-3 rounded-xl border border-white/10 bg-slate-800/80 px-3.5 py-1.5 ${
                i === 2 && !amplo ? 'hidden [@media(min-height:860px)]:flex' : 'flex'
              }`}
            >
              <span className="font-mono font-black leading-tight tabular-nums text-white" style={senhaGrande}>
                {item.senha}
              </span>
              <span className="truncate text-sm font-bold text-fila-300 md:text-base">{item.sala || 'Recepção'}</span>
            </li>
          ))}
          {recentes.length === 0 && <li className="py-2 text-center text-sm text-white/50">Nenhuma outra chamada ainda</li>}
        </ul>
      </section>

      <section aria-label="Próximos a serem atendidos" className="flex min-h-0 flex-col rounded-2xl border border-white/10 bg-slate-900/90 p-3.5">
        <h2 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white/70">
          <Sparkles className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
          Próximos
        </h2>
        <ul className="grid min-h-0 flex-1 grid-cols-2 content-center gap-2">
          {proximos.slice(0, 4).map((item) => (
            <li key={item.id} className="rounded-xl border border-white/10 bg-slate-800/80 px-3 py-1.5 text-center">
              <span className="block font-mono font-black leading-tight tabular-nums text-white" style={senhaGrande}>
                {item.senha}
              </span>
              {!privacidade && item.pet && (
                <span className="hidden truncate text-xs font-semibold text-white/75 [@media(min-height:820px)]:block">{item.pet}</span>
              )}
            </li>
          ))}
          {proximos.length === 0 && <li className="col-span-2 py-2 text-center text-sm text-white/50">Ninguém aguardando agora</li>}
        </ul>
      </section>
    </div>
  );
}

const OPCOES_LAYOUT: Array<{ id: TvLayout; titulo: string; sub: string; Icone: typeof MonitorPlay }> = [
  { id: 'tela_cheia', titulo: 'Vídeo de fundo', sub: 'Tela toda + barra inferior', Icone: MonitorPlay },
  { id: 'lateral', titulo: 'Vídeo + painel', sub: 'Divisão lado a lado', Icone: Columns2 },
  { id: 'video_16_9', titulo: 'Senha gigante', sub: 'Destaque + vídeo', Icone: LayoutGrid },
];

const OPCOES_PROPORCAO: Array<{ id: TvVideoSize; label: string }> = [
  { id: '2_3', label: '2/3 Vídeo' },
  { id: '1_2', label: '1/2 Meio' },
  { id: '1_3', label: '1/3 Vídeo' },
];

export default function QueueTvPage() {
  const { painel, midias, offline, carregando } = useFilaTv();
  const config = painel?.config;
  const logoUrl = useMemo(() => urlPublicaFila(config?.logo_path), [config?.logo_path]);

  // Preferências locais deste aparelho/recepção (sobrepõem o padrão dos Ajustes da fila).
  const [somLocal, setSomLocal] = useState<boolean | null>(() => lerBooleano(CHAVE_SOM));
  const [privacidadeLocal, setPrivacidadeLocal] = useState<boolean | null>(() => lerBooleano(CHAVE_PRIVACIDADE));
  const [layoutLocal, setLayoutLocal] = useState<TvLayout | null>(() => lerTexto(CHAVE_LAYOUT, ['tela_cheia', 'lateral', 'video_16_9'] as const));
  const [videoSizeLocal, setVideoSizeLocal] = useState<TvVideoSize | null>(() => lerTexto(CHAVE_VIDEO_SIZE, ['1_3', '1_2', '2_3'] as const));
  const [videoMudoLocal, setVideoMudoLocal] = useState<boolean | null>(() => lerBooleano(CHAVE_VIDEO_MUDO));

  const somAtivo = somLocal ?? config?.tv_som ?? true;
  const privacidade = !!config?.tv_privacidade || privacidadeLocal === true;
  const layout: TvLayout = layoutLocal ?? config?.tv_layout ?? 'tela_cheia';
  const videoSize: TvVideoSize = videoSizeLocal ?? config?.tv_video_size ?? '2_3';
  const videoMudo = videoMudoLocal ?? config?.tv_video_mudo ?? true;

  const [pulsando, setPulsando] = useState(false);
  const [aviso, setAviso] = useState(false);
  const [precisaToque, setPrecisaToque] = useState(true);
  const [emTelaCheia, setEmTelaCheia] = useState(() => typeof document !== 'undefined' && !!document.fullscreenElement);
  const [ajustesAberto, setAjustesAberto] = useState(false);
  const [barraVisivel, setBarraVisivel] = useState(true);

  const ultimaChamada = useRef<string | null>(null);
  const timerBarra = useRef<number | null>(null);

  const atual = painel?.atual ?? null;
  const recentes = painel?.recentes ?? [];
  const proximos = painel?.proximos ?? [];
  const aguardando = painel?.aguardando ?? 0;

  const temVideo = midias.length > 0;
  const telaCheia = temVideo && layout === 'tela_cheia';
  const lateral = temVideo && layout === 'lateral';
  const compacto = temVideo && layout === 'video_16_9';
  const temOverrideLocal =
    somLocal !== null || privacidadeLocal !== null || layoutLocal !== null || videoSizeLocal !== null || videoMudoLocal !== null;

  useEffect(() => {
    if (config?.nome) document.title = `${config.nome} · Painel de atendimento`;
  }, [config?.nome]);

  // Monitora fullscreen e tecla F / Escape.
  const alternarFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const aoMudarFullscreen = () => setEmTelaCheia(!!document.fullscreenElement);
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') setAjustesAberto(false);
      if ((e.key === 'f' || e.key === 'F') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        alternarFullscreen();
      }
    };
    document.addEventListener('fullscreenchange', aoMudarFullscreen);
    window.addEventListener('keydown', aoTeclar);
    return () => {
      document.removeEventListener('fullscreenchange', aoMudarFullscreen);
      window.removeEventListener('keydown', aoTeclar);
    };
  }, [alternarFullscreen]);

  // Em fullscreen, oculta a barra superior após 4s sem movimento do mouse (reaparece ao mover/tocar).
  const mostrarBarraTemporariamente = useCallback(() => {
    setBarraVisivel(true);
    if (timerBarra.current) window.clearTimeout(timerBarra.current);
    if (emTelaCheia && !ajustesAberto) {
      timerBarra.current = window.setTimeout(() => setBarraVisivel(false), 4000);
    }
  }, [emTelaCheia, ajustesAberto]);

  useEffect(() => {
    mostrarBarraTemporariamente();
    return () => {
      if (timerBarra.current) window.clearTimeout(timerBarra.current);
    };
  }, [mostrarBarraTemporariamente]);

  // Nova chamada: animação, aviso flutuante e sinal sonoro.
  const chaveChamada = atual ? `${atual.id}_${atual.chamado_em || ''}` : '';
  const somRef = useRef(somAtivo);
  somRef.current = somAtivo;
  const segundosAviso = config?.tv_aviso_segundos ?? 12;
  const segundosRef = useRef(segundosAviso);
  segundosRef.current = segundosAviso;

  useEffect(() => {
    if (carregando) return;
    if (ultimaChamada.current === null) {
      ultimaChamada.current = chaveChamada;
      return;
    }
    if (!chaveChamada || ultimaChamada.current === chaveChamada) return;
    ultimaChamada.current = chaveChamada;

    setPulsando(true);
    setAviso(true);
    const t1 = window.setTimeout(() => setPulsando(false), 2600);
    const t2 = window.setTimeout(() => setAviso(false), segundosRef.current * 1000);
    if (somRef.current) tocarSinalFila();
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      setPulsando(false);
      setAviso(false);
    };
  }, [chaveChamada, carregando]);

  const alternarSom = () => {
    desbloquearAudioFila();
    setPrecisaToque(false);
    const proximoValor = !somAtivo;
    setSomLocal(proximoValor);
    guardarPreferencia(CHAVE_SOM, proximoValor);
    if (proximoValor) tocarSinalFila();
  };

  const alternarPrivacidade = () => {
    const proximoValor = !privacidade;
    setPrivacidadeLocal(proximoValor);
    guardarPreferencia(CHAVE_PRIVACIDADE, proximoValor);
  };

  const escolherLayout = (novo: TvLayout) => {
    setLayoutLocal(novo);
    guardarPreferencia(CHAVE_LAYOUT, novo);
  };

  const escolherProporcao = (novo: TvVideoSize) => {
    setVideoSizeLocal(novo);
    guardarPreferencia(CHAVE_VIDEO_SIZE, novo);
  };

  const alternarVideoMudo = () => {
    const proximoValor = !videoMudo;
    setVideoMudoLocal(proximoValor);
    guardarPreferencia(CHAVE_VIDEO_MUDO, proximoValor);
  };

  const restaurarPadrao = () => {
    [CHAVE_SOM, CHAVE_PRIVACIDADE, CHAVE_LAYOUT, CHAVE_VIDEO_SIZE, CHAVE_VIDEO_MUDO].forEach(limparPreferencia);
    setSomLocal(null);
    setPrivacidadeLocal(null);
    setLayoutLocal(null);
    setVideoSizeLocal(null);
    setVideoMudoLocal(null);
  };

  const aoClicarTela = () => {
    desbloquearAudioFila();
    setPrecisaToque(false);
    if (ajustesAberto) setAjustesAberto(false);
  };

  const raiz = estiloMarca(config?.cor_marca ?? '#2294aa');

  if (carregando) {
    return (
      <div style={raiz} className="grid min-h-screen place-items-center bg-slate-950 text-white">
        <div className="flex items-center gap-3 text-white/75">
          {offline ? <WifiOff className="h-5 w-5" aria-hidden="true" /> : <PawPrint className="h-5 w-5 animate-pulse" aria-hidden="true" />}
          <span>{offline ? 'Sem conexão com o servidor da clínica' : 'Carregando painel...'}</span>
        </div>
      </div>
    );
  }

  const controles = (
    <div
      className="relative flex shrink-0 items-center gap-2 whitespace-nowrap"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {precisaToque && (
        <button
          type="button"
          onClick={() => {
            desbloquearAudioFila();
            setPrecisaToque(false);
          }}
          className="hidden animate-pulse items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/15 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-400/25 lg:inline-flex"
        >
          <Volume2 className="h-3.5 w-3.5" />
          Ativar áudio
        </button>
      )}

      <button
        type="button"
        onClick={alternarSom}
        className={`flex min-h-[40px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
          somAtivo ? 'border-fila-400/50 bg-fila-500/20 text-fila-200 hover:bg-fila-500/30' : 'border-white/20 bg-white/10 text-white/70 hover:bg-white/20'
        }`}
        aria-label={somAtivo ? 'Desativar sinal sonoro' : 'Ativar sinal sonoro'}
        title="Sinal sonoro ao chamar"
      >
        {somAtivo ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
        <span className="hidden xl:inline">{somAtivo ? 'Som ativo' : 'Mudo'}</span>
      </button>

      <button
        type="button"
        onClick={alternarPrivacidade}
        disabled={!!config?.tv_privacidade}
        className={`flex min-h-[40px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
          privacidade ? 'border-fila-400/50 bg-fila-500/20 text-fila-200' : 'border-white/20 bg-white/10 text-white/80 hover:bg-white/20'
        } disabled:cursor-not-allowed disabled:opacity-60`}
        title={config?.tv_privacidade ? 'Privacidade ativada nos Ajustes da fila' : 'Alternar exibição de nomes'}
      >
        {privacidade ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
        <span className="hidden xl:inline">{privacidade ? 'Só senha' : 'Nomes'}</span>
      </button>

      <button
        type="button"
        onClick={() => setAjustesAberto((v) => !v)}
        aria-expanded={ajustesAberto}
        className={`flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
          ajustesAberto ? 'border-fila-400 bg-fila-500 text-white' : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
        }`}
        title="Opções de exibição da recepção"
      >
        <SlidersHorizontal className="h-4 w-4" />
        <span className="hidden sm:inline">Opções</span>
      </button>

      <button
        type="button"
        onClick={alternarFullscreen}
        className="flex min-h-[40px] items-center gap-1.5 rounded-full border border-fila-400/50 bg-fila-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-lg transition hover:bg-fila-500"
        aria-label={emTelaCheia ? 'Sair da tela cheia' : 'Deixar em tela cheia'}
        title={emTelaCheia ? 'Sair da tela cheia (F)' : 'Tela cheia (F)'}
      >
        {emTelaCheia ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
        <span className="hidden sm:inline">{emTelaCheia ? 'Sair' : 'Tela cheia'}</span>
      </button>

      {ajustesAberto && (
        <div
          role="dialog"
          aria-label="Opções do painel da recepção"
          className="absolute right-0 top-12 z-50 w-[330px] rounded-2xl border border-white/15 bg-slate-950/95 p-4 text-left text-white shadow-2xl backdrop-blur-2xl sm:w-[370px]"
        >
          <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2.5">
            <div>
              <h2 className="text-sm font-bold text-white">Controle da Recepção</h2>
              <p className="text-[11px] text-white/60">Salvo neste aparelho para exibição na TV</p>
            </div>
            <button
              type="button"
              onClick={() => setAjustesAberto(false)}
              className="grid h-8 w-8 place-items-center rounded-lg text-white/60 transition hover:bg-white/10 hover:text-white"
              aria-label="Fechar opções"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-4">
            <div>
              <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-white/60">Modo de apresentação</p>
              <div className="grid grid-cols-3 gap-2">
                {OPCOES_LAYOUT.map(({ id, titulo, sub, Icone }) => {
                  const ativo = layout === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      disabled={!temVideo}
                      onClick={() => escolherLayout(id)}
                      className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition ${
                        ativo ? 'border-fila-400 bg-fila-500/20 text-white' : 'border-white/10 bg-white/5 text-white/80 hover:bg-white/10'
                      } disabled:cursor-not-allowed disabled:opacity-45`}
                    >
                      <Icone className={`mb-1.5 h-4 w-4 ${ativo ? 'text-fila-300' : 'text-white/60'}`} />
                      <span className="text-xs font-bold leading-tight">{titulo}</span>
                      <span className="mt-0.5 text-[10px] leading-tight text-white/55">{sub}</span>
                    </button>
                  );
                })}
              </div>
              {!temVideo && (
                <p className="mt-2 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                  Nenhum vídeo ativo na playlist. Envie vídeos em Ajustes da fila para liberar os modos com vídeo.
                </p>
              )}
            </div>

            {temVideo && layout !== 'tela_cheia' && (
              <div>
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-white/60">Proporção do vídeo</p>
                <div className="grid grid-cols-3 gap-2">
                  {OPCOES_PROPORCAO.map((op) => (
                    <button
                      key={op.id}
                      type="button"
                      onClick={() => escolherProporcao(op.id)}
                      className={`rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
                        videoSize === op.id
                          ? 'border-fila-400 bg-fila-500/20 text-white'
                          : 'border-white/10 bg-white/5 text-white/75 hover:bg-white/10'
                      }`}
                    >
                      {op.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2 border-t border-white/10 pt-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-white/60">Áudio e tela</p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={alternarVideoMudo}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    !videoMudo ? 'border-fila-400/50 bg-fila-500/20 text-fila-200' : 'border-white/10 bg-white/5 text-white/75 hover:bg-white/10'
                  }`}
                >
                  {videoMudo ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                  {videoMudo ? 'Vídeo mudo' : 'Vídeo c/ som'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    desbloquearAudioFila();
                    setPrecisaToque(false);
                    tocarSinalFila();
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-white/85 transition hover:bg-white/10"
                >
                  <Bell className="h-3.5 w-3.5 text-fila-300" />
                  Testar sinal
                </button>
              </div>
              <button
                type="button"
                onClick={alternarFullscreen}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-fila-600 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-fila-500"
              >
                {emTelaCheia ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
                {emTelaCheia ? 'Sair da tela cheia (F)' : 'Ativar tela cheia agora (F)'}
              </button>
            </div>

            <div className="flex items-center justify-between border-t border-white/10 pt-2.5 text-[11px] text-white/55">
              <span>2 cliques na tela = Tela cheia</span>
              {temOverrideLocal && (
                <button
                  type="button"
                  onClick={restaurarPadrao}
                  className="inline-flex items-center gap-1 font-semibold text-fila-300 hover:text-fila-200"
                >
                  <RotateCcw className="h-3 w-3" />
                  Padrão
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  const titulo = (
    <div className="flex min-w-0 items-center gap-3">
      <Marca logoUrl={logoUrl} />
      <h1 className="flex min-w-0 items-center gap-2.5 text-lg font-black tracking-tight text-white md:text-xl">
        <span className="truncate">{config?.nome}</span>
        {config?.subtitulo && (
          <span className="hidden whitespace-nowrap rounded-full border border-fila-400/30 bg-fila-500/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-fila-200 xl:inline-flex">
            {config.subtitulo}
          </span>
        )}
      </h1>
    </div>
  );

  const faixaOffline = offline ? (
    <div role="alert" className="absolute inset-x-0 top-0 z-50 flex items-center justify-center gap-2 bg-red-600 px-4 py-1.5 text-sm font-semibold text-white">
      <WifiOff className="h-4 w-4" aria-hidden="true" />
      Sem conexão com o servidor da clínica. Tentando reconectar...
    </div>
  ) : null;

  // ---------- Layout 1 (Padrão): Vídeo de fundo em tela cheia + HUD broadcast + aviso flutuante ----------
  if (telaCheia) {
    return (
      <div
        style={raiz}
        onClick={aoClicarTela}
        onDoubleClick={alternarFullscreen}
        onMouseMove={mostrarBarraTemporariamente}
        onTouchStart={mostrarBarraTemporariamente}
        className="fixed inset-0 select-none overflow-hidden bg-black text-white"
      >
        {faixaOffline}
        <TvVideo playlist={midias} muted={videoMudo} duck={aviso} className="absolute inset-0 h-full w-full" fit="cover" />

        {/* Topo flutuante — auto-oculta em tela cheia quando ocioso */}
        <header
          className={`absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-4 bg-gradient-to-b from-black/80 via-black/40 to-transparent px-5 py-4 transition-opacity duration-300 ${
            barraVisivel ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
        >
          {titulo}
          {controles}
        </header>

        {/* Barra permanente (HUD broadcast) na base sobre o vídeo */}
        <footer className="absolute inset-x-3 bottom-3 z-20 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/15 bg-slate-950/80 px-5 py-3 shadow-2xl backdrop-blur-xl md:inset-x-5 md:bottom-4">
          <div className="flex min-w-0 flex-1 items-center gap-4 md:gap-5">
            <div className="flex shrink-0 items-center gap-3 rounded-xl border border-fila-400/40 bg-fila-500/20 px-4 py-2">
              <Bell className={`h-5 w-5 text-fila-300 ${pulsando ? 'animate-bounce' : ''}`} aria-hidden="true" />
              <span className="font-mono text-4xl font-black leading-none tabular-nums text-white md:text-6xl">
                {atual?.senha || '— —'}
              </span>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-fila-300">Chamada atual</span>
                <BadgePrioridade prioridade={atual?.prioridade} />
              </div>
              <div className="truncate text-lg font-extrabold text-white md:text-2xl">{nomeExibido(atual, privacidade)}</div>
              {atual && (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-sm md:text-base">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-0.5 font-extrabold text-slate-950">
                    {atual.sala || 'Recepção'}
                  </span>
                  {atual.veterinario && !privacidade && (
                    <span className="truncate font-semibold text-white/80">{rotuloVet(atual.veterinario)}</span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="hidden items-center gap-4 lg:flex">
            {recentes.length > 0 && (
              <div className="border-l border-white/15 pl-4">
                <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-white/55">Recentes</span>
                <div className="flex items-center gap-1.5">
                  {recentes.slice(0, 2).map((r) => (
                    <div key={r.id} className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-center">
                      <span className="block font-mono text-lg font-bold leading-tight tabular-nums text-white">{r.senha}</span>
                      <span className="block max-w-[90px] truncate text-[10px] font-medium text-fila-300">{r.sala || 'Recepção'}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border-l border-white/15 pl-4">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-white/55">Próximos</span>
                {aguardando > 0 && (
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold tabular-nums text-white/80">
                    {aguardando} na fila
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {proximos.slice(0, 4).map((p) => (
                  <span key={p.id} className="rounded-lg border border-white/10 bg-white/10 px-2.5 py-1.5 font-mono text-lg font-bold tabular-nums text-white">
                    {p.senha}
                  </span>
                ))}
                {proximos.length === 0 && <span className="text-xs text-white/50">Sem fila</span>}
              </div>
            </div>
          </div>
        </footer>

        {/* Aviso flutuante de nova chamada (mantém o vídeo visível ao redor) */}
        {aviso && atual && (
          <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/45 p-6 md:p-12">
            <div className="w-full max-w-4xl">
              <BlocoChamadaCard
                atual={atual}
                privacidade={privacidade}
                pulsando={pulsando}
                escala="hero"
                emVidro
                segundosAviso={segundosAviso}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---------- Layout 2: Vídeo à esquerda + Painel à direita (2/3, 1/2, 1/3) ----------
  if (lateral) {
    const colunasLateral =
      videoSize === '1_3'
        ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]'
        : videoSize === '1_2'
          ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'
          : 'lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]';

    const escalaCard = videoSize === '1_3' ? 'grande' : videoSize === '1_2' ? 'medio' : 'compacto';
    const listasLadoALado = videoSize !== '2_3';

    return (
      <div
        style={raiz}
        onClick={aoClicarTela}
        onDoubleClick={alternarFullscreen}
        onMouseMove={mostrarBarraTemporariamente}
        className="relative flex h-screen select-none flex-col gap-3 overflow-hidden bg-slate-950 p-3 text-white"
      >
        {faixaOffline}
        <header className="flex shrink-0 items-center justify-between gap-4 rounded-2xl border border-white/10 bg-slate-900/90 px-4 py-2.5">
          {titulo}
          {controles}
        </header>

        <div className={`grid min-h-0 flex-1 grid-cols-1 gap-3 ${colunasLateral}`}>
          <div className="relative min-h-0 overflow-hidden rounded-2xl border border-white/10 bg-black shadow-2xl">
            <TvVideo playlist={midias} muted={videoMudo} duck={pulsando} className="h-full w-full" fit="contain" />
          </div>

          <div className="flex min-h-0 flex-col gap-3 overflow-hidden">
            <div className="min-h-0 flex-1">
              <BlocoChamadaCard atual={atual} privacidade={privacidade} pulsando={pulsando} escala={escalaCard} />
            </div>
            <div className="shrink-0">
              <PainelListas
                recentes={recentes}
                proximos={proximos}
                privacidade={privacidade}
                ladoALado={listasLadoALado}
                quantidade={videoSize === '1_3' ? 4 : 2}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------- Layout 3: Senha gigante + vídeo proporcional (1/3, 1/2, 2/3) ----------
  if (compacto) {
    const colunasCompacto =
      videoSize === '1_3'
        ? 'lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'
        : videoSize === '1_2'
          ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'
          : 'lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]';

    const escalaDestaque = videoSize === '1_3' ? 'hero' : videoSize === '1_2' ? 'grande' : 'compacto';
    const alturaMaxVideo = videoSize === '1_3' ? 'max-h-[34vh]' : videoSize === '1_2' ? 'max-h-[44vh]' : 'max-h-[52vh]';

    return (
      <div
        style={raiz}
        onClick={aoClicarTela}
        onDoubleClick={alternarFullscreen}
        className="relative flex min-h-screen select-none flex-col gap-3 bg-slate-950 p-3 text-white lg:h-screen lg:overflow-hidden"
      >
        {faixaOffline}
        <header className="flex shrink-0 items-center justify-between gap-4 rounded-2xl border border-white/10 bg-slate-900/90 px-4 py-2.5">
          {titulo}
          {controles}
        </header>

        <div className={`grid min-h-0 flex-1 grid-cols-1 gap-3 ${colunasCompacto}`}>
          <div className="min-h-0">
            <BlocoChamadaCard atual={atual} privacidade={privacidade} pulsando={pulsando} escala={escalaDestaque} />
          </div>

          <div className="flex min-h-0 flex-col gap-3">
            <div className={`aspect-video w-full shrink-0 overflow-hidden rounded-2xl border border-white/10 bg-black shadow-2xl ${alturaMaxVideo}`}>
              <TvVideo playlist={midias} muted={videoMudo} duck={pulsando} className="h-full w-full" fit="contain" />
            </div>
            <ListasGrandes recentes={recentes} proximos={proximos} privacidade={privacidade} amplo={videoSize === '2_3'} />
          </div>
        </div>
      </div>
    );
  }

  // ---------- Sem vídeos ativos: chamada em destaque absoluto sem espaços vazios ----------
  return (
    <div
      style={raiz}
      onClick={aoClicarTela}
      onDoubleClick={alternarFullscreen}
      className="relative flex h-screen select-none flex-col gap-3 overflow-hidden bg-slate-950 p-3 text-white md:p-4"
    >
      {faixaOffline}
      <header className="flex shrink-0 items-center justify-between gap-4 rounded-2xl border border-white/10 bg-slate-900/90 px-4 py-2.5">
        {titulo}
        {controles}
      </header>
      <main className="min-h-0 flex-1">
        <BlocoChamadaCard atual={atual} privacidade={privacidade} pulsando={pulsando} escala="hero" />
      </main>
      <footer className="shrink-0">
        <PainelListas recentes={recentes} proximos={proximos} privacidade={privacidade} ladoALado quantidade={4} />
      </footer>
    </div>
  );
}
