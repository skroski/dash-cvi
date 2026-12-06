/** Registro dos envios de receita por WhatsApp. Nunca lança erro: o log não pode travar o envio. */
import { supabase } from '@/integrations/supabase/client';

export interface EnvioWhatsapp {
  id: string;
  prescricao_id: string;
  numero: string;
  status: 'enviado' | 'falhou';
  erro: string | null;
  created_at: string;
}

// Tabelas ainda fora dos tipos gerados do Supabase.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as unknown as { from: (table: string) => any };

export function descreverEnvio(envio: EnvioWhatsapp): string {
  const quando = new Date(envio.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  return `${envio.status === 'enviado' ? 'Enviado' : 'Falhou'} em ${quando} para ${envio.numero}`;
}

/** Envios das receitas informadas, do mais novo ao mais antigo. null = registro indisponível. */
export async function listarEnviosWhatsapp(prescricaoIds: string[]): Promise<EnvioWhatsapp[] | null> {
  if (prescricaoIds.length === 0) return [];
  try {
    const { data, error } = await db
      .from('receituario_envios_whatsapp')
      .select('id,prescricao_id,numero,status,erro,created_at')
      .in('prescricao_id', prescricaoIds)
      .order('created_at', { ascending: false });
    return error ? null : ((data ?? []) as EnvioWhatsapp[]);
  } catch {
    return null;
  }
}

export async function registrarEnvioWhatsapp(envio: {
  prescricaoId: string;
  numero: string;
  status: EnvioWhatsapp['status'];
  erro?: string;
}): Promise<EnvioWhatsapp | null> {
  try {
    const { data, error } = await db
      .from('receituario_envios_whatsapp')
      .insert({
        prescricao_id: envio.prescricaoId,
        numero: envio.numero,
        status: envio.status,
        erro: envio.erro?.slice(0, 500) ?? null,
      })
      .select('id,prescricao_id,numero,status,erro,created_at')
      .maybeSingle();
    return error ? null : (data as EnvioWhatsapp | null);
  } catch {
    return null;
  }
}
