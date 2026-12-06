// Pipeline Backend do Prontuário com IA (Seção 4.1, 4.2 e 4.3).
// Edge Function do Supabase para processamento do áudio e extração clínica via IA:
// 1. Recebe POST JSON { draftId, petId, recordId, audioUrl?, audioPath?, audioAnexoId?, systemPrompt, context }
//    via supabase.functions.invoke (JWT de um usuário ativo da equipe; demais chamadas recebem 401)
// 2. Valida propriedade do rascunho/áudio no banco (anti-IDOR / anti-SSRF) e tamanho máximo (25 MB)
// 3. Executa o pipeline em segundo plano via EdgeRuntime.waitUntil (HTTP 202 imediato para não estourar timeout de conexão)
// 4. Transcreve via Groq Whisper (whisper-large-v3) com fallback automático para OpenAI Whisper (whisper-1)
// 5. Extrai o JSON clínico via OpenAI (gpt-4o-mini) com temperature=0 e o systemPrompt configurado
// 6. Atualiza public.prontuario_ia_drafts com credencial de serviço (service_role):
//    - Sucesso: status='ready', transcript, payload
//    - Falha:   status='error', error_message

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { obterOpenAiKey, segredo } from '../_shared/segredos.ts';

const MAX_AUDIO_BYTES = 25 * 1024 * 1024; // Limite máximo da API OpenAI/Groq Whisper (25 MB)
const DOWNLOAD_TIMEOUT_MS = 60_000;
const TRANSCRIPTION_TIMEOUT_MS = 240_000;
const LLM_TIMEOUT_MS = 90_000;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function buildCorsHeaders(request: Request): Record<string, string> {
  // TODO(security): defina PRONTUARIO_ALLOWED_ORIGINS nos secrets para restringir estritamente os domínios permitidos em produção.
  const configured = segredo('PRONTUARIO_ALLOWED_ORIGINS');
  const reqOrigin = request.headers.get('origin') || '';
  let allowedOrigin = '*';

  if (configured) {
    const allowList = configured
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    allowedOrigin = allowList.includes(reqOrigin) ? reqOrigin : 'null';
  } else if (
    /^https:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(reqOrigin) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(reqOrigin)
  ) {
    allowedOrigin = reqOrigin;
  }

  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Cache-Control': 'no-store',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  };
}

const json = (request: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...buildCorsHeaders(request), 'Content-Type': 'application/json; charset=utf-8' },
  });

function textoLimpo(valor: unknown, limite = 500): string {
  return typeof valor === 'string'
    ? valor.replaceAll(String.fromCharCode(0), '').trim().slice(0, limite)
    : '';
}

// O Whisper escolhe o decodificador pela extensão do arquivo enviado.
const EXTENSOES_WHISPER = ['flac', 'm4a', 'mp3', 'mp4', 'mpeg', 'mpga', 'oga', 'ogg', 'wav', 'webm'];

function nomeArquivoAudio(pathOrUrl: string): string {
  try {
    const pathname = pathOrUrl.startsWith('http') ? new URL(pathOrUrl).pathname : pathOrUrl;
    const ext = pathname.split('.').pop()?.toLowerCase() || '';
    return `consulta.${EXTENSOES_WHISPER.includes(ext) ? ext : 'webm'}`;
  } catch {
    return 'consulta.webm';
  }
}

async function autenticarEquipeClinica(request: Request, admin: SupabaseClient) {
  const bearer = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  if (!bearer) return null;
  const { data, error } = await admin.auth.getUser(bearer);
  if (error || !data.user) return null;

  const { data: profile } = await admin
    .from('profiles')
    .select('papel,ativo')
    .eq('id', data.user.id)
    .maybeSingle();

  if (!profile?.ativo || !['admin', 'lider', 'atendente', 'veterinario'].includes(profile.papel)) {
    return null;
  }
  return data.user;
}

function urlAudioSegura(audioUrl: string, supabaseUrl: string): boolean {
  try {
    const parsedAudio = new URL(audioUrl);
    const parsedBase = new URL(supabaseUrl);
    return (
      (parsedAudio.protocol === 'https:' ||
        parsedAudio.hostname === 'localhost' ||
        parsedAudio.hostname === '127.0.0.1') &&
      parsedAudio.host === parsedBase.host &&
      parsedAudio.pathname.includes('/storage/v1/object/sign/medical-files/')
    );
  } catch {
    return false;
  }
}

function pathAudioSeguro(audioPath: string): boolean {
  const trimmed = audioPath.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.startsWith('/') || trimmed.includes('\\')) {
    return false;
  }
  return /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+$/.test(trimmed);
}

async function extrairMensagemErroApi(res: Response): Promise<string> {
  try {
    const text = await res.text();
    if (!text) return '';
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } | string };
      if (typeof parsed?.error === 'string') return parsed.error.slice(0, 220);
      if (typeof parsed?.error?.message === 'string') return parsed.error.message.slice(0, 220);
    } catch {
      // texto simples
    }
    return text.slice(0, 180);
  } catch {
    return '';
  }
}

function normalizarErroAmigavel(err: unknown): string {
  const raw = err instanceof Error ? err.message : 'Erro inesperado no processamento do áudio.';
  if (/timed out|timeout|aborted/i.test(raw)) {
    return 'O processamento do áudio excedeu o tempo limite. Tente reprocessar em instantes ou divida áudios muito longos.';
  }
  if (/maximum content size|26214400|entity too large|413/i.test(raw)) {
    return 'O arquivo de áudio ultrapassou o limite de 25 MB aceito pelo serviço de transcrição. Grave novamente ou envie um arquivo menor.';
  }
  return raw.slice(0, 480);
}

async function transcreverAudio(
  audioBlob: Blob,
  fileName: string,
  groqKey: string | undefined,
  openaiKey: string | undefined
): Promise<string> {
  const criarForm = (model: string) => {
    const form = new FormData();
    form.append('file', audioBlob, fileName);
    form.append('model', model);
    form.append('language', 'pt');
    form.append('response_format', 'json');
    return form;
  };

  let groqFailure = '';

  if (groqKey) {
    try {
      const whisperRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${groqKey}` },
        body: criarForm('whisper-large-v3'),
        signal: AbortSignal.timeout(TRANSCRIPTION_TIMEOUT_MS),
      });
      if (whisperRes.ok) {
        const whisperData = await whisperRes.json();
        const text = String(whisperData?.text || '').trim();
        if (text) return text;
        groqFailure = 'Groq Whisper retornou transcrição vazia.';
      } else {
        const detail = await extrairMensagemErroApi(whisperRes);
        groqFailure = `Groq Whisper (${whisperRes.status})${detail ? `: ${detail}` : ''}`;
      }
    } catch (err) {
      groqFailure = err instanceof Error ? err.message : 'Falha de rede no Groq Whisper.';
    }

    if (!openaiKey) {
      throw new Error(`Falha na transcrição Groq Whisper. ${groqFailure}`);
    }
  }

  if (openaiKey) {
    let lastErr = '';
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const whisperRes = await fetch('https://api.openai.com/v1/audio/transcriptions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${openaiKey}` },
          body: criarForm('whisper-1'),
          signal: AbortSignal.timeout(TRANSCRIPTION_TIMEOUT_MS),
        });
        if (whisperRes.ok) {
          const whisperData = await whisperRes.json();
          const text = String(whisperData?.text || '').trim();
          if (text) return text;
          throw new Error('A transcrição do áudio retornou vazia. Verifique se há voz audível na gravação.');
        }

        const detail = await extrairMensagemErroApi(whisperRes);
        lastErr = `Falha na transcrição OpenAI Whisper (${whisperRes.status})${detail ? `: ${detail}` : ''}`;
        // Retry apenas em erros transitórios (429 / 5xx)
        if ((whisperRes.status === 429 || whisperRes.status >= 500) && attempt === 1) {
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }
        throw new Error(lastErr);
      } catch (err) {
        lastErr = err instanceof Error ? err.message : 'Erro na transcrição OpenAI Whisper.';
        if (attempt === 1 && /network|connection|reset|502|503|504|429/i.test(lastErr)) {
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }
        throw new Error(lastErr);
      }
    }
    throw new Error(lastErr || groqFailure || 'Falha na transcrição do áudio.');
  }

  throw new Error('Chave de IA (GROQ_API_KEY ou OPENAI_API_KEY) não configurada no backend.');
}

async function baixarAudioBlob(
  admin: SupabaseClient,
  audioPath: string,
  audioUrl: string
): Promise<{ blob: Blob; fileName: string }> {
  if (audioPath && pathAudioSeguro(audioPath)) {
    const { data, error } = await admin.storage.from('medical-files').download(audioPath);
    if (!error && data) {
      return { blob: data, fileName: nomeArquivoAudio(audioPath) };
    }
  }

  if (audioUrl) {
    const audioRes = await fetch(audioUrl, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (!audioRes.ok) {
      throw new Error(`Não foi possível baixar o áudio da consulta (status ${audioRes.status}).`);
    }
    const blob = await audioRes.blob();
    return { blob, fileName: nomeArquivoAudio(audioPath || audioUrl) };
  }

  throw new Error('Áudio da consulta não encontrado no armazenamento.');
}

async function processarPipeline(params: {
  admin: SupabaseClient;
  draftId: string;
  audioPath: string;
  audioUrl: string;
  systemPrompt: string;
  ctx: Record<string, unknown>;
}) {
  const { admin, draftId, audioPath, audioUrl, systemPrompt, ctx } = params;

  const markDraftError = async (msg: string) => {
    await admin
      .from('prontuario_ia_drafts')
      .update({
        status: 'error',
        error_message: msg.slice(0, 500),
        updated_at: new Date().toISOString(),
      })
      .eq('id', draftId);
  };

  try {
    // 1. Download do áudio diretamente do bucket (ou Signed URL validada)
    const { blob: audioBlob, fileName } = await baixarAudioBlob(admin, audioPath, audioUrl);

    if (audioBlob.size === 0) {
      throw new Error('O arquivo de áudio está vazio. Grave novamente antes de processar.');
    }

    if (audioBlob.size > MAX_AUDIO_BYTES) {
      const mb = (audioBlob.size / (1024 * 1024)).toFixed(1);
      throw new Error(
        `O áudio tem ${mb} MB e excede o limite de 25 MB do serviço de transcrição. Comprima ou divida o áudio antes de enviar.`
      );
    }

    // 2. Transcrição (Groq Whisper prioritário com fallback automático para OpenAI Whisper)
    const groqKey = segredo('GROQ_API_KEY');
    const openaiKey = await obterOpenAiKey(admin);

    if (!groqKey && !openaiKey) {
      throw new Error('Chave de IA (GROQ_API_KEY ou OPENAI_API_KEY) não configurada no backend.');
    }

    const transcript = await transcreverAudio(audioBlob, fileName, groqKey, openaiKey);

    if (!transcript) {
      throw new Error('A transcrição do áudio retornou vazia.');
    }

    // 3. Extração estruturada JSON (OpenAI gpt-4o-mini)
    if (!openaiKey) {
      throw new Error('OPENAI_API_KEY necessária para extração estruturada do prontuário.');
    }

    const petName = textoLimpo(ctx.petName, 80) || '(não informado)';
    const species = textoLimpo(ctx.species, 40) || 'espécie não informada';
    const veterinario = textoLimpo(ctx.veterinario, 100) || '(não informado)';

    const userContent = `Contexto: paciente ${petName} (${species}). Veterinário: ${veterinario}.\n\nTRANSCRIÇÃO DA CONSULTA:\n${transcript}`;

    const llmRes = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${openaiKey}`,
      },
      body: JSON.stringify({
        model: segredo('PRONTUARIO_IA_OPENAI_MODEL') || 'gpt-4o-mini',
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              systemPrompt ||
              'Estruture a consulta em JSON. Preencha somente o que foi dito; nunca invente.',
          },
          { role: 'user', content: userContent },
        ],
      }),
      signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    });

    if (!llmRes.ok) {
      const detail = await extrairMensagemErroApi(llmRes);
      throw new Error(
        `Falha na extração clínica pela LLM (${llmRes.status})${detail ? `: ${detail}` : ''}`
      );
    }

    const completion = await llmRes.json();
    const rawContent = completion?.choices?.[0]?.message?.content;
    let payload: Record<string, unknown> = {};
    if (typeof rawContent === 'string') {
      try {
        payload = JSON.parse(rawContent) || {};
      } catch {
        payload = {};
      }
    }
    if (!payload.transcript) {
      payload.transcript = transcript;
    }

    // 4. Escrita de volta em prontuario_ia_drafts (Seção 4.2)
    const { error: updateErr } = await admin
      .from('prontuario_ia_drafts')
      .update({
        status: 'ready',
        transcript,
        payload,
        error_message: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', draftId);

    if (updateErr) {
      throw new Error('Falha ao gravar rascunho pronto no banco.');
    }
  } catch (err) {
    await markDraftError(normalizarErroAmigavel(err));
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: buildCorsHeaders(request) });
  if (request.method !== 'POST') return json(request, { error: 'method_not_allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return json(request, { error: 'service_unavailable' }, 503);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Só a equipe logada do painel pode disparar transcrição (custo de IA e escrita com service_role).
  const user = await autenticarEquipeClinica(request, admin);
  if (!user) return json(request, { error: 'unauthorized' }, 401);

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    return json(request, { error: 'invalid_json' }, 400);
  }

  const draftId = textoLimpo(body.draftId, 64);
  const audioUrl = textoLimpo(body.audioUrl, 2048);
  const bodyAudioPath = textoLimpo(body.audioPath, 512);
  const systemPrompt = textoLimpo(body.systemPrompt, 12000);
  const ctx = (body.context && typeof body.context === 'object' ? body.context : {}) as Record<string, unknown>;

  if (!draftId || !UUID_REGEX.test(draftId)) {
    return json(request, { error: 'invalid_draft_id' }, 400);
  }

  // Valida que o draft existe no banco e recupera seu audio_path oficial (anti-IDOR / anti-SSRF)
  const { data: draftRow, error: draftErr } = await admin
    .from('prontuario_ia_drafts')
    .select('id, audio_path')
    .eq('id', draftId)
    .maybeSingle();

  if (draftErr || !draftRow?.id) {
    return json(request, { error: 'draft_not_found' }, 404);
  }

  const resolvedAudioPath =
    (typeof draftRow.audio_path === 'string' && pathAudioSeguro(draftRow.audio_path)
      ? draftRow.audio_path.trim()
      : '') || (pathAudioSeguro(bodyAudioPath) ? bodyAudioPath : '');

  const hasValidAudioUrl = Boolean(audioUrl && urlAudioSegura(audioUrl, supabaseUrl));

  if (!resolvedAudioPath && !hasValidAudioUrl) {
    await admin
      .from('prontuario_ia_drafts')
      .update({
        status: 'error',
        error_message: 'URL ou caminho do áudio inválido ou fora do bucket autorizado.',
        updated_at: new Date().toISOString(),
      })
      .eq('id', draftId);
    return json(request, { error: 'invalid_audio_url' }, 400);
  }

  // Marca o rascunho explicitamente como pending antes de iniciar (suporte limpo a reprocessamento)
  await admin
    .from('prontuario_ia_drafts')
    .update({
      status: 'pending',
      error_message: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', draftId);

  const task = processarPipeline({
    admin,
    draftId,
    audioPath: resolvedAudioPath,
    audioUrl: hasValidAudioUrl ? audioUrl : '',
    systemPrompt,
    ctx,
  });

  // Usa EdgeRuntime.waitUntil quando disponível para responder 202 imediatamente
  // e evitar timeout de conexão HTTP em consultas longas (o front acompanha via Realtime + polling).
  const edgeRuntime = (globalThis as unknown as {
    EdgeRuntime?: { waitUntil?: (promise: Promise<unknown>) => void };
  }).EdgeRuntime;

  if (edgeRuntime && typeof edgeRuntime.waitUntil === 'function') {
    edgeRuntime.waitUntil(task);
    return json(request, { ok: true, draftId, status: 'pending', accepted: true }, 202);
  }

  await task;
  const { data: finalRow } = await admin
    .from('prontuario_ia_drafts')
    .select('status, error_message')
    .eq('id', draftId)
    .maybeSingle();

  if (finalRow?.status === 'error') {
    return json(
      request,
      { ok: false, draftId, status: 'error', error: finalRow.error_message || 'Erro no processamento.' },
      500
    );
  }

  return json(request, { ok: true, draftId, status: finalRow?.status || 'ready' }, 200);
});
