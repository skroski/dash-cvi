-- ============================================================================
-- INTEGRAÇÃO GOOGLE DRIVE PARA PRONTUÁRIO COM IA (SINGLE-TENANT)
-- Suporta:
--   - drive_mode em public.prontuario_ia_config:
--       'disabled'   -> Somente Supabase Storage (padrão)
--       'mirror'     -> Espelhamento / Backup automático no Google Drive
--       'drive_only' -> Armazenamento definitivo no Google Drive (remove do Supabase após envio)
--   - drive_folder_id em public.prontuario_ia_config (pasta raiz opcional no Google Drive)
--   - drive_folder_id e drive_folder_url em public.prontuarios (pasta da consulta no Drive)
--   - Atualização das rotinas LGPD (expurgo por retenção e eliminação por consulta)
--     retornando também os IDs de arquivos do Google Drive para remoção remota segura.
-- ============================================================================

-- 1. Colunas de configuração do Google Drive em public.prontuario_ia_config
alter table public.prontuario_ia_config
  add column if not exists drive_mode text not null default 'disabled';

alter table public.prontuario_ia_config
  add column if not exists drive_folder_id text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'prontuario_ia_config_drive_mode_check'
  ) then
    alter table public.prontuario_ia_config
      add constraint prontuario_ia_config_drive_mode_check
      check (drive_mode in ('disabled', 'mirror', 'drive_only'));
  end if;
end $$;

-- 2. Metadados da pasta da consulta no Google Drive em public.prontuarios
alter table public.prontuarios
  add column if not exists drive_folder_id text;

alter table public.prontuarios
  add column if not exists drive_folder_url text;

-- 3. Atualiza o default informativo de operadores na tabela de consentimentos
alter table public.prontuario_consentimentos
  alter column operadores_informados
  set default 'Groq Inc. (Whisper), OpenAI OpCo, LLC (GPT) e Google LLC (Google Drive, quando habilitado) — processamento/armazenamento internacional nos EUA';

-- 4. Rotina LGPD de retenção atualizada para coletar paths locais e IDs do Google Drive
create or replace function public.expurgar_dados_ia_prontuario(p_dias integer default 90)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_corte timestamptz := now() - make_interval(days => greatest(1, coalesce(p_dias, 90)));
  v_paths text[];
  v_drive_ids text[];
  v_prontuario_ids uuid[];
  v_count integer := 0;
begin
  if not public.prontuario_sou_equipe() then
    raise exception 'Acesso negado.';
  end if;

  -- Prontuários vinculados aos rascunhos expirados
  select coalesce(array_agg(distinct prontuario_id), '{}'::uuid[])
  into v_prontuario_ids
  from public.prontuario_ia_drafts
  where created_at < v_corte
    and status in ('committed', 'error')
    and (transcript is not null or audio_path is not null);

  -- Caminhos no bucket medical-files (exclui referências gdrive:// e http)
  select coalesce(array_agg(distinct p), '{}'::text[])
  into v_paths
  from (
    select audio_path as p
    from public.prontuario_ia_drafts
    where created_at < v_corte
      and status in ('committed', 'error')
      and audio_path is not null
      and audio_path not like 'gdrive://%'
      and audio_path not like 'http%'
    union
    select elem->>'url' as p
    from public.prontuarios pr,
         lateral jsonb_array_elements(coalesce(pr.anexos, '[]'::jsonb)) as elem
    where pr.id = any(v_prontuario_ids)
      and (
        coalesce(elem->>'origem', '') in ('audio_consulta', 'transcricao')
        or coalesce(elem->>'type', '') in ('audio', 'transcript')
      )
      and coalesce(elem->>'url', '') <> ''
      and coalesce(elem->>'url', '') not like 'gdrive://%'
      and coalesce(elem->>'url', '') not like 'http%'
  ) sub
  where p is not null and btrim(p) <> '';

  -- IDs de arquivos de áudio/transcrição no Google Drive vinculados aos rascunhos expirados
  select coalesce(array_agg(distinct fid), '{}'::text[])
  into v_drive_ids
  from (
    select substring(audio_path from '^gdrive://([A-Za-z0-9_-]+)$') as fid
    from public.prontuario_ia_drafts
    where created_at < v_corte
      and status in ('committed', 'error')
      and audio_path like 'gdrive://%'
    union
    select coalesce(
      nullif(btrim(elem->>'driveFileId'), ''),
      substring(coalesce(elem->>'url', '') from '^gdrive://([A-Za-z0-9_-]+)$')
    ) as fid
    from public.prontuarios pr,
         lateral jsonb_array_elements(coalesce(pr.anexos, '[]'::jsonb)) as elem
    where pr.id = any(v_prontuario_ids)
      and (
        coalesce(elem->>'origem', '') in ('audio_consulta', 'transcricao')
        or coalesce(elem->>'type', '') in ('audio', 'transcript')
      )
  ) sub
  where fid is not null and btrim(fid) <> '';

  update public.prontuario_ia_drafts
  set
    transcript = null,
    audio_path = null,
    payload = case when payload is not null then payload - 'transcript' - '_evidence' else null end,
    updated_at = now()
  where created_at < v_corte
    and status in ('committed', 'error')
    and (transcript is not null or audio_path is not null);

  get diagnostics v_count = row_count;

  -- Remove anexos de áudio/transcrição expirados dos prontuários atingidos, preservando o registro clínico e exames manuais
  if coalesce(array_length(v_prontuario_ids, 1), 0) > 0 then
    update public.prontuarios pr
    set
      anexos = coalesce(
        (
          select jsonb_agg(elem)
          from jsonb_array_elements(coalesce(pr.anexos, '[]'::jsonb)) as elem
          where coalesce(elem->>'origem', '') not in ('audio_consulta', 'transcricao')
            and coalesce(elem->>'type', '') not in ('audio', 'transcript')
        ),
        '[]'::jsonb
      ),
      updated_at = now()
    where pr.id = any(v_prontuario_ids);
  end if;

  return jsonb_build_object(
    'expurgados', v_count,
    'audio_paths_para_remover', to_jsonb(v_paths),
    'drive_file_ids_para_remover', to_jsonb(v_drive_ids),
    'corte', v_corte
  );
end;
$$;

revoke all on function public.expurgar_dados_ia_prontuario(integer) from public, anon;
grant execute on function public.expurgar_dados_ia_prontuario(integer) to authenticated;

-- 5. Direito de eliminação LGPD atualizado para retornar também IDs do Google Drive
create or replace function public.eliminar_audio_transcricao_consulta(p_prontuario_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_paths text[];
  v_drive_ids text[];
  v_anexos_filtrados jsonb;
begin
  if not public.prontuario_sou_equipe() then
    raise exception 'Acesso negado.';
  end if;

  select coalesce(array_agg(distinct p), '{}'::text[])
  into v_paths
  from (
    select audio_path as p
    from public.prontuario_ia_drafts
    where prontuario_id = p_prontuario_id
      and audio_path is not null
      and audio_path not like 'gdrive://%'
      and audio_path not like 'http%'
    union
    select elem->>'url' as p
    from public.prontuarios pr,
         lateral jsonb_array_elements(coalesce(pr.anexos, '[]'::jsonb)) as elem
    where pr.id = p_prontuario_id
      and (
        coalesce(elem->>'origem', '') in ('audio_consulta', 'transcricao')
        or coalesce(elem->>'type', '') in ('audio', 'transcript')
      )
      and coalesce(elem->>'url', '') <> ''
      and coalesce(elem->>'url', '') not like 'gdrive://%'
      and coalesce(elem->>'url', '') not like 'http%'
  ) sub
  where p is not null and btrim(p) <> '';

  select coalesce(array_agg(distinct fid), '{}'::text[])
  into v_drive_ids
  from (
    select substring(audio_path from '^gdrive://([A-Za-z0-9_-]+)$') as fid
    from public.prontuario_ia_drafts
    where prontuario_id = p_prontuario_id
      and audio_path like 'gdrive://%'
    union
    select coalesce(
      nullif(btrim(elem->>'driveFileId'), ''),
      substring(coalesce(elem->>'url', '') from '^gdrive://([A-Za-z0-9_-]+)$')
    ) as fid
    from public.prontuarios pr,
         lateral jsonb_array_elements(coalesce(pr.anexos, '[]'::jsonb)) as elem
    where pr.id = p_prontuario_id
      and (
        coalesce(elem->>'origem', '') in ('audio_consulta', 'transcricao')
        or coalesce(elem->>'type', '') in ('audio', 'transcript')
      )
  ) sub
  where fid is not null and btrim(fid) <> '';

  update public.prontuario_ia_drafts
  set
    transcript = null,
    audio_path = null,
    payload = case when payload is not null then payload - 'transcript' - '_evidence' else null end,
    updated_at = now()
  where prontuario_id = p_prontuario_id;

  select coalesce(
    jsonb_agg(elem) filter (
      where coalesce(elem->>'origem', '') not in ('audio_consulta', 'transcricao')
        and coalesce(elem->>'type', '') not in ('audio', 'transcript')
    ),
    '[]'::jsonb
  )
  into v_anexos_filtrados
  from public.prontuarios p,
       lateral jsonb_array_elements(coalesce(p.anexos, '[]'::jsonb)) as elem
  where p.id = p_prontuario_id;

  update public.prontuarios
  set anexos = coalesce(v_anexos_filtrados, '[]'::jsonb), updated_at = now()
  where id = p_prontuario_id;

  return jsonb_build_object(
    'ok', true,
    'prontuario_id', p_prontuario_id,
    'audio_paths_removidos', to_jsonb(v_paths),
    'drive_file_ids_removidos', to_jsonb(v_drive_ids)
  );
end;
$$;

revoke all on function public.eliminar_audio_transcricao_consulta(uuid) from public, anon;
grant execute on function public.eliminar_audio_transcricao_consulta(uuid) to authenticated;
