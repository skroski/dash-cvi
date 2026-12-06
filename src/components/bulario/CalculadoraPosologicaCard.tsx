import React, { useState, useMemo } from 'react';
import {
  RegraBulario,
  EspeciePaciente,
  calcularPosologia,
  detectarRiscoMdr1PorRaca,
  formatarNumeroPtBr,
  ROTULO_CONDICAO_ALIMENTAR,
  ROTULO_VIA,
} from '@/lib/bularioMotor';
import {
  Calculator,
  AlertTriangle,
  ShieldAlert,
  CheckCircle2,
  Copy,
  Check,
  Info,
  Sparkles,
} from 'lucide-react';

interface CalculadoraPosologicaCardProps {
  regra?: RegraBulario | null;
  bulario?: RegraBulario[];
  especieInicial?: EspeciePaciente;
  pesoInicial?: number;
  racaInicial?: string;
  onCopiarTexto?: (texto: string) => void;
}

export const CalculadoraPosologicaCard: React.FC<CalculadoraPosologicaCardProps> = ({
  regra,
  bulario = [],
  especieInicial = 'canina',
  pesoInicial = 10,
  racaInicial = '',
  onCopiarTexto,
}) => {
  const [especie, setEspecie] = useState<EspeciePaciente>(especieInicial);
  const [pesoKg, setPesoKg] = useState<number>(pesoInicial);
  const [raca, setRaca] = useState<string>(racaInicial);
  const [mutacaoMdr1, setMutacaoMdr1] = useState<boolean>(false);
  const [doseCustomMgKg, setDoseCustomMgKg] = useState<string>('');
  const [frequenciaCustomHoras, setFrequenciaCustomHoras] = useState<string>('');
  const [duracaoCustomDias, setDuracaoCustomDias] = useState<string>('');
  const [copiado, setCopiado] = useState<boolean>(false);

  // Risco MDR1 detectado por raça
  const riscoMdr1Detectado = useMemo(() => {
    return detectarRiscoMdr1PorRaca(especie, raca);
  }, [especie, raca]);

  // Se raça possui risco, sinaliza automaticamente
  const temMdr1Efetivo = mutacaoMdr1 || riscoMdr1Detectado;

  // Cálculo reativo
  const resultado = useMemo(() => {
    if (!regra) return null;

    const doseFinal = doseCustomMgKg !== '' ? Number(doseCustomMgKg) : regra.dose_padrao_mg_kg;
    const freqFinal = frequenciaCustomHoras !== '' ? Number(frequenciaCustomHoras) : regra.frequencia_horas_padrao;
    const duracaoFinal = duracaoCustomDias !== '' ? Number(duracaoCustomDias) : regra.duracao_dias_padrao;

    return calcularPosologia(
      {
        paciente: {
          especie,
          raca,
          peso_kg: pesoKg,
          mutacao_mdr1: temMdr1Efetivo,
        },
        slug_ou_termo: regra.slug,
        dose_mg_kg: isNaN(doseFinal) ? regra.dose_padrao_mg_kg : doseFinal,
        frequencia_horas: isNaN(freqFinal) ? regra.frequencia_horas_padrao : freqFinal,
        duracao_dias: isNaN(duracaoFinal) ? regra.duracao_dias_padrao : duracaoFinal,
      },
      bulario.length > 0 ? bulario : undefined
    );
  }, [regra, especie, pesoKg, raca, temMdr1Efetivo, doseCustomMgKg, frequenciaCustomHoras, duracaoCustomDias, bulario]);

  if (!regra) {
    return (
      <div className="bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-8 text-center text-slate-500">
        <Calculator className="w-10 h-10 mx-auto text-slate-400 mb-2" />
        <p className="font-medium text-slate-700 dark:text-slate-300">Nenhum fármaco selecionado</p>
        <p className="text-sm mt-1">Selecione um medicamento no bulário para abrir o cálculo de dose e posologia.</p>
      </div>
    );
  }

  const copiarInstrucoes = () => {
    if (!resultado) return;
    const texto = `*${resultado.nome_comercial}* (${resultado.principio_ativo})\n` +
      `Posologia: ${resultado.quantidade_por_tomada} por via oral a cada ${resultado.frequencia_horas}h por ${resultado.duracao_dias} dias.\n` +
      `Orientação: ${resultado.orientacoes}\n` +
      `Memória de cálculo: ${resultado.memoria_calculo}`;

    navigator.clipboard.writeText(texto);
    setCopiado(true);
    if (onCopiarTexto) onCopiarTexto(texto);
    setTimeout(() => setCopiado(false), 2500);
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden">
      {/* Cabeçalho do Card */}
      <div className="p-4 bg-gradient-to-r from-teal-50 to-blue-50 dark:from-slate-800 dark:to-slate-800/80 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-teal-600 text-white shadow-sm">
            <Calculator className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              {regra.principio_ativo}
              <span className="text-xs px-2 py-0.5 rounded-full bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 font-normal">
                {ROTULO_VIA[regra.icone_via] || regra.icone_via}
              </span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Ref: {regra.nome_comercial_sugerido} • Faixa: {regra.dose_min_mg_kg} a {regra.dose_max_mg_kg} mg/kg
            </p>
          </div>
        </div>

        <button
          onClick={copiarInstrucoes}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 shadow-xs transition"
          title="Copiar texto da posologia"
        >
          {copiado ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          {copiado ? 'Copiado!' : 'Copiar Posologia'}
        </button>
      </div>

      <div className="p-4 space-y-4">
        {/* Parâmetros do Paciente */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* Espécie */}
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Espécie
            </label>
            <div className="grid grid-cols-3 gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg text-xs">
              {(['canina', 'felina', 'silvestre'] as EspeciePaciente[]).map((esp) => (
                <button
                  key={esp}
                  type="button"
                  onClick={() => setEspecie(esp)}
                  className={`py-1 rounded font-medium capitalize transition ${
                    especie === esp
                      ? 'bg-white dark:bg-slate-700 text-teal-700 dark:text-teal-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  {esp === 'canina' ? 'Cão' : esp === 'felina' ? 'Gato' : 'Silvestre'}
                </button>
              ))}
            </div>
          </div>

          {/* Peso (kg) */}
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Peso do Paciente (kg)
            </label>
            <div className="relative">
              <input
                type="number"
                step="0.1"
                min="0.1"
                max="120"
                value={pesoKg}
                onChange={(e) => setPesoKg(Math.max(0.1, parseFloat(e.target.value) || 0.1))}
                className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500"
              />
              <span className="absolute right-3 top-1.5 text-xs text-slate-400">kg</span>
            </div>
          </div>

          {/* Raça (detecção MDR1) */}
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1 flex items-center justify-between">
              <span>Raça (opcional)</span>
              {riscoMdr1Detectado && (
                <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                  MDR1 Suspeito
                </span>
              )}
            </label>
            <input
              type="text"
              placeholder="Ex: Collie, SRD, Persa..."
              value={raca}
              onChange={(e) => setRaca(e.target.value)}
              className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500"
            />
          </div>
        </div>

        {/* Checkbox gene MDR1 */}
        {especie === 'canina' && (
          <div className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              id="check-mdr1"
              checked={temMdr1Efetivo}
              onChange={(e) => setMutacaoMdr1(e.target.checked)}
              className="rounded text-teal-600 focus:ring-teal-500 border-slate-300 dark:border-slate-700"
            />
            <label htmlFor="check-mdr1" className="text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
              Sensibilidade ou Mutação no Gene MDR1 (ABCB1) declarada
              {riscoMdr1Detectado && ' (detectado automaticamente pela raça)'}
            </label>
          </div>
        )}

        {/* Parâmetros Posológicos Ajustáveis */}
        <div className="p-3 bg-slate-50 dark:bg-slate-800/40 rounded-lg border border-slate-200 dark:border-slate-700/60 grid grid-cols-3 gap-2">
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
              Dose (mg/kg)
            </label>
            <input
              type="number"
              step="0.1"
              placeholder={String(regra.dose_padrao_mg_kg)}
              value={doseCustomMgKg}
              onChange={(e) => setDoseCustomMgKg(e.target.value)}
              className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
              Intervalo (horas)
            </label>
            <input
              type="number"
              placeholder={String(regra.frequencia_horas_padrao)}
              value={frequenciaCustomHoras}
              onChange={(e) => setFrequenciaCustomHoras(e.target.value)}
              className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
              Duração (dias)
            </label>
            <input
              type="number"
              placeholder={String(regra.duracao_dias_padrao)}
              value={duracaoCustomDias}
              onChange={(e) => setDuracaoCustomDias(e.target.value)}
              className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
            />
          </div>
        </div>

        {/* Alertas de Segurança (Hard Rules) */}
        {resultado && resultado.alertas.length > 0 && (
          <div className="space-y-2">
            {resultado.alertas.map((alerta) => (
              <div
                key={alerta.id}
                className={`p-3 rounded-lg border flex items-start gap-2.5 text-xs ${
                  alerta.cor === 'vermelho'
                    ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-200'
                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-200'
                }`}
              >
                {alerta.cor === 'vermelho' ? (
                  <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-semibold">{alerta.titulo}</p>
                  <p className="mt-0.5 leading-relaxed">{alerta.mensagem}</p>
                  {alerta.bloqueia_emissao && (
                    <span className="inline-block mt-1 font-bold text-[10px] tracking-wide uppercase px-2 py-0.5 rounded bg-red-200 dark:bg-red-900 text-red-900 dark:text-red-100">
                      Bloqueio de Segurança Ativo
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Resultado Posológico Calculado */}
        {resultado && (
          <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-teal-600" />
                Prescrição Sugerida
              </span>
              <span
                className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                  resultado.eh_seguro
                    ? 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300'
                    : 'bg-red-100 dark:bg-red-900/60 text-red-800 dark:text-red-300'
                }`}
              >
                {resultado.eh_seguro ? 'Dose Segura' : 'Atenção aos Alertas'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div className="p-3 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700/80">
                <p className="text-xs text-slate-500 dark:text-slate-400">Apresentação Selecionada</p>
                <p className="font-bold text-slate-900 dark:text-white mt-0.5">{resultado.nome_comercial}</p>
                <p className="text-xs text-teal-700 dark:text-teal-400 mt-1 font-medium capitalize">
                  Forma: {resultado.apresentacao_escolhida}
                </p>
              </div>

              <div className="p-3 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700/80">
                <p className="text-xs text-slate-500 dark:text-slate-400">Quantidade por Tomada</p>
                <p className="text-lg font-extrabold text-teal-600 dark:text-teal-400 mt-0.5">
                  {resultado.quantidade_por_tomada}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  A cada {resultado.frequencia_horas} horas ({resultado.tomadas_por_dia}x ao dia) por {resultado.duracao_dias} dias
                </p>
              </div>
            </div>

            {/* Memória de Cálculo e Alimento */}
            <div className="text-xs space-y-1.5 pt-1 border-t border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300">
              <p>
                <strong className="text-slate-700 dark:text-slate-200">Cálculo:</strong> {resultado.memoria_calculo}
              </p>
              <p>
                <strong className="text-slate-700 dark:text-slate-200">Alimentação:</strong>{' '}
                {ROTULO_CONDICAO_ALIMENTAR[regra.condicao_alimentar] || regra.condicao_alimentar}
              </p>
              <p>
                <strong className="text-slate-700 dark:text-slate-200">Orientação ao Tutor:</strong>{' '}
                {resultado.orientacoes}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

