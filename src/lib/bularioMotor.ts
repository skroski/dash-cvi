/**
 * Motor Posológico e Bulário Veterinário Determinístico com Validação de Hard Rules
 * (Módulo Bulário Veterinário - Suporte a Caninos, Felinos e Silvestres).
 *
 * Funções puras sem dependência externa, compatíveis com navegador, Node.js e Deno.
 */

export type EspeciePaciente = 'canina' | 'felina' | 'silvestre';
export type ViaAdministracao = 'oral' | 'topica' | 'otica' | 'oftalmica' | 'injetavel' | 'inalatoria';
export type CondicaoAlimentar = 'com_alimento' | 'jejum' | 'livre' | 'uso_externo';
export type NivelAlertaSeguranca = 'baixo' | 'medio' | 'alto' | 'critico';
export type CorSemanticaAlerta = 'verde' | 'amarelo' | 'vermelho';

export interface ApresentacaoComercial {
  rotulo: string;
  forma: 'comprimido' | 'suspensao_ml' | 'gotas' | 'gotas_otologicas' | 'pipeta_topica' | 'manipulado';
  concentracao_mg?: number;
  concentracao_mg_ml?: number;
  concentracao_mg_gota?: number;
  divisivel?: boolean;
}

export interface RegraBulario {
  slug: string;
  principio_ativo: string;
  nome_comercial_sugerido: string;
  classe_terapeutica: string;
  tipo_padrao: 'industrializado' | 'manipulado';
  icone_via: ViaAdministracao;
  especies_permitidas: EspeciePaciente[];
  especies_contraindicadas: EspeciePaciente[];
  motivo_contraindicacao_especie?: string | null;
  risco_mdr1: boolean;
  mensagem_mdr1?: string | null;
  dose_padrao_mg_kg: number;
  dose_min_mg_kg: number;
  dose_max_mg_kg: number;
  dose_toxica_mg_kg?: number | null;
  dose_felina_max_mg_kg?: number | null;
  alerta_felino_especifico?: string | null;
  frequencia_horas_padrao: number;
  duracao_dias_padrao: number;
  condicao_alimentar: CondicaoAlimentar;
  apresentacoes: ApresentacaoComercial[];
  interacoes_classes: string[];
  orientacoes_padrao: string;
  palavras_chave: string[];
}

export interface PacienteContextoBasico {
  nome?: string;
  especie: EspeciePaciente;
  raca?: string | null;
  peso_kg: number;
  mutacao_mdr1?: boolean;
  comorbidades?: string[];
  alergias?: string[];
}

export interface AlertaValidacaoBulario {
  id: string;
  nivel: NivelAlertaSeguranca;
  cor: CorSemanticaAlerta;
  categoria: 'especie_toxica' | 'mdr1' | 'sobredose' | 'subdose' | 'interacao' | 'comorbidade' | 'cautela_especie';
  titulo: string;
  mensagem: string;
  bloqueia_emissao?: boolean;
}

export interface CalculoPosologiaParams {
  paciente: PacienteContextoBasico;
  slug_ou_termo: string;
  dose_mg_kg?: number;
  frequencia_horas?: number;
  duracao_dias?: number;
}

export interface ResultadoCalculoPosologia {
  regra?: RegraBulario;
  principio_ativo: string;
  nome_comercial: string;
  dose_mg_kg: number;
  peso_kg: number;
  dose_calculada_mg: number;
  apresentacao_escolhida: string;
  quantidade_por_tomada: string;
  frequencia_horas: number;
  tomadas_por_dia: number;
  duracao_dias: number;
  orientacoes: string;
  memoria_calculo: string;
  alertas: AlertaValidacaoBulario[];
  eh_seguro: boolean;
}

export const ROTULO_CONDICAO_ALIMENTAR: Record<CondicaoAlimentar, string> = {
  com_alimento: 'Com alimento',
  jejum: 'Em jejum (30 min antes)',
  livre: 'Com ou sem alimento',
  uso_externo: 'Uso tópico / externo',
};

export const ROTULO_VIA: Record<ViaAdministracao, string> = {
  oral: 'Uso Oral',
  topica: 'Uso Tópico',
  otica: 'Uso Otológico',
  oftalmica: 'Uso Oftálmico',
  injetavel: 'Uso Injetável',
  inalatoria: 'Uso Inalatório',
};

export const RACAS_SENSIVEIS_MDR1 = [
  'collie',
  'rough collie',
  'smooth collie',
  'border collie',
  'shetland',
  'pastor de shetland',
  'sheltie',
  'pastor australiano',
  'australian shepherd',
  'mini american shepherd',
  'old english sheepdog',
  'bobtail',
  'whippet',
  'pastor branco',
  'pastor branco suíço',
  'pastor branco suico',
  'silken windhound',
  'mcnab',
];

/** Detecta automaticamente se a raça informada possui predisposição à mutação no gene MDR1 (ABCB1). */
export function detectarRiscoMdr1PorRaca(especie: EspeciePaciente, raca?: string | null): boolean {
  if (especie !== 'canina' || !raca) return false;
  const racaLimpa = raca.toLowerCase().trim();
  return RACAS_SENSIVEIS_MDR1.some((padrao) => racaLimpa.includes(padrao));
}


export const BULARIO_PADRAO: RegraBulario[] = [
  {
    slug: 'amoxicilina-clavulanato',
    principio_ativo: 'Amoxicilina + Clavulanato de Potássio',
    nome_comercial_sugerido: 'Synulox 250 mg',
    classe_terapeutica: 'antibiotico_betalactamico',
    tipo_padrao: 'industrializado',
    icone_via: 'oral',
    especies_permitidas: ['canina', 'felina'],
    especies_contraindicadas: ['silvestre'],
    motivo_contraindicacao_especie:
      'Risco severo de disbiose e enterotoxemia fatal em pequenos mamíferos herbívoros (coelhos, roedores).',
    risco_mdr1: false,
    dose_padrao_mg_kg: 12.5,
    dose_min_mg_kg: 12.5,
    dose_max_mg_kg: 25.0,
    dose_toxica_mg_kg: 50.0,
    frequencia_horas_padrao: 12,
    duracao_dias_padrao: 10,
    condicao_alimentar: 'com_alimento',
    apresentacoes: [
      { rotulo: 'Synulox 50 mg', forma: 'comprimido', concentracao_mg: 50, divisivel: true },
      { rotulo: 'Synulox 250 mg', forma: 'comprimido', concentracao_mg: 250, divisivel: true },
      { rotulo: 'Synulox 500 mg', forma: 'comprimido', concentracao_mg: 500, divisivel: true },
      { rotulo: 'Synulox Suspensão 50 mg/mL', forma: 'suspensao_ml', concentracao_mg_ml: 50 },
    ],
    interacoes_classes: [],
    comorbidades_cautela: ['alergia_penicilina'],
    orientacoes_padrao: 'Administrar logo após as refeições para evitar desconforto gástrico.',
    palavras_chave: ['infecção', 'infeccao', 'piodermite', 'abscesso', 'ferida', 'mordedura', 'amoxicilina', 'clavulanato', 'synulox'],
  },
  {
    slug: 'cefalexina',
    principio_ativo: 'Cefalexina Monoidratada',
    nome_comercial_sugerido: 'Rilexine 300 mg',
    classe_terapeutica: 'antibiotico_cefalosporina',
    tipo_padrao: 'industrializado',
    icone_via: 'oral',
    especies_permitidas: ['canina', 'felina'],
    especies_contraindicadas: ['silvestre'],
    motivo_contraindicacao_especie:
      'Contraindicado por via oral em coelhos e roedores devido ao risco de enterotoxemia por Clostridium.',
    risco_mdr1: false,
    dose_padrao_mg_kg: 25.0,
    dose_min_mg_kg: 15.0,
    dose_max_mg_kg: 30.0,
    dose_toxica_mg_kg: 60.0,
    frequencia_horas_padrao: 12,
    duracao_dias_padrao: 14,
    condicao_alimentar: 'com_alimento',
    apresentacoes: [
      { rotulo: 'Rilexine 75 mg', forma: 'comprimido', concentracao_mg: 75, divisivel: true },
      { rotulo: 'Rilexine 300 mg', forma: 'comprimido', concentracao_mg: 300, divisivel: true },
      { rotulo: 'Rilexine 600 mg', forma: 'comprimido', concentracao_mg: 600, divisivel: true },
    ],
    interacoes_classes: [],
    comorbidades_cautela: ['insuficiencia_renal', 'alergia_penicilina'],
    orientacoes_padrao: 'Oferecer junto com alimento para reduzir náuseas e melhorar a tolerância digestiva.',
    palavras_chave: ['piodermite', 'pele', 'foliculite', 'cefalexina', 'rilexine'],
  },
  {
    slug: 'doxiciclina',
    principio_ativo: 'Hiclato de Doxiciclina',
    nome_comercial_sugerido: 'Doxitrat 80 mg',
    classe_terapeutica: 'antibiotico_tetraciclina',
    tipo_padrao: 'industrializado',
    icone_via: 'oral',
    especies_permitidas: ['canina', 'felina'],
    especies_contraindicadas: [],
    risco_mdr1: false,
    dose_padrao_mg_kg: 5.0,
    dose_min_mg_kg: 5.0,
    dose_max_mg_kg: 10.0,
    dose_toxica_mg_kg: 25.0,
    dose_felina_max_mg_kg: 10.0,
    alerta_felino_especifico:
      'Em felinos, administrar SEMPRE seguido de 3 a 5 mL de água ou alimento úmido para prevenir esofagite e estenose esofágica.',
    frequencia_horas_padrao: 12,
    duracao_dias_padrao: 21,
    condicao_alimentar: 'com_alimento',
    apresentacoes: [
      { rotulo: 'Doxitrat 80 mg', forma: 'comprimido', concentracao_mg: 80, divisivel: true },
      { rotulo: 'Doxitrat 200 mg', forma: 'comprimido', concentracao_mg: 200, divisivel: true },
    ],
    interacoes_classes: ['antiacido'],
    comorbidades_cautela: ['gestante', 'filhote', 'insuficiencia_hepatica'],
    orientacoes_padrao: 'Administrar junto com refeição. Não oferecer junto com laticínios ou suplementos de cálcio/ferro.',
    palavras_chave: ['erliquiose', 'carrapato', 'hemoparasitose', 'micoplasma', 'tosse', 'doxiciclina', 'doxitrat'],
  },
  {
    slug: 'enrofloxacino',
    principio_ativo: 'Enrofloxacino',
    nome_comercial_sugerido: 'Baytril Flavour 50 mg',
    classe_terapeutica: 'antibiotico_fluoroquinolona',
    tipo_padrao: 'industrializado',
    icone_via: 'oral',
    especies_permitidas: ['canina', 'felina', 'silvestre'],
    especies_contraindicadas: [],
    risco_mdr1: false,
    dose_padrao_mg_kg: 5.0,
    dose_min_mg_kg: 5.0,
    dose_max_mg_kg: 10.0,
    dose_toxica_mg_kg: 15.0,
    dose_felina_max_mg_kg: 5.0,
    alerta_felino_especifico:
      'ATENÇÃO FELINOS: Nunca exceder 5 mg/kg/dia em gatos devido ao risco de degeneração retiniana aguda e cegueira irreversível.',
    frequencia_horas_padrao: 24,
    duracao_dias_padrao: 10,
    condicao_alimentar: 'livre',
    apresentacoes: [
      { rotulo: 'Baytril 15 mg', forma: 'comprimido', concentracao_mg: 15, divisivel: true },
      { rotulo: 'Baytril 50 mg', forma: 'comprimido', concentracao_mg: 50, divisivel: true },
      { rotulo: 'Baytril 150 mg', forma: 'comprimido', concentracao_mg: 150, divisivel: true },
    ],
    interacoes_classes: ['antiacido'],
    comorbidades_cautela: ['filhote', 'gestante', 'epilepsia'],
    orientacoes_padrao: 'Administrar a cada 24 horas. Evitar uso concomitante com antiácidos ou sucralfato no mesmo horário.',
    palavras_chave: ['enrofloxacino', 'enrofloxacina', 'baytril', 'itu', 'urinária', 'urinaria', 'pseudomonas'],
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
    dose_toxica_mg_kg: 0.3,
    dose_felina_max_mg_kg: 0.1,
    alerta_felino_especifico:
      'Em felinos, limitar a dose a 0,05–0,1 mg/kg por curto período (máx. 3 a 5 dias) monitorando função renal.',
    frequencia_horas_padrao: 24,
    duracao_dias_padrao: 4,
    condicao_alimentar: 'com_alimento',
    apresentacoes: [
      { rotulo: 'Flamavet 0,2 mg (Gatos)', forma: 'comprimido', concentracao_mg: 0.2, divisivel: true },
      { rotulo: 'Maxicam 0,5 mg', forma: 'comprimido', concentracao_mg: 0.5, divisivel: true },
      { rotulo: 'Maxicam 2,0 mg', forma: 'comprimido', concentracao_mg: 2.0, divisivel: true },
    ],
    interacoes_classes: ['corticoide', 'aine'],
    comorbidades_cautela: ['insuficiencia_renal', 'insuficiencia_hepatica', 'ulcera_gastrica', 'gestante'],
    orientacoes_padrao: 'Administrar obrigatoriamente após a alimentação. Suspender imediatamente em caso de vômito ou fezes escuras.',
    palavras_chave: ['dor', 'inflamação', 'inflamacao', 'artrose', 'pós-operatório', 'pos-operatorio', 'claudicação', 'meloxicam', 'maxicam', 'flamavet'],
  },
  {
    slug: 'prednisolona',
    principio_ativo: 'Prednisolona',
    nome_comercial_sugerido: 'Prediderm 5 mg',
    classe_terapeutica: 'corticoide',
    tipo_padrao: 'industrializado',
    icone_via: 'oral',
    especies_permitidas: ['canina', 'felina'],
    especies_contraindicadas: [],
    risco_mdr1: false,
    dose_padrao_mg_kg: 0.8,
    dose_min_mg_kg: 0.5,
    dose_max_mg_kg: 2.0,
    dose_toxica_mg_kg: 4.0,
    frequencia_horas_padrao: 24,
    duracao_dias_padrao: 5,
    condicao_alimentar: 'com_alimento',
    apresentacoes: [
      { rotulo: 'Prediderm 5 mg', forma: 'comprimido', concentracao_mg: 5, divisivel: true },
      { rotulo: 'Prediderm 20 mg', forma: 'comprimido', concentracao_mg: 20, divisivel: true },
    ],
    interacoes_classes: ['aine'],
    comorbidades_cautela: ['diabetes', 'insuficiencia_renal', 'ulcera_gastrica', 'gestante'],
    orientacoes_padrao: 'Administrar pela manhã (em cães) ou à noite (em gatos) após refeição. Pode aumentar sede e volume urinário.',
    palavras_chave: ['alergia', 'prurido', 'coceira', 'dermatite', 'prednisolona', 'prediderm', 'corticoide'],
  },
  {
    slug: 'dipirona',
    principio_ativo: 'Dipirona Sódica',
    nome_comercial_sugerido: 'Dipirona Gotas Vet 500 mg/mL',
    classe_terapeutica: 'analgesico_antipiretico',
    tipo_padrao: 'industrializado',
    icone_via: 'oral',
    especies_permitidas: ['canina', 'felina'],
    especies_contraindicadas: [],
    risco_mdr1: false,
    dose_padrao_mg_kg: 25.0,
    dose_min_mg_kg: 15.0,
    dose_max_mg_kg: 28.0,
    dose_toxica_mg_kg: 50.0,
    dose_felina_max_mg_kg: 25.0,
    alerta_felino_especifico:
      'Em felinos, usar intervalo de 12/12h ou 24/24h e diluir ou encapsular para evitar sialorreia intensa pelo sabor amargo.',
    frequencia_horas_padrao: 12,
    duracao_dias_padrao: 4,
    condicao_alimentar: 'com_alimento',
    apresentacoes: [
      { rotulo: 'Dipirona Gotas 500 mg/mL (25 mg/gota)', forma: 'gotas', concentracao_mg_gota: 25, concentracao_mg_ml: 500 },
      { rotulo: 'Dipirona Comprimido 500 mg', forma: 'comprimido', concentracao_mg: 500, divisivel: true },
    ],
    interacoes_classes: [],
    comorbidades_cautela: ['insuficiencia_hepatica', 'discrasia_sanguinea'],
    orientacoes_padrao: 'Administrar 1 gota por kg de peso corporal (ou conforme dose calculada). Em gatos, pode causar salivação passageira.',
    palavras_chave: ['febre', 'analgesia', 'dipirona', 'hipertermia'],
  },
  {
    slug: 'oclacitinib',
    principio_ativo: 'Maleato de Oclacitinib',
    nome_comercial_sugerido: 'Apoquel 5,4 mg',
    classe_terapeutica: 'imunomodulador_jak',
    tipo_padrao: 'industrializado',
    icone_via: 'oral',
    especies_permitidas: ['canina', 'felina'],
    especies_contraindicadas: [],
    risco_mdr1: false,
    dose_padrao_mg_kg: 0.5,
    dose_min_mg_kg: 0.4,
    dose_max_mg_kg: 0.6,
    dose_toxica_mg_kg: 1.2,
    frequencia_horas_padrao: 12,
    duracao_dias_padrao: 14,
    condicao_alimentar: 'livre',
    apresentacoes: [
      { rotulo: 'Apoquel 3,6 mg', forma: 'comprimido', concentracao_mg: 3.6, divisivel: true },
      { rotulo: 'Apoquel 5,4 mg', forma: 'comprimido', concentracao_mg: 5.4, divisivel: true },
      { rotulo: 'Apoquel 16 mg', forma: 'comprimido', concentracao_mg: 16, divisivel: true },
    ],
    interacoes_classes: [],
    comorbidades_cautela: ['filhote', 'neoplasia'],
    orientacoes_padrao: 'Pode ser administrado com ou sem alimento. Manter a cada 12h nos primeiros 14 dias.',
    palavras_chave: ['atopia', 'dermatite alérgica', 'dermatite alergica', 'apoquel', 'oclacitinib'],
  },
  {
    slug: 'maropitant',
    principio_ativo: 'Citrato de Maropitant',
    nome_comercial_sugerido: 'Cerenia 24 mg',
    classe_terapeutica: 'antiemetico',
    tipo_padrao: 'industrializado',
    icone_via: 'oral',
    especies_permitidas: ['canina', 'felina'],
    especies_contraindicadas: [],
    risco_mdr1: false,
    dose_padrao_mg_kg: 2.0,
    dose_min_mg_kg: 1.0,
    dose_max_mg_kg: 2.5,
    dose_toxica_mg_kg: 8.0,
    frequencia_horas_padrao: 24,
    duracao_dias_padrao: 4,
    condicao_alimentar: 'livre',
    apresentacoes: [
      { rotulo: 'Cerenia 16 mg', forma: 'comprimido', concentracao_mg: 16, divisivel: true },
      { rotulo: 'Cerenia 24 mg', forma: 'comprimido', concentracao_mg: 24, divisivel: true },
      { rotulo: 'Cerenia 60 mg', forma: 'comprimido', concentracao_mg: 60, divisivel: true },
      { rotulo: 'Cerenia 160 mg', forma: 'comprimido', concentracao_mg: 160, divisivel: true },
    ],
    interacoes_classes: [],
    comorbidades_cautela: ['insuficiencia_hepatica'],
    orientacoes_padrao: 'Administrar 1 vez ao dia com um pequeno petisco para evitar desconforto gástrico.',
    palavras_chave: ['vômito', 'vomito', 'êmese', 'emese', 'náusea', 'nausea', 'gastroenterite', 'cerenia', 'maropitant'],
  },
  {
    slug: 'omeprazol',
    principio_ativo: 'Omeprazol',
    nome_comercial_sugerido: 'Gaviz V 10 mg',
    classe_terapeutica: 'antiacido',
    tipo_padrao: 'industrializado',
    icone_via: 'oral',
    especies_permitidas: ['canina', 'felina'],
    especies_contraindicadas: [],
    risco_mdr1: false,
    dose_padrao_mg_kg: 1.0,
    dose_min_mg_kg: 0.7,
    dose_max_mg_kg: 1.5,
    dose_toxica_mg_kg: 5.0,
    frequencia_horas_padrao: 24,
    duracao_dias_padrao: 10,
    condicao_alimentar: 'jejum',
    apresentacoes: [
      { rotulo: 'Gaviz V 10 mg', forma: 'comprimido', concentracao_mg: 10, divisivel: true },
      { rotulo: 'Gaviz V 20 mg', forma: 'comprimido', concentracao_mg: 20, divisivel: true },
    ],
    interacoes_classes: ['antibiotico_fluoroquinolona', 'antibiotico_tetraciclina'],
    comorbidades_cautela: [],
    orientacoes_padrao: 'Administrar em jejum, 30 minutos antes da primeira refeição da manhã.',
    palavras_chave: ['gastrite', 'protetor gástrico', 'protetor gastrico', 'omeprazol', 'gaviz'],
  },
  {
    slug: 'gabapentina-manipulada',
    principio_ativo: 'Gabapentina (Fórmula Manipulada)',
    nome_comercial_sugerido: 'Gabapentina Manipulada',
    classe_terapeutica: 'analgesico_neuropatico',
    tipo_padrao: 'manipulado',
    icone_via: 'oral',
    especies_permitidas: ['canina', 'felina'],
    especies_contraindicadas: [],
    risco_mdr1: false,
    dose_padrao_mg_kg: 10.0,
    dose_min_mg_kg: 5.0,
    dose_max_mg_kg: 20.0,
    dose_toxica_mg_kg: 40.0,
    dose_felina_max_mg_kg: 15.0,
    frequencia_horas_padrao: 12,
    duracao_dias_padrao: 14,
    condicao_alimentar: 'livre',
    apresentacoes: [
      { rotulo: 'Biscoito Palatável Manipulado', forma: 'manipulado' },
      { rotulo: 'Pasta Oral Palatável', forma: 'manipulado' },
      { rotulo: 'Suspensão Oral Saborizada', forma: 'manipulado' },
    ],
    interacoes_classes: [],
    comorbidades_cautela: ['insuficiencia_renal'],
    orientacoes_padrao: 'Administrar no horário programado. Pode causar leve sonolência nas primeiras 48 horas.',
    palavras_chave: ['dor crônica', 'dor cronica', 'dor neuropática', 'neuropatia', 'cistite', 'gabapentina', 'fisiatria'],
  },
  {
    slug: 'solucao-otologica-posatex',
    principio_ativo: 'Orbifloxacino + Mometasona + Posaconazol',
    nome_comercial_sugerido: 'Posatex Suspensão Otológica',
    classe_terapeutica: 'otologico_topico',
    tipo_padrao: 'industrializado',
    icone_via: 'otica',
    especies_permitidas: ['canina', 'felina'],
    especies_contraindicadas: [],
    risco_mdr1: false,
    dose_padrao_mg_kg: 0.5,
    dose_min_mg_kg: 0.2,
    dose_max_mg_kg: 1.0,
    dose_toxica_mg_kg: 3.0,
    frequencia_horas_padrao: 24,
    duracao_dias_padrao: 7,
    condicao_alimentar: 'uso_externo',
    apresentacoes: [{ rotulo: 'Posatex Frasco 17,5 mL (Gotas Otológicas)', forma: 'gotas_otologicas' }],
    interacoes_classes: [],
    comorbidades_cautela: ['timpano_perfurado'],
    orientacoes_padrao:
      'Limpar o conduto auditivo previamente com ceruminolítico, aguardar 20 minutos, aplicar as gotas e massagear a base da orelha.',
    palavras_chave: ['otite', 'otite fúngica', 'otite fungica', 'malassezia', 'orelha', 'ouvido', 'posatex', 'auritop', 'otomax'],
  },
  {
    slug: 'ivermectina',
    principio_ativo: 'Ivermectina',
    nome_comercial_sugerido: 'Mectimax 3 mg',
    classe_terapeutica: 'antiparasitario_avermectina',
    tipo_padrao: 'industrializado',
    icone_via: 'oral',
    especies_permitidas: ['canina', 'felina', 'silvestre'],
    especies_contraindicadas: [],
    risco_mdr1: true,
    mensagem_mdr1:
      'RISCO CRÍTICO MDR1 (ABCB1): Contraindicado em doses antiparasitárias para raças sensíveis (Collie, Pastor de Shetland, Pastor Australiano, Border Collie, Old English Sheepdog, Whippet) ou portadores de mutação MDR1 — risco de neurotoxicidade grave, coma e óbito.',
    dose_padrao_mg_kg: 0.4,
    dose_min_mg_kg: 0.2,
    dose_max_mg_kg: 0.6,
    dose_toxica_mg_kg: 1.0,
    frequencia_horas_padrao: 24,
    duracao_dias_padrao: 14,
    condicao_alimentar: 'com_alimento',
    apresentacoes: [
      { rotulo: 'Mectimax 3 mg', forma: 'comprimido', concentracao_mg: 3, divisivel: true },
      { rotulo: 'Mectimax 12 mg', forma: 'comprimido', concentracao_mg: 12, divisivel: true },
    ],
    interacoes_classes: [],
    comorbidades_cautela: ['filhote'],
    orientacoes_padrao: 'Administrar exclusivamente conforme orientação veterinária rigorosa.',
    palavras_chave: ['ivermectina', 'mectimax', 'sarna', 'escabiose', 'demodicose'],
  },
  {
    slug: 'tramadol',
    principio_ativo: 'Cloridrato de Tramadol',
    nome_comercial_sugerido: 'Cronidor 40 mg',
    classe_terapeutica: 'opioide_atipico',
    tipo_padrao: 'industrializado',
    icone_via: 'oral',
    especies_permitidas: ['canina', 'felina'],
    especies_contraindicadas: [],
    risco_mdr1: false,
    dose_padrao_mg_kg: 3.0,
    dose_min_mg_kg: 2.0,
    dose_max_mg_kg: 5.0,
    dose_toxica_mg_kg: 10.0,
    dose_felina_max_mg_kg: 2.0,
    alerta_felino_especifico: 'Em felinos, utilizar 1 a 2 mg/kg a cada 12h; pode causar disforia e midríase.',
    frequencia_horas_padrao: 12,
    duracao_dias_padrao: 5,
    condicao_alimentar: 'com_alimento',
    apresentacoes: [
      { rotulo: 'Cronidor 12 mg', forma: 'comprimido', concentracao_mg: 12, divisivel: true },
      { rotulo: 'Cronidor 40 mg', forma: 'comprimido', concentracao_mg: 40, divisivel: true },
      { rotulo: 'Cronidor 80 mg', forma: 'comprimido', concentracao_mg: 80, divisivel: true },
    ],
    interacoes_classes: ['antidepressivo_triciclico'],
    comorbidades_cautela: ['epilepsia', 'insuficiencia_hepatica', 'insuficiencia_renal'],
    orientacoes_padrao: 'Administrar após alimentação. Observar eventual sedação.',
    palavras_chave: ['dor intensa', 'ortopedia', 'tramadol', 'cronidor'],
  },
  {
    slug: 'amitriptilina-manipulada',
    principio_ativo: 'Cloridrato de Amitriptilina (Manipulado)',
    nome_comercial_sugerido: 'Amitriptilina Gel Transdérmico / Biscoito',
    classe_terapeutica: 'antidepressivo_triciclico',
    tipo_padrao: 'manipulado',
    icone_via: 'oral',
    especies_permitidas: ['canina', 'felina'],
    especies_contraindicadas: [],
    risco_mdr1: false,
    dose_padrao_mg_kg: 1.0,
    dose_min_mg_kg: 0.5,
    dose_max_mg_kg: 2.0,
    dose_toxica_mg_kg: 5.0,
    dose_felina_max_mg_kg: 1.5,
    frequencia_horas_padrao: 24,
    duracao_dias_padrao: 30,
    condicao_alimentar: 'livre',
    apresentacoes: [
      { rotulo: 'Gel Transdérmico Auricular', forma: 'manipulado' },
      { rotulo: 'Pasta Oral Saborizada', forma: 'manipulado' },
    ],
    interacoes_classes: ['opioide_atipico'],
    comorbidades_cautela: ['cardiopatia', 'insuficiencia_hepatica'],
    orientacoes_padrao: 'Administrar no mesmo horário diariamente. Não interromper abruptamente sem orientação.',
    palavras_chave: ['cistite idiopática', 'cistite idiopatica', 'ansiedade', 'lambedura', 'amitriptilina'],
  },
  {
    slug: 'paracetamol',
    principio_ativo: 'Paracetamol (Acetaminofeno)',
    nome_comercial_sugerido: 'Paracetamol 500 mg',
    classe_terapeutica: 'analgesico_antipiretico',
    tipo_padrao: 'industrializado',
    icone_via: 'oral',
    especies_permitidas: ['canina'],
    especies_contraindicadas: ['felina'],
    motivo_contraindicacao_especie:
      'BLOQUEIO CRÍTICO DE SEGURANÇA: O Paracetamol é ALTAMENTE TÓXICO E LETAL para felinos (deficiência de glucuronil-transferase), causando metemoglobinemia, anemia por corpúsculos de Heinz e necrose hepática fulminante mesmo em 1 dose.',
    risco_mdr1: false,
    dose_padrao_mg_kg: 10.0,
    dose_min_mg_kg: 10.0,
    dose_max_mg_kg: 15.0,
    dose_toxica_mg_kg: 25.0,
    dose_felina_max_mg_kg: 0.0,
    alerta_felino_especifico: 'PROIBIDO EM FELINOS: Toxicidade letal absoluta.',
    frequencia_horas_padrao: 12,
    duracao_dias_padrao: 3,
    condicao_alimentar: 'com_alimento',
    apresentacoes: [{ rotulo: 'Comprimido 500 mg', forma: 'comprimido', concentracao_mg: 500, divisivel: true }],
    interacoes_classes: ['aine'],
    comorbidades_cautela: ['insuficiencia_hepatica', 'insuficiencia_renal'],
    orientacoes_padrao: 'Uso restrito exclusivamente à espécie canina sob supervisão estrita. Jamais administrar em gatos.',
    palavras_chave: ['paracetamol', 'acetaminofeno', 'tylenol'],
  },
  {
    slug: 'ibuprofeno',
    principio_ativo: 'Ibuprofeno',
    nome_comercial_sugerido: 'Ibuprofeno',
    classe_terapeutica: 'aine',
    tipo_padrao: 'industrializado',
    icone_via: 'oral',
    especies_permitidas: [],
    especies_contraindicadas: ['canina', 'felina', 'silvestre'],
    motivo_contraindicacao_especie:
      'BLOQUEIO CRÍTICO DE SEGURANÇA: O Ibuprofeno é contraindicado em cães e gatos devido ao altíssimo risco de ulceração/perfuração gástrica e insuficiência renal aguda. Substitua por Meloxicam ou Dipirona veterinária.',
    risco_mdr1: false,
    dose_padrao_mg_kg: 5.0,
    dose_min_mg_kg: 0.0,
    dose_max_mg_kg: 0.0,
    dose_toxica_mg_kg: 5.0,
    frequencia_horas_padrao: 24,
    duracao_dias_padrao: 1,
    condicao_alimentar: 'com_alimento',
    apresentacoes: [],
    interacoes_classes: ['corticoide', 'aine'],
    comorbidades_cautela: ['insuficiencia_renal', 'insuficiencia_hepatica'],
    orientacoes_padrao: 'Contraindicado para uso veterinário em pequenos animais.',
    palavras_chave: ['ibuprofeno', 'advil', 'alivium'],
  },
  {
    slug: 'permetrina',
    principio_ativo: 'Permetrina Spot-On',
    nome_comercial_sugerido: 'Pulvex Pour-On / Pipeta Canina',
    classe_terapeutica: 'ectoparasiticida_piretroide',
    tipo_padrao: 'industrializado',
    icone_via: 'topica',
    especies_permitidas: ['canina'],
    especies_contraindicadas: ['felina'],
    motivo_contraindicacao_especie:
      'BLOQUEIO CRÍTICO DE SEGURANÇA: A Permetrina é altamente neurotóxica e potencialmente fatal para felinos (causa fasciculações, hipertermia e estado epiléptico).',
    risco_mdr1: false,
    dose_padrao_mg_kg: 1.0,
    dose_min_mg_kg: 0.5,
    dose_max_mg_kg: 2.0,
    dose_toxica_mg_kg: 5.0,
    dose_felina_max_mg_kg: 0.0,
    alerta_felino_especifico: 'PROIBIDO EM FELINOS: Neurotoxicidade letal.',
    frequencia_horas_padrao: 168,
    duracao_dias_padrao: 28,
    condicao_alimentar: 'uso_externo',
    apresentacoes: [{ rotulo: 'Pipeta Tópica Canina 1 mL', forma: 'pipeta_topica' }],
    interacoes_classes: [],
    comorbidades_cautela: [],
    orientacoes_padrao: 'Aplicar na região da nuca (dorso) afastando os pelos. Uso exclusivo em cães; manter gatos afastados após aplicação.',
    palavras_chave: ['permetrina', 'pulvex'],
  },
  {
    slug: 'loperamida',
    principio_ativo: 'Cloridrato de Loperamida',
    nome_comercial_sugerido: 'Imosec 2 mg',
    classe_terapeutica: 'antidiarreico_opioide',
    tipo_padrao: 'industrializado',
    icone_via: 'oral',
    especies_permitidas: ['canina'],
    especies_contraindicadas: ['felina'],
    motivo_contraindicacao_especie:
      'Contraindicado em felinos devido ao risco de comportamento excitatório agudo do sistema nervoso central.',
    risco_mdr1: true,
    mensagem_mdr1:
      'RISCO CRÍTICO MDR1 (ABCB1): A Loperamida atravessa a barreira hematoencefálica em cães com mutação no gene MDR1 (Collie, Pastor Australiano, Shetland, Border Collie, Whippet), provocando depressão profunda do SNC e neurotoxicidade.',
    dose_padrao_mg_kg: 0.1,
    dose_min_mg_kg: 0.08,
    dose_max_mg_kg: 0.2,
    dose_toxica_mg_kg: 0.4,
    frequencia_horas_padrao: 12,
    duracao_dias_padrao: 3,
    condicao_alimentar: 'livre',
    apresentacoes: [{ rotulo: 'Comprimido 2 mg', forma: 'comprimido', concentracao_mg: 2, divisivel: true }],
    interacoes_classes: [],
    comorbidades_cautela: ['diarreia_infecciosa', 'insuficiencia_hepatica'],
    orientacoes_padrao: 'Uso sob cautela estrita; suspender ao normalizar a consistência fecal.',
    palavras_chave: ['loperamida', 'imosec'],
  },
];



/**
 * Normaliza strings para busca sem acentos e em minúsculas.
 */
export function normalizarTexto(texto: string): string {
  return (texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Localiza uma regra no bulário por slug, princípio ativo, nome comercial ou sinônimo.
 */
export function localizarRegraBulario(termo: string, bulario: RegraBulario[] = BULARIO_PADRAO): RegraBulario | undefined {
  if (!termo) return undefined;
  const limpo = normalizarTexto(termo);

  const porSlug = bulario.find((r) => r.slug === termo || r.slug === limpo);
  if (porSlug) return porSlug;

  const exata = bulario.find(
    (r) =>
      normalizarTexto(r.principio_ativo) === limpo ||
      normalizarTexto(r.nome_comercial_sugerido) === limpo
  );
  if (exata) return exata;

  return bulario.find((r) => {
    const paNorm = normalizarTexto(r.principio_ativo);
    const ncNorm = normalizarTexto(r.nome_comercial_sugerido);
    if (paNorm.includes(limpo) || limpo.includes(paNorm)) return true;
    if (ncNorm.includes(limpo) || limpo.includes(ncNorm)) return true;
    return r.palavras_chave.some((pc) => {
      const pcNorm = normalizarTexto(pc);
      return pcNorm.includes(limpo) || limpo.includes(pcNorm);
    });
  });
}

export function arredondar(valor: number, casasDecimais = 2): number {
  const fator = Math.pow(10, casasDecimais);
  return Math.round((valor + Number.EPSILON) * fator) / fator;
}

export function formatarNumeroPtBr(valor: number, casasDecimais = 2): string {
  return valor.toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: casasDecimais,
  });
}

/**
 * Formata frações práticas de comprimidos (1/4, 1/2, 3/4, 1, 1 1/2, 2 comp).
 */
export function formatarFracaoComprimido(razao: number): {
  rotulo: string;
  valorFracionario: number;
  erroRelativo: number;
} {
  const fracoesPraticas = [
    { valor: 0.25, rotulo: '1/4 de comprimido' },
    { valor: 0.5, rotulo: '1/2 comprimido' },
    { valor: 0.75, rotulo: '3/4 de comprimido' },
    { valor: 1.0, rotulo: '1 comprimido' },
    { valor: 1.25, rotulo: '1 comprimido e 1/4' },
    { valor: 1.5, rotulo: '1 comprimido e 1/2' },
    { valor: 2.0, rotulo: '2 comprimidos' },
    { valor: 2.5, rotulo: '2 comprimidos e 1/2' },
    { valor: 3.0, rotulo: '3 comprimidos' },
    { valor: 4.0, rotulo: '4 comprimidos' },
  ];

  if (razao < 0.2) {
    return {
      rotulo: 'Fração < 1/4 (considere suspensão oral ou manipulado)',
      valorFracionario: 0.25,
      erroRelativo: Math.abs(0.25 - razao) / (razao || 0.1),
    };
  }

  let melhor = fracoesPraticas[0];
  let menorDiff = Math.abs(razao - melhor.valor);

  for (const f of fracoesPraticas) {
    const diff = Math.abs(razao - f.valor);
    if (diff < menorDiff) {
      menorDiff = diff;
      melhor = f;
    }
  }

  return {
    rotulo: melhor.rotulo,
    valorFracionario: melhor.valor,
    erroRelativo: menorDiff / razao,
  };
}

/**
 * Avalia Hard Rules de segurança clínica para um fármaco específico.
 */
export function avaliarSegurancaDose(
  paciente: PacienteContextoBasico,
  regra: RegraBulario,
  doseMgKg: number
): AlertaValidacaoBulario[] {
  const alertas: AlertaValidacaoBulario[] = [];
  const temMdr1 = Boolean(paciente.mutacao_mdr1) || detectarRiscoMdr1PorRaca(paciente.especie, paciente.raca);

  // 1. Contraindicação absoluta por espécie (ex: Paracetamol e Permetrina em felinos)
  if (regra.especies_contraindicadas.includes(paciente.especie)) {
    alertas.push({
      id: `especie_contraindicada_${regra.slug}`,
      nivel: 'critico',
      cor: 'vermelho',
      categoria: 'especie_toxica',
      titulo: `Contraindicação Absoluta em ${paciente.especie.toUpperCase()}`,
      mensagem: regra.motivo_contraindicacao_especie || `O fármaco ${regra.principio_ativo} é contraindicado para a espécie ${paciente.especie}.`,
      bloqueia_emissao: true,
    });
  }

  // 2. Sensibilidade racial / gene MDR1 (ex: Ivermectina, Loperamida em Collie)
  if (regra.risco_mdr1 && temMdr1) {
    alertas.push({
      id: `mdr1_${regra.slug}`,
      nivel: 'critico',
      cor: 'vermelho',
      categoria: 'mdr1',
      titulo: `Alerta Crítico: Risco de Mutação MDR1 / ABCB1 (${paciente.raca || 'Portador'})`,
      mensagem: regra.mensagem_mdr1 || `Fármaco com risco severo de neurotoxicidade em raças sensíveis ao gene MDR1.`,
      bloqueia_emissao: true,
    });
  }

  // 3. Limite felino de Enrofloxacina (risco de cegueira e degeneração retiniana acima de 5 mg/kg)
  if (paciente.especie === 'felina' && regra.dose_felina_max_mg_kg && doseMgKg > regra.dose_felina_max_mg_kg) {
    alertas.push({
      id: `alerta_felino_${regra.slug}`,
      nivel: 'critico',
      cor: 'vermelho',
      categoria: 'cautela_especie',
      titulo: 'Limite de Segurança Felina Ultrapassado',
      mensagem: regra.alerta_felino_especifico || `Dose de ${doseMgKg} mg/kg excede o teto seguro de ${regra.dose_felina_max_mg_kg} mg/kg em felinos.`,
      bloqueia_emissao: true,
    });
  }

  // 4. Sobredose tóxica absoluta
  if (regra.dose_toxica_mg_kg && doseMgKg >= regra.dose_toxica_mg_kg) {
    alertas.push({
      id: `sobredose_${regra.slug}`,
      nivel: 'critico',
      cor: 'vermelho',
      categoria: 'sobredose',
      titulo: 'Sobredose Crítica com Risco de Intoxicação',
      mensagem: `Dose de ${doseMgKg} mg/kg atinge a faixa de toxicidade (${regra.dose_toxica_mg_kg} mg/kg). Ajuste imediatamente.`,
      bloqueia_emissao: true,
    });
  } else if (doseMgKg > regra.dose_max_mg_kg * 1.05) {
    alertas.push({
      id: `dose_alta_${regra.slug}`,
      nivel: 'alto',
      cor: 'amarelo',
      categoria: 'sobredose',
      titulo: 'Dose Acima da Faixa Terapêutica Máxima',
      mensagem: `Dose prescrita (${doseMgKg} mg/kg) é superior à dose máxima recomendada de ${regra.dose_max_mg_kg} mg/kg.`,
      bloqueia_emissao: false,
    });
  } else if (doseMgKg < regra.dose_min_mg_kg * 0.95 && doseMgKg > 0) {
    alertas.push({
      id: `subdose_${regra.slug}`,
      nivel: 'medio',
      cor: 'amarelo',
      categoria: 'subdose',
      titulo: 'Subdose Detectada (Eficácia Comprometida)',
      mensagem: `Dose prescrita (${doseMgKg} mg/kg) é inferior à faixa mínima recomendada de ${regra.dose_min_mg_kg} mg/kg.`,
      bloqueia_emissao: false,
    });
  }

  return alertas;
}

/**
 * Calcula a posologia determinística e seleciona a apresentação comercial mais adequada para o peso do paciente.
 */
export function calcularPosologia(
  params: CalculoPosologiaParams,
  bulario: RegraBulario[] = BULARIO_PADRAO
): ResultadoCalculoPosologia {
  const { paciente, slug_ou_termo } = params;
  const regra = localizarRegraBulario(slug_ou_termo, bulario);
  const pesoKg = Math.max(0.1, Number(paciente.peso_kg) || 1);

  const doseMgKg = params.dose_mg_kg ?? regra?.dose_padrao_mg_kg ?? 10;
  const frequenciaHoras = params.frequencia_horas ?? regra?.frequencia_horas_padrao ?? 12;
  const duracaoDias = params.duracao_dias ?? regra?.duracao_dias_padrao ?? 7;
  const tomadasPorDia = Math.max(1, Math.round(24 / frequenciaHoras));

  const doseCalculadaMg = arredondar(pesoKg * doseMgKg, 2);

  let nomeComercial = regra?.nome_comercial_sugerido ?? slug_ou_termo;
  let apresentacaoEscolhida = 'comprimido';
  let quantidadePorTomada = `${formatarNumeroPtBr(doseCalculadaMg)} mg`;

  if (regra && regra.apresentacoes.length > 0) {
    const apGotasOto = regra.apresentacoes.find((a) => a.forma === 'gotas_otologicas');
    const apPipeta = regra.apresentacoes.find((a) => a.forma === 'pipeta_topica');
    const apGotas = regra.apresentacoes.find((a) => a.forma === 'gotas' && a.concentracao_mg_gota);
    const apComprimidos = regra.apresentacoes.filter((a) => a.forma === 'comprimido' && a.concentracao_mg);
    const apSuspensao = regra.apresentacoes.find((a) => a.forma === 'suspensao_ml' && a.concentracao_mg_ml);

    if (apGotasOto) {
      nomeComercial = apGotasOto.rotulo;
      apresentacaoEscolhida = 'suspensão otológica (gotas)';
      quantidadePorTomada = pesoKg < 15 ? '4 gotas em cada orelha afetada' : '8 gotas em cada orelha afetada';
    } else if (apPipeta) {
      nomeComercial = apPipeta.rotulo;
      apresentacaoEscolhida = 'pipeta spot-on';
      quantidadePorTomada = `1 pipeta para faixa de ${formatarNumeroPtBr(pesoKg)} kg`;
    } else if (apGotas && apGotas.concentracao_mg_gota) {
      nomeComercial = apGotas.rotulo;
      apresentacaoEscolhida = 'solução oral (gotas)';
      const numGotas = Math.max(1, Math.round(doseCalculadaMg / apGotas.concentracao_mg_gota));
      quantidadePorTomada = `${numGotas} ${numGotas === 1 ? 'gota' : 'gotas'} (${formatarNumeroPtBr(doseCalculadaMg)} mg)`;
    } else if (apComprimidos.length > 0) {
      let melhorComp = apComprimidos[0];
      let melhorFracao = formatarFracaoComprimido(doseCalculadaMg / (melhorComp.concentracao_mg || 1));
      let melhorScore = Number.POSITIVE_INFINITY;

      for (const comp of apComprimidos) {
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

      // Se paciente é leve (<=4kg) e fração de comprimido seria menor que 1/4, dá preferência à suspensão se houver
      if (pesoKg <= 4 && apSuspensao && apSuspensao.concentracao_mg_ml && doseCalculadaMg / (melhorComp.concentracao_mg || 1) < 0.25) {
        nomeComercial = apSuspensao.rotulo;
        apresentacaoEscolhida = 'suspensão oral';
        const ml = arredondar(doseCalculadaMg / apSuspensao.concentracao_mg_ml, 1);
        quantidadePorTomada = `${formatarNumeroPtBr(Math.max(0.1, ml))} mL`;
      } else {
        nomeComercial = melhorComp.rotulo;
        apresentacaoEscolhida = 'comprimido';
        quantidadePorTomada = melhorFracao.rotulo;
      }
    } else if (apSuspensao && apSuspensao.concentracao_mg_ml) {
      nomeComercial = apSuspensao.rotulo;
      apresentacaoEscolhida = 'suspensão oral';
      const ml = arredondar(doseCalculadaMg / apSuspensao.concentracao_mg_ml, 1);
      quantidadePorTomada = `${formatarNumeroPtBr(Math.max(0.1, ml))} mL`;
    }
  }

  const orientacoesBase = regra?.orientacoes_padrao || 'Administrar conforme prescrição veterinária.';
  const orientacoes =
    paciente.especie === 'felina' && regra?.alerta_felino_especifico && !orientacoesBase.includes(regra.alerta_felino_especifico)
      ? `${orientacoesBase} ${regra.alerta_felino_especifico}`
      : orientacoesBase;

  const memoriaCalculo = `${formatarNumeroPtBr(doseMgKg)} mg/kg × ${formatarNumeroPtBr(pesoKg)} kg = ${formatarNumeroPtBr(doseCalculadaMg)} mg/tomada (${tomadasPorDia}x/dia por ${duracaoDias} dias → ${quantidadePorTomada})`;

  const alertas = regra ? avaliarSegurancaDose(paciente, regra, doseMgKg) : [];
  const ehSeguro = !alertas.some((a) => a.bloqueia_emissao);

  return {
    regra,
    principio_ativo: regra?.principio_ativo ?? slug_ou_termo,
    nome_comercial: nomeComercial,
    dose_mg_kg: doseMgKg,
    peso_kg: pesoKg,
    dose_calculada_mg: doseCalculadaMg,
    apresentacao_escolhida: apresentacaoEscolhida,
    quantidade_por_tomada: quantidadePorTomada,
    frequencia_horas: frequenciaHoras,
    tomadas_por_dia: tomadasPorDia,
    duracao_dias: duracaoDias,
    orientacoes,
    memoria_calculo: memoriaCalculo,
    alertas,
    eh_seguro: ehSeguro,
  };
}
