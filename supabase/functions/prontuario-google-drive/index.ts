// Edge Function BFF de Integração Segura com Google Drive para Prontuário com IA.
// - Autenticação obrigatória via JWT de membro ativo da equipe clínica (admin, lider, atendente, veterinario).
// - Zero segredos no navegador: renova OAuth2 Refresh Token ou assina JWT RS256 de Service Account no servidor.
// - Suporta Drives pessoais ("Meu Drive") e Drives Compartilhados (Google Workspace) via supportsAllDrives=true.
// - Proteção anti-IDOR no download: só baixa fileIds vinculados a prontuários/rascunhos do banco.
// - Sanitização estrita de queries e nomes de arquivos para prevenir Drive Query Injection e Path Traversal.

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { segredo } from '../_shared/segredos.ts';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
const DRIVE_ID_REGEX = /^[A-Za-z0-9_-]{10,128}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SAFE_MIME_PREFIXES = ['audio/', 'image/'];
const SAFE_EXACT_MIMES = new Set([
  'text/plain',
  'text/plain;charset=utf-8',
  'application/pdf',
  'application/octet-stream',
]);

// Rate limit leve por usuário autenticado na instância (60 req/min)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(userId: string, limit = 60, windowMs = 60_000): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(userId);
  if (!entry || now >= entry.resetAt) {
    rateBuckets.set(userId, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

function buildCorsHeaders(request: Request): Record<string, string> {
  // TODO(security): defina PRONTUARIO_ALLOWED_ORIGINS nos secrets para restringir estritamente os domínios permitidos em produção.
  const configured = segredo('PRONTUARIO_ALLOWED_ORIGINS');
  const reqOrigin = request.headers.get('origin') || '';
  let allowedOrigin = 'null';

  if (configured) {
    const allowList = configured
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (allowList.includes(reqOrigin)) {
      allowedOrigin = reqOrigin;
    }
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
    'Access-Control-Expose-Headers': 'X-Medical-Mime-Type, X-Medical-File-Name',
    Vary: 'Origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Cache-Control': 'no-store',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  };
}

function jsonResponse(request: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildCorsHeaders(request),
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function textoLimpo(valor: unknown, limite = 300): string {
  return typeof valor === 'string'
    ? valor.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limite)
    : '';
}

function nomeArquivoSeguro(nome: unknown, fallback = 'arquivo.bin'): string {
  const limpo = textoLimpo(nome, 140)
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/^\.+/, '');
  return limpo || fallback;
}

function mimeSeguro(mime: unknown): string {
  const raw = typeof mime === 'string' ? mime.trim().toLowerCase() : '';
  const base = raw.split(';')[0].trim();
  if (SAFE_EXACT_MIMES.has(raw) || SAFE_EXACT_MIMES.has(base)) return base || 'application/octet-stream';
  if (SAFE_MIME_PREFIXES.some((prefix) => base.startsWith(prefix))) return base;
  return 'application/octet-stream';
}

export function extrairDriveIdSeguro(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (DRIVE_ID_REGEX.test(trimmed)) return trimmed;

  const folderMatch = trimmed.match(/\/folders\/([A-Za-z0-9_-]{10,128})/);
  if (folderMatch) return folderMatch[1];

  const fileMatch = trimmed.match(/\/d\/([A-Za-z0-9_-]{10,128})/);
  if (fileMatch) return fileMatch[1];

  const queryMatch = trimmed.match(/[?&]id=([A-Za-z0-9_-]{10,128})/);
  if (queryMatch) return queryMatch[1];

  return null;
}

function escaparQueryDrive(valor: string): string {
  return valor
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .slice(0, 180);
}

// ─── Autenticação Equipe Clínica ──────────────────────────────────────────────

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

// ─── Autenticação Google Drive (OAuth2 Refresh Token / Service Account) ───────

interface CachedDriveToken {
  token: string;
  expiresAt: number;
  authMode: 'oauth' | 'service_account' | 'access_token';
}

let cachedDriveToken: CachedDriveToken | null = null;

function pemParaBinario(pem: string): Uint8Array {
  const limpo = pem
    .replace(/-----BEGIN [A-Z ]+-----/, '')
    .replace(/-----END [A-Z ]+-----/, '')
    .replace(/\\n/g, '')
    .replace(/[\r\n\s]/g, '');
  const binarioString = atob(limpo);
  const bytes = new Uint8Array(binarioString.length);
  for (let i = 0; i < binarioString.length; i++) {
    bytes[i] = binarioString.charCodeAt(i);
  }
  return bytes;
}

function base64url(input: string | Uint8Array): string {
  let str = '';
  if (typeof input === 'string') {
    str = btoa(unescape(encodeURIComponent(input)));
  } else {
    let binario = '';
    for (let i = 0; i < input.byteLength; i++) {
      binario += String.fromCharCode(input[i]);
    }
    str = btoa(binario);
  }
  return str.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function assinarJwtServiceAccount(clientEmail: string, privateKey: string): Promise<string> {
  const agora = Math.floor(Date.now() / 1000);
  const headerB64 = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimB64 = base64url(
    JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/drive',
      aud: 'https://oauth2.googleapis.com/token',
      exp: agora + 3600,
      iat: agora,
    })
  );
  const unsigned = `${headerB64}.${claimB64}`;
  const keyBytes = pemParaBinario(privateKey);
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    keyBytes.buffer as ArrayBuffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: { name: 'SHA-256' } },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(unsigned)
  );
  const jwt = `${unsigned}.${base64url(new Uint8Array(sig))}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new Error(`Falha ao autenticar Service Account no Google Drive (status ${res.status}).`);
  }
  const data = await res.json();
  if (typeof data?.access_token !== 'string') {
    throw new Error('Resposta de token inválida da Service Account.');
  }
  return data.access_token;
}

async function renovarOAuthToken(
  clientId: string,
  clientSecret: string,
  refreshToken: string
): Promise<{ token: string; expiresIn: number }> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    let errCode = '';
    try {
      const parsed = JSON.parse(errBody) as { error?: string; error_description?: string };
      errCode = [parsed.error, parsed.error_description].filter(Boolean).join(': ');
    } catch {
      errCode = errBody.slice(0, 140);
    }
    throw new Error(
      `Falha ao renovar OAuth2 do Google Drive (status ${res.status}${
        errCode ? ` — ${errCode}` : ''
      }). Verifique se o refresh token foi gerado com o mesmo GOOGLE_OAUTH_CLIENT_ID e GOOGLE_OAUTH_CLIENT_SECRET do projeto.`
    );
  }
  const data = await res.json();
  if (typeof data?.access_token !== 'string') {
    throw new Error('Resposta OAuth2 sem access_token.');
  }
  return {
    token: data.access_token,
    expiresIn: Number(data.expires_in) || 3500,
  };
}

async function obterTokenGoogleDrive(admin: SupabaseClient): Promise<CachedDriveToken> {
  const agora = Date.now();
  if (cachedDriveToken && cachedDriveToken.expiresAt > agora + 120_000) {
    return cachedDriveToken;
  }

  // 1. OAuth2 Refresh Token dedicado do Drive (prioritário) ou compartilhado com Calendar
  const clientId = segredo('GOOGLE_OAUTH_CLIENT_ID');
  const clientSecret = segredo('GOOGLE_OAUTH_CLIENT_SECRET');
  const driveRefresh = segredo('GOOGLE_DRIVE_REFRESH_TOKEN');
  const calendarRefresh = segredo('GOOGLE_CALENDAR_REFRESH_TOKEN');

  if (clientId && clientSecret && (driveRefresh || calendarRefresh)) {
    const primary = driveRefresh || calendarRefresh!;
    const { token, expiresIn } = await renovarOAuthToken(clientId, clientSecret, primary);
    cachedDriveToken = {
      token,
      expiresAt: agora + expiresIn * 1000,
      authMode: 'oauth',
    };
    return cachedDriveToken;
  }

  // 2. Access Token direto (útil para testes controlados)
  const accessDireto = segredo('GOOGLE_DRIVE_ACCESS_TOKEN');
  if (accessDireto) {
    cachedDriveToken = {
      token: accessDireto,
      expiresAt: agora + 5 * 60_000,
      authMode: 'access_token',
    };
    return cachedDriveToken;
  }

  // 3. Service Account JSON ou Base64 (para Drives Compartilhados do Google Workspace)
  const rawSa = segredo('GOOGLE_SERVICE_ACCOUNT_KEY');
  if (rawSa) {
    const jsonStr = rawSa.trim().startsWith('{') ? rawSa.trim() : atob(rawSa.trim());
    const parsed = JSON.parse(jsonStr);
    if (parsed?.client_email && parsed?.private_key) {
      const token = await assinarJwtServiceAccount(parsed.client_email, parsed.private_key);
      cachedDriveToken = {
        token,
        expiresAt: agora + 50 * 60_000,
        authMode: 'service_account',
      };
      return cachedDriveToken;
    }
  }

  // 4. Fallback opcional na tabela google_agenda_config (caso o painel guarde OAuth central no banco)
  try {
    const { data: cfg } = await admin
      .from('google_agenda_config')
      .select('client_id, client_secret, refresh_token, service_account_email, service_account_key')
      .eq('id', 'default')
      .maybeSingle();

    if (cfg?.refresh_token && cfg?.client_id && cfg?.client_secret) {
      const { token, expiresIn } = await renovarOAuthToken(
        cfg.client_id,
        cfg.client_secret,
        cfg.refresh_token
      );
      cachedDriveToken = {
        token,
        expiresAt: agora + expiresIn * 1000,
        authMode: 'oauth',
      };
      return cachedDriveToken;
    }
    if (cfg?.service_account_email && cfg?.service_account_key) {
      const token = await assinarJwtServiceAccount(
        cfg.service_account_email,
        cfg.service_account_key
      );
      cachedDriveToken = {
        token,
        expiresAt: agora + 50 * 60_000,
        authMode: 'service_account',
      };
      return cachedDriveToken;
    }
  } catch {
    // Tabela google_agenda_config pode não existir em instalações independentes.
  }

  throw new Error(
    'Credenciais do Google Drive não configuradas. Defina GOOGLE_DRIVE_REFRESH_TOKEN + GOOGLE_OAUTH_CLIENT_ID + GOOGLE_OAUTH_CLIENT_SECRET (ou GOOGLE_SERVICE_ACCOUNT_KEY em Drive Compartilhado) nos secrets do Supabase.'
  );
}

// ─── Operações Google Drive API v3 ────────────────────────────────────────────

interface DriveFolderRef {
  id: string;
  name: string;
  webViewLink: string;
}

async function consultarPastaDrivePorId(token: string, folderId: string): Promise<DriveFolderRef> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    folderId
  )}?supportsAllDrives=true&fields=id,name,mimeType,webViewLink,trashed`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new Error(
      `Não foi possível acessar a pasta informada no Google Drive (status ${res.status}). Confira o ID/link e o compartilhamento.`
    );
  }
  const data = await res.json();
  if (data?.trashed) {
    throw new Error('A pasta configurada no Google Drive está na lixeira.');
  }
  if (data?.mimeType && data.mimeType !== 'application/vnd.google-apps.folder') {
    throw new Error('O ID informado não corresponde a uma pasta do Google Drive.');
  }
  return {
    id: String(data.id),
    name: String(data.name || 'Pasta Google Drive'),
    webViewLink:
      typeof data.webViewLink === 'string' && data.webViewLink
        ? data.webViewLink
        : `https://drive.google.com/drive/folders/${data.id}`,
  };
}

async function garantirPastaDrive(
  token: string,
  folderName: string,
  parentId?: string | null
): Promise<DriveFolderRef> {
  const safeName = nomeArquivoSeguro(folderName, 'Prontuarios Veterinarios');
  const escapedName = escaparQueryDrive(safeName);
  let q = `mimeType = 'application/vnd.google-apps.folder' and trashed = false and name = '${escapedName}'`;
  if (parentId && DRIVE_ID_REGEX.test(parentId)) {
    q += ` and '${escaparQueryDrive(parentId)}' in parents`;
  }

  const searchUrl = new URL('https://www.googleapis.com/drive/v3/files');
  searchUrl.searchParams.set('q', q);
  searchUrl.searchParams.set('fields', 'files(id,name,webViewLink)');
  searchUrl.searchParams.set('pageSize', '1');
  searchUrl.searchParams.set('supportsAllDrives', 'true');
  searchUrl.searchParams.set('includeItemsFromAllDrives', 'true');

  const searchRes = await fetch(searchUrl.toString(), {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });

  if (searchRes.ok) {
    const searchData = await searchRes.json();
    const existing = Array.isArray(searchData?.files) ? searchData.files[0] : null;
    if (existing?.id) {
      return {
        id: String(existing.id),
        name: String(existing.name || safeName),
        webViewLink:
          existing.webViewLink || `https://drive.google.com/drive/folders/${existing.id}`,
      };
    }
  }

  const createMeta: Record<string, unknown> = {
    name: safeName,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId && DRIVE_ID_REGEX.test(parentId)) {
    createMeta.parents = [parentId];
  }

  const createRes = await fetch(
    'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify(createMeta),
      signal: AbortSignal.timeout(15_000),
    }
  );

  if (!createRes.ok) {
    const detalhe = await createRes.text().catch(() => '');
    const quotaHint = detalhe.includes('storageQuotaExceeded')
      ? ' Conta de serviço sem cota própria: use OAuth2 Refresh Token ou informe o ID de uma pasta em um Drive Compartilhado.'
      : '';
    let reason = '';
    try {
      const parsed = JSON.parse(detalhe) as { error?: { message?: string } };
      if (parsed?.error?.message) reason = ` (${parsed.error.message.slice(0, 160)})`;
    } catch {
      // ignore
    }
    throw new Error(
      `Falha ao criar pasta no Google Drive (status ${createRes.status})${reason}.${quotaHint}`
    );
  }

  const created = await createRes.json();
  return {
    id: String(created.id),
    name: String(created.name || safeName),
    webViewLink: created.webViewLink || `https://drive.google.com/drive/folders/${created.id}`,
  };
}

async function uploadMultipartDrive(params: {
  token: string;
  folderId: string;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  existingFileId?: string | null;
}): Promise<{ id: string; webViewLink: string }> {
  if (params.bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new Error('Arquivo excede o limite máximo de 25 MB para arquivamento clínico.');
  }

  const safeName = nomeArquivoSeguro(params.fileName, 'anexo.bin');
  const safeMime = mimeSeguro(params.mimeType);
  const boundary = `prontuario_boundary_${crypto.randomUUID().replace(/-/g, '')}`;

  const metadata: Record<string, unknown> = {
    name: safeName,
    mimeType: safeMime,
  };
  const isUpdate = Boolean(params.existingFileId && DRIVE_ID_REGEX.test(params.existingFileId));
  if (!isUpdate) {
    metadata.parents = [params.folderId];
  }

  const encoder = new TextEncoder();
  const preamble = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
      metadata
    )}\r\n--${boundary}\r\nContent-Type: ${safeMime}\r\n\r\n`
  );
  const epilogue = encoder.encode(`\r\n--${boundary}--`);

  const body = new Uint8Array(preamble.byteLength + params.bytes.byteLength + epilogue.byteLength);
  body.set(preamble, 0);
  body.set(params.bytes, preamble.byteLength);
  body.set(epilogue, preamble.byteLength + params.bytes.byteLength);

  const endpoint = isUpdate
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        params.existingFileId!
      )}?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink';

  const res = await fetch(endpoint, {
    method: isUpdate ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${params.token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
    signal: AbortSignal.timeout(45_000),
  });

  if (!res.ok) {
    // Se tentou atualizar um arquivo removido manualmente no Drive, recria na pasta
    if (isUpdate && res.status === 404) {
      return uploadMultipartDrive({ ...params, existingFileId: null });
    }
    const detalhe = await res.text().catch(() => '');
    const quotaHint = detalhe.includes('storageQuotaExceeded')
      ? ' Conta de serviço sem espaço próprio: use OAuth2 Refresh Token ou um Drive Compartilhado.'
      : '';
    throw new Error(`Falha ao enviar arquivo "${safeName}" ao Google Drive (${res.status}).${quotaHint}`);
  }

  const data = await res.json();
  const id = String(data.id);
  return {
    id,
    webViewLink: data.webViewLink || `https://drive.google.com/file/d/${id}/view`,
  };
}

function formatarFichaClinicaTxt(
  rec: Record<string, unknown>,
  pet: Record<string, unknown>,
  tutorNome: string | null
): string {
  const linhas: string[] = [];
  linhas.push('====================================================================');
  linhas.push('                PRONTUÁRIO CLÍNICO VETERINÁRIO                      ');
  linhas.push('====================================================================');
  linhas.push(`ID do Prontuário : ${rec.id}`);
  linhas.push(`Data da Consulta : ${rec.data_consulta || ''}`);
  linhas.push(`Status           : ${rec.status || 'em_andamento'}`);
  linhas.push(`Tipo Atendimento : ${rec.tipo_atendimento || 'consulta'}`);
  linhas.push(`Motivo           : ${rec.motivo_consulta || ''}`);
  linhas.push(`Veterinário(a)   : ${rec.veterinario || '(não informado)'}`);
  linhas.push(`CRMV Responsável : ${rec.crmv_responsavel || '(não informado)'}`);
  linhas.push('');
  linhas.push('--- IDENTIFICAÇÃO DO PACIENTE ---');
  linhas.push(`Paciente (Pet)   : ${pet.nome || 'Pet'}`);
  linhas.push(`Espécie / Raça   : ${pet.especie || ''} / ${pet.raca || 'SRD'}`);
  if (tutorNome) {
    linhas.push(`Tutor            : ${tutorNome}`);
  }
  linhas.push('');

  const anamnese =
    rec.anamnese && typeof rec.anamnese === 'object'
      ? (rec.anamnese as Record<string, unknown>)
      : null;
  if (anamnese && Object.keys(anamnese).length > 0) {
    linhas.push('--- ANAMNESE ---');
    if (anamnese.queixa_principal) linhas.push(`Queixa principal          : ${anamnese.queixa_principal}`);
    if (anamnese.historico_doenca_atual)
      linhas.push(`Histórico doença atual    : ${anamnese.historico_doenca_atual}`);
    if (anamnese.historico_medico_pregresso)
      linhas.push(`Histórico pregresso       : ${anamnese.historico_medico_pregresso}`);
    if (anamnese.vacinacao) linhas.push(`Vacinação em dia          : ${anamnese.vacinacao}`);
    if (anamnese.apetite) linhas.push(`Apetite                   : ${anamnese.apetite}`);
    if (anamnese.urina_fezes) linhas.push(`Urina / Fezes             : ${anamnese.urina_fezes}`);
    linhas.push('');
  }

  const exame =
    rec.exame_fisico && typeof rec.exame_fisico === 'object'
      ? (rec.exame_fisico as Record<string, unknown>)
      : null;
  linhas.push('--- EXAME FÍSICO E SINAIS VITAIS ---');
  if (rec.peso_atual != null || exame?.peso != null)
    linhas.push(`Peso (kg)                 : ${rec.peso_atual ?? exame?.peso}`);
  if (rec.temperatura != null || exame?.temperatura != null)
    linhas.push(`Temperatura (°C)          : ${rec.temperatura ?? exame?.temperatura}`);
  if (rec.frequencia_cardiaca != null || exame?.fc != null)
    linhas.push(`Freq. Cardíaca (bpm)      : ${rec.frequencia_cardiaca ?? exame?.fc}`);
  if (rec.frequencia_respiratoria != null || exame?.fr != null)
    linhas.push(`Freq. Respiratória (mpm)  : ${rec.frequencia_respiratoria ?? exame?.fr}`);
  if (exame) {
    if (exame.tpc != null) linhas.push(`TPC (s)                   : ${exame.tpc}`);
    if (exame.hidratacao) linhas.push(`Hidratação                : ${exame.hidratacao}`);
    if (exame.mucosas) linhas.push(`Mucosas                   : ${exame.mucosas}`);
    if (exame.linfonodos) linhas.push(`Linfonodos                : ${exame.linfonodos}`);
    if (exame.ausculta_cardiaca) linhas.push(`Ausculta cardíaca         : ${exame.ausculta_cardiaca}`);
    if (exame.ausculta_pulmonar) linhas.push(`Ausculta pulmonar         : ${exame.ausculta_pulmonar}`);
    if (exame.palpacao_abdominal) linhas.push(`Palpação abdominal        : ${exame.palpacao_abdominal}`);
    if (exame.outros_achados) linhas.push(`Outros achados            : ${exame.outros_achados}`);
  }
  linhas.push('');

  linhas.push('--- DIAGNÓSTICO E CONDUTA ---');
  if (rec.diagnostico_definitivo || rec.diagnostico) {
    linhas.push(`Diagnóstico definitivo    : ${rec.diagnostico_definitivo || rec.diagnostico}`);
  }
  if (rec.cid_vet) linhas.push(`CID-Vet                   : ${rec.cid_vet}`);
  if (Array.isArray(rec.hipoteses_diagnosticas) && rec.hipoteses_diagnosticas.length > 0) {
    linhas.push(`Hipóteses diagnósticas    : ${rec.hipoteses_diagnosticas.join('; ')}`);
  }
  if (rec.tratamento) linhas.push(`Tratamento / Conduta      :\n${rec.tratamento}`);
  if (rec.medicamentos) linhas.push(`Medicamentos              :\n${rec.medicamentos}`);
  if (rec.observacoes) linhas.push(`Observações               :\n${rec.observacoes}`);
  linhas.push('');

  linhas.push('--- AUDITORIA E ASSINATURA DIGITAL ---');
  linhas.push(`Confirmado em             : ${rec.confirmado_em || '(em revisão)'}`);
  linhas.push(`Hash SHA-256              : ${rec.assinatura_digital || '(não assinado)'}`);
  linhas.push(`Sincronizado em           : ${new Date().toISOString()}`);
  linhas.push('====================================================================');

  return linhas.join('\n');
}

async function verificarVinculoArquivoNoBanco(
  admin: SupabaseClient,
  fileId: string
): Promise<{ permitido: boolean; fileName?: string; mimeType?: string }> {
  // Procura nos prontuários (em anexos JSONB)
  const { data: prontuariosRows } = await admin
    .from('prontuarios')
    .select('anexos')
    .or(`anexos.cs.[{"driveFileId":"${fileId}"}],anexos.cs.[{"url":"gdrive://${fileId}"}]`)
    .limit(1);

  if (Array.isArray(prontuariosRows) && prontuariosRows.length > 0) {
    const anexos = Array.isArray(prontuariosRows[0]?.anexos) ? prontuariosRows[0].anexos : [];
    const encontrado = anexos.find(
      (a: Record<string, unknown>) =>
        a?.driveFileId === fileId || a?.url === `gdrive://${fileId}`
    );
    if (encontrado) {
      return {
        permitido: true,
        fileName: typeof encontrado.name === 'string' ? encontrado.name : undefined,
      };
    }
  }

  // Fallback: rascunhos de IA cujo audio_path já aponta para gdrive://<fileId>
  const { data: draftRows } = await admin
    .from('prontuario_ia_drafts')
    .select('id')
    .eq('audio_path', `gdrive://${fileId}`)
    .limit(1);

  if (Array.isArray(draftRows) && draftRows.length > 0) {
    return { permitido: true };
  }

  return { permitido: false };
}

// ─── Handler HTTP Principal ───────────────────────────────────────────────────

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(request) });
  }
  if (request.method !== 'POST') {
    return jsonResponse(request, { error: 'method_not_allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(request, { error: 'service_unavailable' }, 503);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const user = await autenticarEquipeClinica(request, admin);
  if (!user) {
    return jsonResponse(request, { error: 'unauthorized' }, 401);
  }

  if (!checkRateLimit(user.id)) {
    return jsonResponse(request, { error: 'rate_limit_exceeded' }, 429);
  }

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse(request, { error: 'invalid_json' }, 400);
  }

  const action = textoLimpo(body.action, 40);

  try {
    // ── AÇÃO 1: Testar conexão e pasta raiz no Google Drive ─────────────────
    if (action === 'status') {
      const tokenInfo = await obterTokenGoogleDrive(admin);
      const rawFolder = body.folderId ?? null;
      const folderId = rawFolder ? extrairDriveIdSeguro(rawFolder) : null;
      if (rawFolder && String(rawFolder).trim() !== '' && !folderId) {
        return jsonResponse(
          request,
          { ok: false, error: 'Formato de ID ou link da pasta do Google Drive inválido.' },
          400
        );
      }

      const aboutRes = await fetch(
        'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)',
        {
          headers: { Authorization: `Bearer ${tokenInfo.token}` },
          signal: AbortSignal.timeout(12_000),
        }
      );

      if (!aboutRes.ok) {
        throw new Error(
          `Credencial Google obtida, mas sem acesso à API do Google Drive (status ${aboutRes.status}). Habilite a Google Drive API no Google Cloud e inclua o escopo drive.file ou drive.`
        );
      }

      const aboutData = await aboutRes.json().catch(() => ({}));
      let folderMeta: DriveFolderRef | null = null;
      if (folderId) {
        folderMeta = await consultarPastaDrivePorId(tokenInfo.token, folderId);
      }

      return jsonResponse(request, {
        ok: true,
        connected: true,
        authMode: tokenInfo.authMode,
        accountEmail: aboutData?.user?.emailAddress || null,
        accountName: aboutData?.user?.displayName || null,
        folder: folderMeta,
      });
    }

    // ── AÇÃO 2: Sincronizar prontuário, áudios, transcrições e ficha clínica ─
    if (action === 'sync_record') {
      const recordId = textoLimpo(body.recordId, 64);
      const forceSync = Boolean(body.forceSync);
      if (!UUID_REGEX.test(recordId)) {
        return jsonResponse(request, { error: 'invalid_record_id' }, 400);
      }

      const { data: cfg } = await admin
        .from('prontuario_ia_config')
        .select('drive_mode, drive_folder_id')
        .eq('id', 1)
        .maybeSingle();

      const configuredMode =
        cfg?.drive_mode === 'mirror' || cfg?.drive_mode === 'drive_only'
          ? cfg.drive_mode
          : 'disabled';
      const effectiveMode = configuredMode === 'disabled' && forceSync ? 'mirror' : configuredMode;

      if (effectiveMode === 'disabled') {
        return jsonResponse(request, { ok: true, skipped: true, driveMode: 'disabled' });
      }

      const { data: rec, error: recErr } = await admin
        .from('prontuarios')
        .select('*')
        .eq('id', recordId)
        .maybeSingle();

      if (recErr || !rec) {
        return jsonResponse(request, { error: 'record_not_found' }, 404);
      }

      const { data: pet } = await admin
        .from('pets')
        .select('id, nome, especie, raca, tutor_id')
        .eq('id', rec.pet_id)
        .maybeSingle();

      if (!pet) {
        return jsonResponse(request, { error: 'pet_not_found' }, 404);
      }

      let tutorNome: string | null = null;
      if (typeof pet.tutor_id === 'number') {
        const { data: tutor } = await admin
          .from('dados_cliente')
          .select('nome')
          .eq('id', pet.tutor_id)
          .maybeSingle();
        tutorNome = typeof tutor?.nome === 'string' ? tutor.nome : null;
      }

      const tokenInfo = await obterTokenGoogleDrive(admin);

      // 1. Garante pasta raiz -> pasta do paciente -> pasta da consulta
      const rootFolderIdCfg = extrairDriveIdSeguro(cfg?.drive_folder_id);
      const rootFolder = rootFolderIdCfg
        ? await consultarPastaDrivePorId(tokenInfo.token, rootFolderIdCfg)
        : await garantirPastaDrive(tokenInfo.token, 'Prontuários Veterinários', null);

      const petFolderLabel = `${textoLimpo(pet.nome, 60) || 'Paciente'}${
        tutorNome ? ` - ${textoLimpo(tutorNome, 60)}` : ''
      } (${String(pet.id).slice(0, 8)})`;
      const petFolder = await garantirPastaDrive(tokenInfo.token, petFolderLabel, rootFolder.id);

      const dataCurta = String(rec.data_consulta || new Date().toISOString()).slice(0, 10);
      const consultaLabel = `${dataCurta} - ${
        textoLimpo(rec.motivo_consulta, 50) || 'Consulta'
      } (${String(rec.id).slice(0, 8)})`;
      const consultaFolder = await garantirPastaDrive(
        tokenInfo.token,
        consultaLabel,
        petFolder.id
      );

      const currentAnexos: Array<Record<string, unknown>> = Array.isArray(rec.anexos)
        ? [...rec.anexos]
        : [];
      const prefixoEsperado = `${rec.pet_id}/${rec.id}/`;
      let syncedCount = 0;
      const pathsRemovidosSupabase: string[] = [];

      // 2. Envia cada anexo (áudio, transcrição, exame manual) para a pasta da consulta
      for (let i = 0; i < currentAnexos.length; i++) {
        const item = { ...currentAnexos[i] };
        const rawUrl = typeof item.url === 'string' ? item.url.trim() : '';
        const existingDriveId =
          extrairDriveIdSeguro(item.driveFileId) ||
          (rawUrl.startsWith('gdrive://') ? extrairDriveIdSeguro(rawUrl.slice(9)) : null);

        // Se já está no Drive e o modo mudou para drive_only, limpa eventual resíduo local
        if (existingDriveId) {
          if (
            effectiveMode === 'drive_only' &&
            rawUrl.startsWith(prefixoEsperado) &&
            !rawUrl.includes('..')
          ) {
            pathsRemovidosSupabase.push(rawUrl);
            item.url = `gdrive://${existingDriveId}`;
          }
          item.driveFileId = existingDriveId;
          if (!item.driveWebViewLink) {
            item.driveWebViewLink = `https://drive.google.com/file/d/${existingDriveId}/view`;
          }
          currentAnexos[i] = item;
          continue;
        }

        // Valida fronteira de diretório no bucket medical-files contra Path Traversal
        if (!rawUrl.startsWith(prefixoEsperado) || rawUrl.includes('..')) {
          continue;
        }

        const { data: blobData, error: dlErr } = await admin.storage
          .from('medical-files')
          .download(rawUrl);

        if (dlErr || !blobData) {
          continue;
        }

        const arrayBuf = await blobData.arrayBuffer();
        const fileName = nomeArquivoSeguro(item.name, rawUrl.split('/').pop() || 'arquivo.bin');
        const mimeType =
          blobData.type ||
          (item.type === 'audio'
            ? 'audio/webm'
            : item.type === 'transcript' || item.type === 'txt'
            ? 'text/plain'
            : item.type === 'pdf'
            ? 'application/pdf'
            : 'application/octet-stream');

        const uploaded = await uploadMultipartDrive({
          token: tokenInfo.token,
          folderId: consultaFolder.id,
          fileName,
          mimeType,
          bytes: new Uint8Array(arrayBuf),
        });

        item.driveFileId = uploaded.id;
        item.driveWebViewLink = uploaded.webViewLink;

        if (effectiveMode === 'drive_only') {
          pathsRemovidosSupabase.push(rawUrl);
          item.url = `gdrive://${uploaded.id}`;
        }

        currentAnexos[i] = item;
        syncedCount += 1;
      }

      // 3. Gera/atualiza o documento resumo da ficha clínica (.txt) no Google Drive
      const temConteudoClinico = Boolean(
        rec.confirmado_em ||
          rec.diagnostico_definitivo ||
          rec.diagnostico ||
          rec.tratamento ||
          rec.medicamentos ||
          (rec.anamnese && Object.keys(rec.anamnese as object).length > 0) ||
          (rec.exame_fisico && Object.keys(rec.exame_fisico as object).length > 0)
      );

      if (temConteudoClinico) {
        const resumoTxt = formatarFichaClinicaTxt(rec, pet, tutorNome);
        const resumoBytes = new TextEncoder().encode(resumoTxt);
        const resumoName = `ficha_clinica_${String(rec.id).slice(0, 8)}.txt`;
        const idxExistente = currentAnexos.findIndex((a) => a.origem === 'ficha_clinica');
        const existingFichaDriveId =
          idxExistente >= 0 ? extrairDriveIdSeguro(currentAnexos[idxExistente]?.driveFileId) : null;

        const uploadedFicha = await uploadMultipartDrive({
          token: tokenInfo.token,
          folderId: consultaFolder.id,
          fileName: resumoName,
          mimeType: 'text/plain',
          bytes: resumoBytes,
          existingFileId: existingFichaDriveId,
        });

        const fichaAnexo: Record<string, unknown> = {
          id:
            idxExistente >= 0 && typeof currentAnexos[idxExistente].id === 'string'
              ? currentAnexos[idxExistente].id
              : `ficha_${String(rec.id).slice(0, 8)}`,
          url: `gdrive://${uploadedFicha.id}`,
          name: resumoName,
          type: 'txt',
          origem: 'ficha_clinica',
          uploadedAt: new Date().toISOString(),
          driveFileId: uploadedFicha.id,
          driveWebViewLink: uploadedFicha.webViewLink,
        };

        if (idxExistente >= 0) {
          currentAnexos[idxExistente] = fichaAnexo;
        } else {
          currentAnexos.push(fichaAnexo);
        }
        syncedCount += 1;
      }

      // 4. Persiste metadados atualizados no prontuário
      const { error: updErr } = await admin
        .from('prontuarios')
        .update({
          anexos: currentAnexos,
          drive_folder_id: consultaFolder.id,
          drive_folder_url: consultaFolder.webViewLink,
          updated_at: new Date().toISOString(),
        })
        .eq('id', recordId);

      if (updErr) {
        throw new Error('Falha ao atualizar vínculos do Google Drive no prontuário.');
      }

      // 5. No modo drive_only, remove os arquivos binários do Supabase Storage somente após salvar os links do Drive
      if (effectiveMode === 'drive_only' && pathsRemovidosSupabase.length > 0) {
        await admin.storage.from('medical-files').remove(pathsRemovidosSupabase).catch(() => null);

        // Atualiza rascunhos finalizados para referenciar gdrive:// caso apontem para o path antigo
        for (const item of currentAnexos) {
          if (item.origem === 'audio_consulta' && typeof item.driveFileId === 'string') {
            await admin
              .from('prontuario_ia_drafts')
              .update({
                audio_path: `gdrive://${item.driveFileId}`,
                updated_at: new Date().toISOString(),
              })
              .eq('prontuario_id', recordId)
              .eq('audio_anexo_id', String(item.id || ''));
          }
        }
      }

      return jsonResponse(request, {
        ok: true,
        driveMode: effectiveMode,
        syncedCount,
        driveFolderId: consultaFolder.id,
        driveFolderUrl: consultaFolder.webViewLink,
        anexos: currentAnexos,
      });
    }

    // ── AÇÃO 3: Download autenticado (streaming binário sem tornar público) ──
    if (action === 'download_file') {
      const fileId = extrairDriveIdSeguro(body.fileId);
      if (!fileId) {
        return jsonResponse(request, { error: 'invalid_file_id' }, 400);
      }

      const vinculo = await verificarVinculoArquivoNoBanco(admin, fileId);
      if (!vinculo.permitido) {
        return jsonResponse(request, { error: 'forbidden_file' }, 403);
      }

      const tokenInfo = await obterTokenGoogleDrive(admin);

      const metaRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
          fileId
        )}?supportsAllDrives=true&fields=id,name,mimeType,size`,
        {
          headers: { Authorization: `Bearer ${tokenInfo.token}` },
          signal: AbortSignal.timeout(15_000),
        }
      );

      if (!metaRes.ok) {
        return jsonResponse(
          request,
          { error: 'Arquivo não encontrado no Google Drive.' },
          metaRes.status === 404 ? 404 : 502
        );
      }

      const meta = await metaRes.json();
      if (Number(meta?.size || 0) > MAX_UPLOAD_BYTES) {
        return jsonResponse(request, { error: 'file_too_large' }, 413);
      }

      const mediaRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
          fileId
        )}?alt=media&supportsAllDrives=true`,
        {
          headers: { Authorization: `Bearer ${tokenInfo.token}` },
          signal: AbortSignal.timeout(45_000),
        }
      );

      if (!mediaRes.ok) {
        return jsonResponse(request, { error: 'Falha ao baixar arquivo do Google Drive.' }, 502);
      }

      const safeName = nomeArquivoSeguro(vinculo.fileName || meta?.name, 'arquivo.bin').replace(
        /[^\x20-\x7E]/g,
        '_'
      );
      const realMime = mimeSeguro(meta?.mimeType);
      const bytes = await mediaRes.arrayBuffer();

      return new Response(bytes, {
        status: 200,
        headers: {
          ...buildCorsHeaders(request),
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${safeName}"`,
          'X-Medical-Mime-Type': realMime,
          'X-Medical-File-Name': safeName,
        },
      });
    }

    // ── AÇÃO 4: Exclusão remota no Google Drive (Direito de Eliminação LGPD) ─
    if (action === 'delete_files') {
      const rawList = Array.isArray(body.fileIds) ? body.fileIds.slice(0, 50) : [];
      const validIds = [
        ...new Set(
          rawList
            .map((id) => extrairDriveIdSeguro(id))
            .filter((id): id is string => Boolean(id))
        ),
      ];

      if (validIds.length === 0) {
        return jsonResponse(request, { ok: true, deletedCount: 0 });
      }

      let tokenInfo: CachedDriveToken;
      try {
        tokenInfo = await obterTokenGoogleDrive(admin);
      } catch {
        // Se o Drive não estiver configurado na instalação, ignora silenciosamente
        return jsonResponse(request, { ok: true, deletedCount: 0, skipped: true });
      }

      let deletedCount = 0;
      for (const fid of validIds) {
        const delRes = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
            fid
          )}?supportsAllDrives=true`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${tokenInfo.token}` },
            signal: AbortSignal.timeout(15_000),
          }
        ).catch(() => null);

        if (delRes && (delRes.ok || delRes.status === 404)) {
          deletedCount += 1;
        }
      }

      return jsonResponse(request, { ok: true, deletedCount });
    }

    return jsonResponse(request, { error: 'unknown_action' }, 400);
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Erro interno na integração com o Google Drive.';
    return jsonResponse(request, { ok: false, error: msg }, 500);
  }
});
