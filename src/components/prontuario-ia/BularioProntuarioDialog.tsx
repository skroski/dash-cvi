import React, { useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import {
  Search,
  Pill,
  AlertTriangle,
  ExternalLink,
  PlusCircle,
  Clock,
  Calendar,
  Utensils,
  Sparkles,
  ShieldAlert,
  Loader2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';

export type EspecieBulario = 'canina' | 'felina' | 'silvestre';
export type CondicaoAlimentarBulario = 'com_alimento' | 'jejum' | 'livre' | 'uso_externo';

export interface ApresentacaoBulario {
  rotulo: string;
  forma: string;
  concentracao_mg?: number;
  concentracao_mg_ml?: number;
  concentracao_mg_gota?: number;
  divisivel?: boolean;
}

export interface RegraBularioLocal {
  slug: string;
  principio_ativo: string;
  nome_comercial_sugerido: string;
  classe_terapeutica: string;
  tipo_padrao: 'industrializado' | 'manipulado';
  icone_via: string;
  especies_permitidas: EspecieBulario[];
  especies_contraindicadas: EspecieBulario[];
  motivo_contraindicacao_especie?: string | null;
  risco_mdr1: boolean;
  mensagem_mdr1?: string | null;
  dose_padrao_mg_kg: number;
  dose_min_mg_kg: number;
  dose_max_mg_kg: number;
  dose_felina_max_mg_kg?: number | null;
  frequencia_horas_padrao: number;
  duracao_dias_padrao: number;
  condicao_alimentar: CondicaoAlimentarBulario;
  apresentacoes: ApresentacaoBulario[];
  orientacoes_padrao: string;
  palavras_chave: string[];
}

export interface PacienteContextoBulario {
  nome: string;
  especie: EspecieBulario;
  raca?: string | null;
  peso_kg?: number | null;
  tutor_nome?: string | null;
  tutor_telefone?: string | null;
  veterinario?: string | null;
}

interface BularioProntuarioDialogProps {
  aberto: boolean;
  onOpenChange: (aberto: boolean) => void;
  paciente: PacienteContextoBulario;
  onInserirNoProntuario: (textoPosologia: string) => void;
}

const ROTULO_CONDICAO_ALIMENTAR: Record<CondicaoAlimentarBulario, string> = {
  com_alimento: 'Com alimento',
  jejum: 'Em jejum (30 min antes)',
  livre: 'Com ou sem alimento',
  uso_externo: 'Uso tópico / externo',
};

const RACAS_SENSIVEIS_MDR1 = [
  'collie',
  'rough collie',
  'smooth collie',
  'border collie',
  'pastor de shetland',
  'sheltie',
  'australian shepherd',
  'pastor australiano',
  'old english sheepdog',
  'bobtail',
  'whippet',
  'silken windhound',
  'pastor branco suico',
  'pastor alemão branco',
];

function detectarRiscoMdr1PorRaca(especie: EspecieBulario, raca?: string | null): boolean {
  if (especie !== 'canina' || !raca) return false;
  const racaLimpa = raca.toLowerCase().trim();
  return RACAS_SENSIVEIS_MDR1.some((padrao) => racaLimpa.includes(padrao));
}

function sanearRegraBulario(regra: RegraBularioLocal): RegraBularioLocal {
  const permitidas = Array.isArray(regra.especies_permitidas) ? regra.especies_permitidas : ['canina', 'felina'];
  const contraindicadas = Array.isArray(regra.especies_contraindicadas) ? regra.especies_contraindicadas : [];
  const temMotivo = Boolean(regra.motivo_contraindicacao_especie && regra.motivo_contraindicacao_especie.trim());
  if (contraindicadas.length === 0 || temMotivo) return regra;
  const saneadas = contraindicadas.filter((esp) => !permitidas.includes(esp));
  return saneadas.length === contraindicadas.length ? regra : { ...regra, especies_contraindicadas: saneadas };
}

function formatarNumero(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
}

function formatarFracaoComprimido(razao: number): { texto: string; erroRelativo: number } {
  const opcoes = [
    { val: 0.25, texto: '1/4 comprimido' },
    { val: 0.5, texto: '1/2 comprimido' },
    { val: 0.75, texto: '3/4 comprimido' },
    { val: 1, texto: '1 comprimido' },
    { val: 1.5, texto: '1 e 1/2 comprimido' },
    { val: 2, texto: '2 comprimidos' },
    { val: 2.5, texto: '2 e 1/2 comprimidos' },
    { val: 3, texto: '3 comprimidos' },
  ];
  let melhor = opcoes[0];
  let menorErro = Math.abs(razao - melhor.val) / Math.max(0.01, razao);
  for (const op of opcoes) {
    const err = Math.abs(razao - op.val) / Math.max(0.01, razao);
    if (err < menorErro) {
      menorErro = err;
      melhor = op;
    }
  }
  return { texto: melhor.texto, erroRelativo: menorErro };
}

function calcularDoseBulario(
  regra: RegraBularioLocal,
  pesoKgBruto: number,
  especie: EspecieBulario,
  doseMgKgOverride?: number | null
): {
  nome_comercial_sugerido: string;
  principio_ativo: string;
  dose_calculada_mg: number;
  quantidade_por_tomada: string;
  memoria_calculo: string;
} {
  const pesoKg = Math.max(0.05, Number(pesoKgBruto) || 1);
  let doseMgKg = doseMgKgOverride ?? regra.dose_padrao_mg_kg;
  if (
    doseMgKgOverride == null &&
    especie === 'felina' &&
    regra.dose_felina_max_mg_kg != null &&
    regra.dose_felina_max_mg_kg > 0 &&
    doseMgKg > regra.dose_felina_max_mg_kg
  ) {
    doseMgKg = regra.dose_felina_max_mg_kg;
  }

  const doseCalculadaMg = Math.round(doseMgKg * pesoKg * 100) / 100;
  let nomeComercial = regra.nome_comercial_sugerido || regra.principio_ativo;
  let quantidadePorTomada = `${formatarNumero(doseCalculadaMg)} mg`;

  const aps = Array.isArray(regra.apresentacoes) ? regra.apresentacoes : [];
  const apGotasOto = aps.find((a) => a.forma === 'gotas_otologicas');
  const apPipeta = aps.find((a) => a.forma === 'pipeta_topica');
  const apGotas = aps.find((a) => a.forma === 'gotas' && a.concentracao_mg_gota);
  const apComps = aps.filter((a) => a.forma === 'comprimido' && a.concentracao_mg);
  const apSusp = aps.find((a) => a.forma === 'suspensao_ml' && a.concentracao_mg_ml);

  if (apGotasOto) {
    nomeComercial = apGotasOto.rotulo;
    quantidadePorTomada = pesoKg < 15 ? '4 gotas em cada orelha afetada' : '8 gotas em cada orelha afetada';
  } else if (apPipeta) {
    nomeComercial = apPipeta.rotulo;
    quantidadePorTomada = `1 pipeta (${formatarNumero(pesoKg)} kg)`;
  } else if (apGotas && apGotas.concentracao_mg_gota) {
    nomeComercial = apGotas.rotulo;
    const gotas = Math.max(1, Math.round(doseCalculadaMg / apGotas.concentracao_mg_gota));
    quantidadePorTomada = `${gotas} ${gotas === 1 ? 'gota' : 'gotas'} (${formatarNumero(doseCalculadaMg)} mg)`;
  } else if (apComps.length > 0) {
    let melhorComp = apComps[0];
    let melhorFracao = formatarFracaoComprimido(doseCalculadaMg / (melhorComp.concentracao_mg || 1));
    let melhorScore = Number.POSITIVE_INFINITY;
    for (const comp of apComps) {
      const conc = comp.concentracao_mg || 1;
      const razao = doseCalculadaMg / conc;
      const fracao = formatarFracaoComprimido(razao);
      const penalidade = razao < 0.35 ? 0.6 : razao > 1.6 ? 0.35 * razao : 0;
      const score = fracao.erroRelativo + penalidade;
      if (score < melhorScore) {
        melhorScore = score;
        melhorComp = comp;
        melhorFracao = fracao;
      }
    }
    nomeComercial = melhorComp.rotulo;
    quantidadePorTomada = `${melhorFracao.texto} de ${melhorComp.rotulo}`;
  } else if (apSusp && apSusp.concentracao_mg_ml) {
    nomeComercial = apSusp.rotulo;
    const ml = Math.max(0.1, Math.round((doseCalculadaMg / apSusp.concentracao_mg_ml) * 10) / 10);
    quantidadePorTomada = `${formatarNumero(ml)} mL`;
  }

  return {
    nome_comercial_sugerido: nomeComercial,
    principio_ativo: regra.principio_ativo,
    dose_calculada_mg: doseCalculadaMg,
    quantidade_por_tomada: quantidadePorTomada,
    memoria_calculo: `${formatarNumero(doseMgKg)} mg/kg × ${formatarNumero(pesoKg)} kg = ${formatarNumero(doseCalculadaMg)} mg`,
  };
}

const BULARIO_CONTINGENCIA: RegraBularioLocal[] = [
  {
    slug: 'amoxicilina-clavulanato',
    principio_ativo: 'Amoxicilina + Clavulanato de Potássio',
    nome_comercial_sugerido: 'Synulox 250 mg',
    classe_terapeutica: 'antibiotico_betalactamico',
    tipo_padrao: 'industrializado',
    icone_via: 'oral',
    especies_permitidas: ['canina', 'felina'],
    especies_contraindicadas: ['silvestre'],
    motivo_contraindicacao_especie: 'Risco severo de disbiose e enterotoxemia fatal em pequenos mamíferos herbívoros.',
    risco_mdr1: false,
    dose_padrao_mg_kg: 12.5,
    dose_min_mg_kg: 12.5,
    dose_max_mg_kg: 25,
    frequencia_horas_padrao: 12,
    duracao_dias_padrao: 10,
    condicao_alimentar: 'com_alimento',
    apresentacoes: [
      { rotulo: 'Synulox 50 mg', forma: 'comprimido', concentracao_mg: 50, divisivel: true },
      { rotulo: 'Synulox 250 mg', forma: 'comprimido', concentracao_mg: 250, divisivel: true },
      { rotulo: 'Synulox 500 mg', forma: 'comprimido', concentracao_mg: 500, divisivel: true },
    ],
    orientacoes_padrao: 'Administrar logo após as refeições para evitar desconforto gástrico.',
    palavras_chave: ['infeccao', 'amoxicilina', 'synulox'],
  },
  {
    slug: 'dipirona',
    principio_ativo: 'Dipirona Sódica',
    nome_comercial_sugerido: 'Dipirona Gotas 500 mg/mL',
    classe_terapeutica: 'analgesico_antipiretico',
    tipo_padrao: 'industrializado',
    icone_via: 'oral',
    especies_permitidas: ['canina', 'felina'],
    especies_contraindicadas: [],
    risco_mdr1: false,
    dose_padrao_mg_kg: 25,
    dose_min_mg_kg: 12.5,
    dose_max_mg_kg: 25,
    dose_felina_max_mg_kg: 12.5,
    frequencia_horas_padrao: 8,
    duracao_dias_padrao: 3,
    condicao_alimentar: 'livre',
    apresentacoes: [{ rotulo: 'Dipirona Gotas 500 mg/mL', forma: 'gotas', concentracao_mg_gota: 25 }],
    orientacoes_padrao: 'Pode causar salivação passageira em gatos devido ao sabor amargo.',
    palavras_chave: ['dor', 'febre', 'dipirona'],
  },
  {
    slug: 'meloxicam',
    principio_ativo: 'Meloxicam',
    nome_comercial_sugerido: 'Maxicam 0,5 mg',
    classe_terapeutica: 'aine',
    tipo_padrao: 'industrializado',
    icone_via: 'oral',
    especies_permitidas: ['canina', 'felina'],
    especies_contraindicadas: [],
    risco_mdr1: false,
    dose_padrao_mg_kg: 0.1,
    dose_min_mg_kg: 0.05,
    dose_max_mg_kg: 0.2,
    dose_felina_max_mg_kg: 0.05,
    frequencia_horas_padrao: 24,
    duracao_dias_padrao: 4,
    condicao_alimentar: 'com_alimento',
    apresentacoes: [
      { rotulo: 'Maxicam 0,5 mg', forma: 'comprimido', concentracao_mg: 0.5, divisivel: true },
      { rotulo: 'Maxicam 2,0 mg', forma: 'comprimido', concentracao_mg: 2, divisivel: true },
    ],
    orientacoes_padrao: 'Administrar sempre após alimentação; suspender se houver vômito ou diarreia.',
    palavras_chave: ['inflamacao', 'dor', 'aine', 'meloxicam', 'maxicam'],
  },
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as unknown as { from: (t: string) => any };

export function BularioProntuarioDialog({
  aberto,
  onOpenChange,
  paciente,
  onInserirNoProntuario,
}: BularioProntuarioDialogProps) {
  const navigate = useNavigate();
  const [medicamentos, setMedicamentos] = useState<RegraBularioLocal[]>(BULARIO_CONTINGENCIA);
  const [carregando, setCarregando] = useState(false);
  const [usandoContingencia, setUsandoContingencia] = useState(false);
  const [busca, setBusca] = useState('');
  const [classeFiltro, setClasseFiltro] = useState<string>('todas');
  const [itemSelecionado, setItemSelecionado] = useState<RegraBularioLocal | null>(null);
  const [frequenciaHoras, setFrequenciaHoras] = useState<number>(12);
  const [duracaoDias, setDuracaoDias] = useState<number>(7);

  useEffect(() => {
    if (!aberto) return;
    let ativo = true;
    setCarregando(true);
    db.from('receituario_bulario')
      .select('*')
      .eq('ativo', true)
      .order('principio_ativo', { ascending: true })
      .then(({ data, error }: { data: Record<string, unknown>[] | null; error: { message?: string } | null }) => {
        if (!ativo) return;
        if (error || !Array.isArray(data) || data.length === 0) {
          setMedicamentos(BULARIO_CONTINGENCIA);
          setUsandoContingencia(true);
          return;
        }
        setUsandoContingencia(false);
        setMedicamentos(
          data.map((r) =>
            sanearRegraBulario({
              slug: String(r.slug || ''),
              principio_ativo: String(r.principio_ativo || ''),
              nome_comercial_sugerido: String(r.nome_comercial_sugerido || r.principio_ativo || ''),
              classe_terapeutica: String(r.classe_terapeutica || 'geral'),
              tipo_padrao: r.tipo_padrao === 'manipulado' ? 'manipulado' : 'industrializado',
              icone_via: String(r.icone_via || 'oral'),
              especies_permitidas: Array.isArray(r.especies_permitidas)
                ? (r.especies_permitidas as EspecieBulario[])
                : ['canina', 'felina'],
              especies_contraindicadas: Array.isArray(r.especies_contraindicadas)
                ? (r.especies_contraindicadas as EspecieBulario[])
                : [],
              motivo_contraindicacao_especie: (r.motivo_contraindicacao_especie as string) ?? null,
              risco_mdr1: Boolean(r.risco_mdr1),
              mensagem_mdr1: (r.mensagem_mdr1 as string) ?? null,
              dose_padrao_mg_kg: Number(r.dose_padrao_mg_kg) || 10,
              dose_min_mg_kg: Number(r.dose_min_mg_kg) || 1,
              dose_max_mg_kg: Number(r.dose_max_mg_kg) || 25,
              dose_felina_max_mg_kg: r.dose_felina_max_mg_kg != null ? Number(r.dose_felina_max_mg_kg) : null,
              frequencia_horas_padrao: Number(r.frequencia_horas_padrao) || 12,
              duracao_dias_padrao: Number(r.duracao_dias_padrao) || 7,
              condicao_alimentar: (r.condicao_alimentar as CondicaoAlimentarBulario) || 'com_alimento',
              apresentacoes: Array.isArray(r.apresentacoes) ? (r.apresentacoes as ApresentacaoBulario[]) : [],
              orientacoes_padrao: String(r.orientacoes_padrao || ''),
              palavras_chave: Array.isArray(r.palavras_chave) ? (r.palavras_chave as string[]) : [],
            })
          )
        );
      })
      .finally(() => {
        if (ativo) setCarregando(false);
      });
    return () => {
      ativo = false;
    };
  }, [aberto]);

  const pesoEfetivo = paciente.peso_kg && paciente.peso_kg > 0 ? paciente.peso_kg : 10;
  const pesoAferido = Boolean(paciente.peso_kg && paciente.peso_kg > 0);
  const temRiscoMdr1 = useMemo(
    () => detectarRiscoMdr1PorRaca(paciente.especie, paciente.raca),
    [paciente.especie, paciente.raca]
  );

  const classesDisponiveis = useMemo(() => {
    const set = new Set<string>();
    medicamentos.forEach((m) => {
      if (m.classe_terapeutica) set.add(m.classe_terapeutica);
    });
    return Array.from(set).sort();
  }, [medicamentos]);

  const farmacosFiltrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return medicamentos.filter((med) => {
      if (classeFiltro !== 'todas' && med.classe_terapeutica !== classeFiltro) return false;
      if (!q) return true;
      return (
        med.principio_ativo.toLowerCase().includes(q) ||
        med.nome_comercial_sugerido.toLowerCase().includes(q) ||
        med.classe_terapeutica.toLowerCase().includes(q) ||
        med.palavras_chave.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [medicamentos, busca, classeFiltro]);

  const selecionarFarmaco = (med: RegraBularioLocal) => {
    setItemSelecionado(med);
    setFrequenciaHoras(med.frequencia_horas_padrao);
    setDuracaoDias(med.duracao_dias_padrao);
  };

  const calculoPosologico = useMemo(() => {
    if (!itemSelecionado) return null;
    return calcularDoseBulario(itemSelecionado, pesoEfetivo, paciente.especie);
  }, [itemSelecionado, pesoEfetivo, paciente.especie]);

  const contraindicado = Boolean(
    itemSelecionado && itemSelecionado.especies_contraindicadas.includes(paciente.especie)
  );
  const alertaMdr1 = Boolean(itemSelecionado && itemSelecionado.risco_mdr1 && temRiscoMdr1);

  const handleInserirProntuario = () => {
    if (!itemSelecionado || !calculoPosologico) return;
    const viaTexto = itemSelecionado.icone_via.toUpperCase();
    const condicao = ROTULO_CONDICAO_ALIMENTAR[itemSelecionado.condicao_alimentar] || 'com alimento';
    const pesoTexto = pesoAferido ? ` (Dose para ${pesoEfetivo} kg)` : ' (Aferir peso para conferência)';
    const linhaFormatada =
      `• ${calculoPosologico.nome_comercial_sugerido} (${calculoPosologico.principio_ativo}): ` +
      `${calculoPosologico.quantidade_por_tomada} por via ${viaTexto} ` +
      `a cada ${frequenciaHoras}h por ${duracaoDias} dias, ${condicao}. ` +
      `[${calculoPosologico.memoria_calculo}]${pesoTexto}`;

    onInserirNoProntuario(linhaFormatada);
    toast.success(`${calculoPosologico.nome_comercial_sugerido} inserido no prontuário!`);
    onOpenChange(false);
  };

  const handleAbrirNoReceituario = () => {
    const params = new URLSearchParams();
    if (paciente.nome) params.set('pet', paciente.nome);
    if (paciente.tutor_nome) params.set('tutor', paciente.tutor_nome);
    if (paciente.tutor_telefone) params.set('telefone', paciente.tutor_telefone);
    if (paciente.especie) params.set('especie', paciente.especie);
    if (paciente.raca) params.set('raca', paciente.raca);
    if (pesoAferido && paciente.peso_kg) params.set('peso', String(paciente.peso_kg));
    if (paciente.veterinario) params.set('vet', paciente.veterinario);
    onOpenChange(false);
    navigate(`/receituario?${params.toString()}`);
  };

  return (
    <Dialog open={aberto} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="p-5 pb-3 border-b bg-muted/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-lg bg-primary/10 text-primary">
                <Pill className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-lg font-bold flex items-center gap-2">
                  Bulário Clínico Veterinário
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Consulta terapêutica, cálculo posológico e inserção direta no prontuário.
                </DialogDescription>
              </div>
            </div>

            <div className="flex items-center gap-2 bg-background border px-3 py-1.5 rounded-md text-xs">
              <span className="font-semibold text-foreground">{paciente.nome || 'Paciente'}</span>
              <span className="text-muted-foreground">·</span>
              <Badge variant="outline" className="text-[10px] capitalize">
                {paciente.especie}
              </Badge>
              {paciente.raca ? <span className="text-muted-foreground text-[11px]">({paciente.raca})</span> : null}
              <span className="text-muted-foreground">·</span>
              <Badge variant={pesoAferido ? 'secondary' : 'destructive'} className="text-[10px]">
                {pesoAferido ? `${paciente.peso_kg} kg` : 'Peso não aferido (est. 10 kg)'}
              </Badge>
            </div>
          </div>
        </DialogHeader>

        <div className="grid grid-cols-1 md:grid-cols-12 flex-1 min-h-0 overflow-hidden divide-y md:divide-y-0 md:divide-x">
          <div className="md:col-span-5 flex flex-col min-h-0 overflow-hidden bg-card p-4 space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Buscar fármaco, princípio ou sintoma..."
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                className="pl-9 h-9 text-xs"
              />
            </div>

            <div className="flex gap-1 overflow-x-auto pb-1 text-xs">
              <Button
                variant={classeFiltro === 'todas' ? 'default' : 'outline'}
                size="sm"
                className="h-6 text-[10px] px-2 rounded-full shrink-0"
                onClick={() => setClasseFiltro('todas')}
              >
                Todas ({medicamentos.length})
              </Button>
              {classesDisponiveis.map((cls) => (
                <Button
                  key={cls}
                  variant={classeFiltro === cls ? 'default' : 'outline'}
                  size="sm"
                  className="h-6 text-[10px] px-2 rounded-full shrink-0 capitalize"
                  onClick={() => setClasseFiltro(cls)}
                >
                  {cls.replace(/_/g, ' ')}
                </Button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto pr-1 space-y-1.5">
              {carregando ? (
                <div className="flex items-center justify-center py-8 text-xs text-muted-foreground gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> Carregando bulário...
                </div>
              ) : null}
              {farmacosFiltrados.map((med) => {
                const isSelected = itemSelecionado?.slug === med.slug;
                const isContra = med.especies_contraindicadas.includes(paciente.especie);
                const isMdr = med.risco_mdr1 && temRiscoMdr1;

                return (
                  <button
                    key={med.slug}
                    type="button"
                    onClick={() => selecionarFarmaco(med)}
                    className={`w-full text-left p-2.5 rounded-lg border transition-all ${
                      isSelected
                        ? 'border-primary bg-primary/5 ring-1 ring-primary'
                        : 'border-border hover:bg-muted/50 bg-background'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-foreground truncate">{med.nome_comercial_sugerido}</p>
                        <p className="text-[11px] text-muted-foreground truncate">{med.principio_ativo}</p>
                      </div>
                      <Badge variant="outline" className="text-[9px] uppercase tracking-wider shrink-0">
                        {med.icone_via}
                      </Badge>
                    </div>

                    <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                      <span className="text-[10px] text-muted-foreground font-mono">
                        {med.dose_padrao_mg_kg} mg/kg
                      </span>
                      {isContra && (
                        <Badge variant="destructive" className="text-[9px] py-0 px-1 gap-1">
                          <ShieldAlert className="h-2.5 w-2.5" /> Tóxico {paciente.especie}
                        </Badge>
                      )}
                      {isMdr && (
                        <Badge className="text-[9px] py-0 px-1 bg-amber-600 text-white gap-1">
                          <AlertTriangle className="h-2.5 w-2.5" /> Risco MDR1
                        </Badge>
                      )}
                    </div>
                  </button>
                );
              })}

              {!carregando && farmacosFiltrados.length === 0 && (
                <div className="text-center py-10 text-muted-foreground text-xs">
                  Nenhum medicamento encontrado para "{busca}".
                </div>
              )}
            </div>
          </div>

          <div className="md:col-span-7 flex flex-col min-h-0 overflow-hidden bg-muted/10 p-5 space-y-4">
            {itemSelecionado && calculoPosologico ? (
              <div className="flex-1 overflow-y-auto pr-2 space-y-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-bold text-foreground">{itemSelecionado.nome_comercial_sugerido}</h3>
                    <Badge variant="secondary" className="text-[10px] capitalize">
                      {itemSelecionado.classe_terapeutica.replace(/_/g, ' ')}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground font-medium">
                    Princípio: {itemSelecionado.principio_ativo}
                  </p>
                </div>

                {contraindicado && (
                  <div className="p-3 bg-destructive/10 border border-destructive/30 rounded-lg flex gap-2 text-destructive text-xs">
                    <ShieldAlert className="h-5 w-5 shrink-0" />
                    <div>
                      <p className="font-bold">CONTRAINDICAÇÃO SEVERA PARA A ESPÉCIE</p>
                      <p className="text-[11px] mt-0.5">
                        {itemSelecionado.motivo_contraindicacao_especie ||
                          'Este fármaco apresenta alto risco de toxicidade para a espécie deste paciente.'}
                      </p>
                    </div>
                  </div>
                )}

                {alertaMdr1 && (
                  <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg flex gap-2 text-amber-700 dark:text-amber-400 text-xs">
                    <AlertTriangle className="h-5 w-5 shrink-0" />
                    <div>
                      <p className="font-bold">ALERTA GENÉTICO MDR1</p>
                      <p className="text-[11px] mt-0.5">
                        {itemSelecionado.mensagem_mdr1 ||
                          'A raça deste paciente possui alta incidência de mutação no gene ABCB1/MDR1.'}
                      </p>
                    </div>
                  </div>
                )}

                <Card className="border-primary/20 bg-primary/5 shadow-none">
                  <CardContent className="p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-primary flex items-center gap-1.5">
                        <Sparkles className="h-4 w-4" /> Posologia Recomendada
                      </span>
                      <span className="text-[11px] text-muted-foreground font-medium">
                        Base: {pesoEfetivo} kg ({paciente.especie})
                      </span>
                    </div>

                    <div className="p-2.5 bg-background rounded-md border space-y-1">
                      <div className="flex items-baseline justify-between">
                        <span className="text-xs text-muted-foreground">Dose calculada:</span>
                        <span className="text-sm font-bold text-foreground">
                          {calculoPosologico.dose_calculada_mg} mg
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between">
                        <span className="text-xs text-muted-foreground">Apresentação / Tomada:</span>
                        <span className="text-sm font-bold text-primary">
                          {calculoPosologico.quantidade_por_tomada}
                        </span>
                      </div>
                      <div className="text-[10px] text-muted-foreground font-mono pt-1 border-t">
                        {calculoPosologico.memoria_calculo}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div>
                        <Label className="text-[10px] text-muted-foreground flex items-center gap-1">
                          <Clock className="h-3 w-3" /> Intervalo
                        </Label>
                        <div className="flex gap-1 mt-1">
                          {[8, 12, 24].map((h) => (
                            <Button
                              key={h}
                              type="button"
                              variant={frequenciaHoras === h ? 'default' : 'outline'}
                              size="sm"
                              className="h-6 text-[10px] px-2 flex-1"
                              onClick={() => setFrequenciaHoras(h)}
                            >
                              {h}h
                            </Button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <Label className="text-[10px] text-muted-foreground flex items-center gap-1">
                          <Calendar className="h-3 w-3" /> Duração (dias)
                        </Label>
                        <div className="flex gap-1 mt-1">
                          {[3, 5, 7, 10, 14].map((d) => (
                            <Button
                              key={d}
                              type="button"
                              variant={duracaoDias === d ? 'default' : 'outline'}
                              size="sm"
                              className="h-6 text-[10px] px-1.5 flex-1"
                              onClick={() => setDuracaoDias(d)}
                            >
                              {d}d
                            </Button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center gap-2 p-2 bg-muted/40 rounded-md">
                    <Utensils className="h-4 w-4 text-muted-foreground shrink-0" />
                    <span className="font-medium">
                      {ROTULO_CONDICAO_ALIMENTAR[itemSelecionado.condicao_alimentar] || 'Com alimento'}
                    </span>
                  </div>

                  {itemSelecionado.orientacoes_padrao ? (
                    <div className="p-2.5 bg-muted/40 rounded-md space-y-1">
                      <p className="font-semibold text-foreground text-[11px]">Orientações ao Tutor:</p>
                      <p className="text-muted-foreground text-xs leading-relaxed">
                        {itemSelecionado.orientacoes_padrao}
                      </p>
                    </div>
                  ) : null}

                  {itemSelecionado.apresentacoes.length > 0 && (
                    <div className="space-y-1">
                      <p className="font-semibold text-foreground text-[11px]">Apresentações Disponíveis:</p>
                      <div className="flex flex-wrap gap-1">
                        {itemSelecionado.apresentacoes.map((ap, idx) => (
                          <Badge key={idx} variant="outline" className="text-[10px] py-0.5">
                            {ap.rotulo}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-center p-6 text-muted-foreground">
                <Pill className="h-10 w-10 stroke-1 mb-2 text-muted-foreground/60" />
                <p className="text-sm font-semibold text-foreground">Selecione um medicamento</p>
                <p className="text-xs max-w-xs mt-1">
                  Selecione qualquer fármaco da lista à esquerda para conferir a dose calculada e alertas de segurança.
                </p>
              </div>
            )}

            {itemSelecionado && (
              <div className="pt-3 border-t flex flex-col sm:flex-row items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full sm:w-auto text-xs gap-1.5"
                  onClick={handleAbrirNoReceituario}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Abrir no Receituário Oficial
                </Button>

                <Button
                  type="button"
                  size="sm"
                  className="w-full sm:w-auto text-xs font-bold gap-1.5"
                  disabled={contraindicado}
                  onClick={handleInserirProntuario}
                >
                  <PlusCircle className="h-4 w-4" />
                  Inserir no Prontuário
                </Button>
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="px-5 py-2.5 border-t bg-muted/20 flex justify-between items-center sm:justify-between">
          <p className="text-[11px] text-muted-foreground">
            {medicamentos.length} medicamentos no bulário
            {usandoContingencia ? ' (catálogo básico; instale o Receituário/Bulário para catálogo completo)' : ''}.
          </p>
          <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
