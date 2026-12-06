/**
 * Filtro `.or()` do PostgREST para o histórico de receitas.
 * Remove os caracteres que têm significado na sintaxe do filtro e do ILIKE.
 */
export function filtroBuscaReceitas(termo: string): string | null {
  const limpo = termo.replace(/[,()"\\%*]/g, ' ').replace(/\s+/g, ' ').trim();
  if (limpo.length < 2) return null;
  return [
    'codigo_verificacao',
    'veterinario_nome',
    'paciente_snapshot->>nome',
    'paciente_snapshot->>tutor_nome',
  ]
    .map((coluna) => `${coluna}.ilike.%${limpo}%`)
    .join(',');
}
