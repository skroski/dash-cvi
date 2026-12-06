-- ============================================================================
-- FILA PRESENCIAL: LAYOUT PADRÃO TELA CHEIA + PROPORÇÃO DE VÍDEO NA RPC DA TV
-- Idempotente. Garante tv_video_size em fila_config, define tv_layout padrão
-- como 'tela_cheia' e inclui tv_video_size no retorno público de fila_tv_painel().
-- ============================================================================

alter table public.fila_config
  add column if not exists tv_video_size text not null default '2_3' check (tv_video_size in ('1_3', '1_2', '2_3'));

alter table public.fila_config
  alter column tv_layout set default 'tela_cheia';

create or replace function public.fila_tv_painel()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c public.fila_config;
  v_priv boolean;
  v_atual jsonb;
  v_recentes jsonb;
  v_proximos jsonb;
  v_midias jsonb;
  v_aguardando integer;
begin
  select * into c from public.fila_config where singleton;
  v_priv := coalesce(c.tv_privacidade, false);

  -- O tutor só sai pela TV com tv_mostrar_tutor (e, mesmo assim, só o PRIMEIRO nome). Padrão: pet e senha.
  select jsonb_build_object(
    'id', i.id, 'senha', i.senha, 'chamado_em', i.chamado_em, 'sala', s.nome, 'prioridade', i.prioridade,
    'pet', case when v_priv then null else i.pet_nome end,
    'tutor', case when v_priv or not c.tv_mostrar_tutor then null else nullif(split_part(btrim(i.tutor_nome), ' ', 1), '') end,
    'veterinario', case when v_priv then null else i.veterinario_nome end
  )
  into v_atual
  from public.fila_itens i
  left join public.fila_salas s on s.id = i.sala_id
  where i.status = 'chamado'
  order by i.chamado_em desc nulls last
  limit 1;

  select coalesce(jsonb_agg(r.x order by r.ts desc), '[]'::jsonb)
  into v_recentes
  from (
    select d.x, d.ts
    from (
      select distinct on (i.id) ch.created_at as ts,
             jsonb_build_object('id', i.id, 'senha', i.senha, 'sala', s.nome, 'chamado_em', ch.created_at) as x
      from public.fila_chamadas ch
      join public.fila_itens i on i.id = ch.item_id
      left join public.fila_salas s on s.id = ch.sala_id
      where ch.created_at > now() - interval '12 hours'
        and (v_atual is null or i.id <> (v_atual ->> 'id')::uuid)
      order by i.id, ch.created_at desc
    ) d
    order by d.ts desc
    limit 4
  ) r;

  select coalesce(jsonb_agg(w.x order by w.rk, w.chegada_em, w.id), '[]'::jsonb), max(w.total)
  into v_proximos, v_aguardando
  from (
    select i.id, i.chegada_em, public.fila_rank_prioridade(i.prioridade) as rk,
           count(*) over () as total,
           jsonb_build_object('id', i.id, 'senha', i.senha, 'prioridade', i.prioridade,
                              'pet', case when v_priv then null else i.pet_nome end) as x
    from public.fila_itens i
    where i.status = 'aguardando'
    order by public.fila_rank_prioridade(i.prioridade), i.chegada_em, i.id
    limit 8
  ) w;

  select coalesce(jsonb_agg(
    jsonb_build_object('id', m.id, 'nome', m.nome, 'path', m.arquivo_path, 'url', m.url_externa, 'tamanho', m.tamanho_bytes)
    order by m.ordem, m.created_at
  ), '[]'::jsonb)
  into v_midias
  from public.fila_midias m
  where m.ativo;

  return jsonb_build_object(
    'config', jsonb_build_object(
      'nome', public.fila_nome_exibicao(),
      'subtitulo', c.subtitulo,
      'cor_marca', c.cor_marca,
      'logo_path', c.logo_path,
      'tv_som', c.tv_som,
      'tv_privacidade', c.tv_privacidade,
      'tv_layout', c.tv_layout,
      'tv_video_size', coalesce(c.tv_video_size, '2_3'),
      'tv_video_mudo', c.tv_video_mudo,
      'tv_aviso_segundos', c.tv_aviso_segundos
    ),
    'atual', v_atual,
    'recentes', v_recentes,
    'proximos', v_proximos,
    'aguardando', coalesce(v_aguardando, 0),
    'midias', v_midias,
    'agora', now()
  );
end $$;

grant execute on function public.fila_tv_painel() to anon, authenticated;
