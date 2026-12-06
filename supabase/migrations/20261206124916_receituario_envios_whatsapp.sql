-- ============================================================================
-- Receituário: registro dos envios da receita por WhatsApp.
-- Tabela separada para não alterar a receita já assinada (que tem hash).
-- Cada tentativa gera uma linha (enviado ou falhou). Idempotente.
-- ============================================================================

create table if not exists public.receituario_envios_whatsapp (
  id uuid primary key default gen_random_uuid(),
  prescricao_id uuid not null references public.receituario_prescricoes(id) on delete cascade,
  numero text not null check (numero ~ '^[0-9]{12,15}$'),
  -- 'enviado' = o servidor do WhatsApp aceitou a mensagem (não confirma leitura).
  status text not null check (status in ('enviado', 'falhou')),
  erro text,
  enviado_por uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists receituario_envios_whatsapp_prescricao_idx
  on public.receituario_envios_whatsapp(prescricao_id, created_at desc);

alter table public.receituario_envios_whatsapp enable row level security;

drop policy if exists receituario_envios_whatsapp_leitura on public.receituario_envios_whatsapp;
create policy receituario_envios_whatsapp_leitura on public.receituario_envios_whatsapp
  for select to authenticated
  using ((select public.receituario_sou_equipe()));

drop policy if exists receituario_envios_whatsapp_insercao on public.receituario_envios_whatsapp;
create policy receituario_envios_whatsapp_insercao on public.receituario_envios_whatsapp
  for insert to authenticated
  with check ((select public.receituario_sou_equipe()) and enviado_por = (select auth.uid()));

-- Registro é somente de inclusão: sem update nem delete.
revoke all on public.receituario_envios_whatsapp from anon, authenticated;
grant select, insert on public.receituario_envios_whatsapp to authenticated;
