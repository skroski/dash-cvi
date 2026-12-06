import { getWebhookUrl } from '@/config/env';

/**
 * Ações do painel de conversas que passam pelos webhooks do n8n
 * (base em `VITE_WEBHOOK_BASE_URL`, padrão https://webhook.cvi.vetbots.com.br/webhook).
 * Formatos de payload seguem o contrato antigo do n8n (/pausa_bot, /inicia_bot, /envia_mensagem).
 */
async function postWebhook(endpointKey: string, defaultPath: string, body: Record<string, unknown>) {
  const response = await fetch(getWebhookUrl(endpointKey, defaultPath), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`Webhook ${defaultPath} respondeu ${response.status}`);
  }
  return response.json().catch(() => null);
}

/** Pausa o bot do contato. `durationSeconds` null = sem prazo. */
export function pausarBotWebhook(phoneNumber: string, durationSeconds: number | null) {
  return postWebhook('pausaBot', '/pausa_bot', {
    phoneNumber,
    duration: durationSeconds,
    unit: 'seconds',
  });
}

/** Reativa o bot do contato. */
export function ativarBotWebhook(phoneNumber: string) {
  return postWebhook('iniciaBot', '/inicia_bot', { phoneNumber });
}

/** Envia texto ao contato pelo n8n (que repassa ao WhatsApp). */
export function enviarMensagemWebhook(phone: string, message: string) {
  return postWebhook('mensagem', '/envia_mensagem', { phone, message });
}
