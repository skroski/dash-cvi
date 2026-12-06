-- =============================================================================
-- Correção de registros do Bulário com `especies_contraindicadas` espúrias
-- Causa raiz: o parser CSV antigo (bularioParser.ts) reutilizava `normalizarEspecies()`
-- com fallback ['canina', 'felina'] mesmo quando a coluna `especies_contraindicadas`
-- vinha vazia na importação, marcando fármacos seguros (como Amoxicilina + Clavulanato)
-- como contraindicados para cães e gatos sem motivo clínico.
-- =============================================================================

-- 1. Remove de `especies_contraindicadas` apenas espécies que também constam em
--    `especies_permitidas` quando não há motivo explícito de contraindicação.
update public.receituario_bulario
set especies_contraindicadas = coalesce(
  (
    select array_agg(esp)
    from unnest(public.receituario_bulario.especies_contraindicadas) as esp
    where not (esp = any(public.receituario_bulario.especies_permitidas))
  ),
  array[]::text[]
)
where nullif(trim(coalesce(motivo_contraindicacao_especie, '')), '') is null
  and especies_contraindicadas && especies_permitidas;

-- 2. Garante a configuração clínica correta de Amoxicilina + Clavulanato
--    (permitida em cães e gatos; contraindicada apenas em pequenos mamíferos herbívoros/silvestres).
update public.receituario_bulario
set
  especies_permitidas = array['canina', 'felina'],
  especies_contraindicadas = array['silvestre'],
  motivo_contraindicacao_especie = coalesce(
    nullif(trim(motivo_contraindicacao_especie), ''),
    'Risco severo de disbiose e enterotoxemia fatal em pequenos mamíferos herbívoros (coelhos, roedores).'
  )
where slug = 'amoxicilina-clavulanato'
   or (
     lower(principio_ativo) like '%amoxicilina%'
     and lower(principio_ativo) like '%clavulan%'
     and (
       'canina' = any(especies_contraindicadas)
       or 'felina' = any(especies_contraindicadas)
     )
   );
