import React, { useState } from 'react';
import { RegraBulario, EspeciePaciente, ROTULO_CONDICAO_ALIMENTAR, ROTULO_VIA } from '@/lib/bularioMotor';
import { CalculadoraPosologicaCard } from './CalculadoraPosologicaCard';
import {
  X,
  Pill,
  AlertTriangle,
  ShieldAlert,
  Info,
  CheckCircle2,
  ExternalLink,
  Layers,
  Clock,
  Calendar,
} from 'lucide-react';

interface BularioModalProps {
  regra: RegraBulario | null;
  bulario?: RegraBulario[];
  aberto: boolean;
  onFechar: () => void;
  especieInicial?: EspeciePaciente;
  pesoInicial?: number;
}

export const BularioModal: React.FC<BularioModalProps> = ({
  regra,
  bulario = [],
  aberto,
  onFechar,
  especieInicial = 'canina',
  pesoInicial = 10,
}) => {
  const [abaAtiva, setAbaAtiva] = useState<'detalhes' | 'calculadora'>('calculadora');

  if (!aberto || !regra) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="relative w-full max-w-3xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90vh] flex flex-col overflow-hidden">
        {/* Cabeçalho */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between bg-slate-50 dark:bg-slate-800/50">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-teal-600 text-white shadow-md">
              <Pill className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  {regra.principio_ativo}
                </h2>
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 font-medium">
                  {ROTULO_VIA[regra.icone_via] || regra.icone_via}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Nome Comercial: <strong className="text-slate-700 dark:text-slate-300">{regra.nome_comercial_sugerido}</strong> • Classe: <span className="font-mono">{regra.classe_terapeutica}</span>
              </p>
            </div>
          </div>

          <button
            onClick={onFechar}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Abas */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5">
          <button
            onClick={() => setAbaAtiva('calculadora')}
            className={`py-3 px-4 text-xs font-semibold border-b-2 transition ${
              abaAtiva === 'calculadora'
                ? 'border-teal-600 text-teal-600 dark:text-teal-400'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            Calculadora Posológica & Hard Rules
          </button>
          <button
            onClick={() => setAbaAtiva('detalhes')}
            className={`py-3 px-4 text-xs font-semibold border-b-2 transition ${
              abaAtiva === 'detalhes'
                ? 'border-teal-600 text-teal-600 dark:text-teal-400'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            Ficha Técnica & Apresentações ({regra.apresentacoes.length})
          </button>
        </div>

        {/* Conteúdo rolável */}
        <div className="p-5 overflow-y-auto space-y-4">
          {abaAtiva === 'calculadora' ? (
            <CalculadoraPosologicaCard
              regra={regra}
              bulario={bulario}
              especieInicial={especieInicial}
              pesoInicial={pesoInicial}
            />
          ) : (
            <div className="space-y-4 text-sm">
              {/* Espécies Permitidas e Contraindicadas */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/40">
                  <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" /> Espécies Permitidas
                  </p>
                  <p className="mt-1 text-xs text-emerald-900 dark:text-emerald-200 capitalize font-medium">
                    {regra.especies_permitidas.join(', ') || 'Todas sob avaliação'}
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/40">
                  <p className="text-xs font-semibold text-red-800 dark:text-red-300 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4" /> Contraindicações Absolutas
                  </p>
                  <p className="mt-1 text-xs text-red-900 dark:text-red-200 capitalize font-medium">
                    {regra.especies_contraindicadas.length > 0
                      ? regra.especies_contraindicadas.join(', ')
                      : 'Nenhuma espécie estritamente proibida'}
                  </p>
                  {regra.motivo_contraindicacao_especie && (
                    <p className="mt-1 text-[11px] text-red-700 dark:text-red-300">
                      {regra.motivo_contraindicacao_especie}
                    </p>
                  )}
                </div>
              </div>

              {/* Parâmetros Padrão */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Dose Padrão</p>
                  <p className="font-bold text-slate-800 dark:text-slate-100 mt-0.5">{regra.dose_padrao_mg_kg} mg/kg</p>
                </div>
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Faixa Segura</p>
                  <p className="font-bold text-slate-800 dark:text-slate-100 mt-0.5">{regra.dose_min_mg_kg} a {regra.dose_max_mg_kg} mg/kg</p>
                </div>
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Intervalo</p>
                  <p className="font-bold text-slate-800 dark:text-slate-100 mt-0.5">A cada {regra.frequencia_horas_padrao}h</p>
                </div>
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Condição</p>
                  <p className="font-bold text-slate-800 dark:text-slate-100 mt-0.5">{ROTULO_CONDICAO_ALIMENTAR[regra.condicao_alimentar]}</p>
                </div>
              </div>

              {/* Apresentações Comerciais Cadastradas */}
              <div>
                <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-teal-600" />
                  Apresentações Disponíveis
                </h4>
                <div className="space-y-2">
                  {regra.apresentacoes.map((ap, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 flex items-center justify-between text-xs"
                    >
                      <div>
                        <p className="font-semibold text-slate-800 dark:text-slate-200">{ap.rotulo}</p>
                        <p className="text-slate-500 text-[11px] capitalize mt-0.5">
                          Forma: {ap.forma} {ap.concentracao_mg ? `• ${ap.concentracao_mg} mg` : ''}{' '}
                          {ap.concentracao_mg_ml ? `• ${ap.concentracao_mg_ml} mg/mL` : ''}
                        </p>
                      </div>
                      {ap.divisivel && (
                        <span className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-900/50 text-blue-800 dark:text-blue-300 text-[10px] font-medium">
                          Bissulcado / Divisível
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Orientações ao Tutor */}
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 text-xs">
                <p className="font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <Info className="w-4 h-4" /> Orientação Padrão ao Tutor
                </p>
                <p className="mt-1 text-amber-900 dark:text-amber-200 leading-relaxed">
                  {regra.orientacoes_padrao}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Rodapé */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex justify-end">
          <button
            onClick={onFechar}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 transition"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};

