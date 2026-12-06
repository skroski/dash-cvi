import { useEffect, useId, useState } from 'react';
import { ExternalLink, Loader2, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import {
  type DadosEmissaoReceituario,
  montarResumoWhatsappTutor,
  telefoneParaWhatsapp,
  telefoneWhatsappValido,
} from '@/lib/receituarioPdf';
import { descreverEnvio, listarEnviosWhatsapp, registrarEnvioWhatsapp, type EnvioWhatsapp } from '@/lib/receituarioEnvios';

const MENSAGENS_ERRO_WHATSAPP: Record<string, string> = {
  whatsapp_not_configured: 'O WhatsApp da clínica ainda não foi configurado (UAZAPI_SERVER_URL e UAZAPI_INSTANCE_TOKEN).',
  unauthorized: 'Sua sessão não tem acesso ao WhatsApp. Entre novamente com um usuário ativo da equipe.',
  forbidden: 'Seu perfil não tem permissão para enviar mensagens pelo WhatsApp.',
  unsupported_operation: 'Operação de WhatsApp não permitida pelo servidor.',
  whatsapp_timeout: 'O servidor do WhatsApp demorou para responder. Tente de novo.',
  whatsapp_unavailable: 'Não foi possível falar com o servidor do WhatsApp agora.',
  whatsapp_provider_error: 'O servidor do WhatsApp recusou a operação. Confira se o número está conectado.',
};

async function enviarTextoViaEdgeWhatsapp(number: string, text: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke('whatsapp', {
    body: { method: 'POST', path: '/send/text', body: { number, text } },
  });
  if (error) {
    let codigo = '';
    try {
      const corpo = await (error as { context?: Response }).context?.json();
      if (corpo && typeof corpo.error === 'string') codigo = corpo.error;
    } catch {
      // Sem corpo JSON
    }
    throw new Error(MENSAGENS_ERRO_WHATSAPP[codigo] ?? (codigo || error.message));
  }
  if (data?.error) {
    const codigo = String(data.error);
    throw new Error(MENSAGENS_ERRO_WHATSAPP[codigo] ?? codigo);
  }
}

/** Revisão do envio: número conferível, prévia da mensagem exata e registro das tentativas. */
export function PainelEnvioWhatsapp({
  dados,
  onFechar,
  onRegistrado,
}: {
  dados: DadosEmissaoReceituario;
  onFechar: () => void;
  onRegistrado?: () => void;
}) {
  const idNumero = useId();
  const [numeroDigitado, setNumeroDigitado] = useState(dados.paciente.tutor_telefone || '');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  /** null = o registro de envios não está disponível (migration ainda não aplicada). */
  const [envios, setEnvios] = useState<EnvioWhatsapp[] | null>([]);
  const [enviadoAgora, setEnviadoAgora] = useState(false);

  const numero = telefoneParaWhatsapp(numeroDigitado);
  const numeroOk = telefoneWhatsappValido(numero);
  const mensagem = montarResumoWhatsappTutor(dados);
  const jaEnviado = enviadoAgora || Boolean(envios?.some((e) => e.status === 'enviado'));
  const urlWaMe = numeroOk ? `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}` : null;

  useEffect(() => {
    let ativo = true;
    if (!dados.prescricaoId) return;
    listarEnviosWhatsapp([dados.prescricaoId]).then((lista) => {
      if (ativo) setEnvios(lista);
    });
    return () => {
      ativo = false;
    };
  }, [dados.prescricaoId]);

  const registrar = async (status: EnvioWhatsapp['status'], mensagemErro?: string) => {
    if (!dados.prescricaoId) return;
    const registrado = await registrarEnvioWhatsapp({
      prescricaoId: dados.prescricaoId,
      numero,
      status,
      erro: mensagemErro,
    });
    if (registrado) {
      setEnvios((atual) => [registrado, ...(atual ?? [])]);
      onRegistrado?.();
    }
  };

  const enviar = async () => {
    if (!numeroOk || enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      await enviarTextoViaEdgeWhatsapp(numero, mensagem);
    } catch (err) {
      const motivo = err instanceof Error ? err.message : 'Não foi possível enviar pelo WhatsApp agora.';
      setErro(motivo);
      await registrar('falhou', motivo);
      setEnviando(false);
      return;
    }
    setEnviadoAgora(true);
    toast.success(`Receita enviada para ${numero}.`);
    await registrar('enviado');
    setEnviando(false);
  };

  return (
    <div className="space-y-3 rounded-lg border p-3 text-sm">
      <div className="space-y-1">
        <Label htmlFor={idNumero} className="text-xs font-medium">
          WhatsApp do tutor
        </Label>
        <Input
          id={idNumero}
          type="tel"
          inputMode="tel"
          autoComplete="off"
          value={numeroDigitado}
          disabled={enviando}
          onChange={(e) => {
            setNumeroDigitado(e.target.value);
            setErro(null);
            setEnviadoAgora(false);
          }}
          placeholder="DDD + número"
          className="h-9 text-sm"
        />
        <p className={`text-xs ${numeroOk ? 'text-muted-foreground' : 'text-red-600'}`}>
          {numeroOk ? `Será enviado para +${numero}` : 'Número incompleto. Use DDD + número.'}
        </p>
      </div>

      <div className="space-y-1">
        <span className="text-xs font-medium">Prévia da mensagem</span>
        <div className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-emerald-50 p-3 text-xs text-slate-900 dark:bg-emerald-950/40 dark:text-emerald-50">
          {mensagem}
        </div>
        {/\/\/(localhost|127\.0\.0\.1)/.test(dados.urlValidacaoPublica) ? (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            O link de validação aponta para este computador e não vai abrir no celular do tutor.
          </p>
        ) : null}
      </div>

      {erro ? (
        <div role="alert" className="space-y-1.5 rounded-md border border-red-200 bg-red-50/70 p-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
          <p className="font-medium">{erro}</p>
          {urlWaMe ? (
            <a
              href={urlWaMe}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold underline"
            >
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
              Abrir mensagem pronta no WhatsApp Web
            </a>
          ) : null}
        </div>
      ) : null}

      {envios === null ? (
        <p className="text-xs text-muted-foreground">O histórico de envios ainda não está ativado no banco.</p>
      ) : envios.length > 0 ? (
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          {envios.slice(0, 5).map((envio) => (
            <li key={envio.id}>
              {descreverEnvio(envio)}
              {envio.erro ? ` — ${envio.erro}` : ''}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onFechar} disabled={enviando}>
          Fechar envio
        </Button>
        {urlWaMe ? (
          <Button type="button" variant="outline" size="sm" asChild className="gap-1.5">
            <a href={urlWaMe} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              WhatsApp Web
            </a>
          </Button>
        ) : null}
        <Button
          type="button"
          size="sm"
          onClick={enviar}
          disabled={enviando || !numeroOk}
          className="gap-1.5 bg-teal-600 text-white hover:bg-teal-700"
        >
          {enviando ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Send className="h-4 w-4" aria-hidden="true" />
          )}
          {enviando ? 'Enviando…' : jaEnviado ? 'Enviar novamente' : 'Confirmar envio'}
        </Button>
      </div>
    </div>
  );
}
