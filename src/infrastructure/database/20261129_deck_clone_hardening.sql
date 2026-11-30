-- ==============================================================================
-- HUB ACADEMIA — HARDENING DE CLONACIÓN DE MAZOS (IDEMPOTENTE)
-- Fecha: 2026-11-29
-- Propósito:
--   1. Corregir el tipo legacy de `public.decks.cloned_from_id` (INTEGER -> UUID)
--      para referenciar fielmente `public.decks(id)` (UUID) con ON DELETE SET NULL.
--   2. Backfill seguro de clones legacy (`name = '<origen> (Clon)'`) sin colisiones.
--   3. Crear índice único parcial `idx_decks_user_cloned_from_unique` sobre
--      `(user_id, cloned_from_id) WHERE cloned_from_id IS NOT NULL` para bloquear
--      clonaciones duplicadas a nivel de motor PostgreSQL (incluso bajo concurrencia
--      o tras renombrar el mazo).
--   4. Incorporar `public.users.daily_clone_usage` (INTEGER NOT NULL DEFAULT 0)
--      para aplicar el tope atómico e inmutable de 5 clonaciones/día calendario
--      (America/Lima) a todos los usuarios no-admin (Free, Basic, Advanced),
--      inmune a eliminación de mazos y condiciones de carrera.
--
-- NOTA: Ejecutar en Supabase SQL Editor previa aprobación del coordinador.
--       Todas las sentencias son 100% idempotentes.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. MIGRACIÓN SEGURA DE public.decks.cloned_from_id (INTEGER -> UUID)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_data_type TEXT;
BEGIN
    SELECT data_type
      INTO v_data_type
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'decks'
       AND column_name = 'cloned_from_id';

    IF v_data_type IS NULL THEN
        ALTER TABLE public.decks ADD COLUMN cloned_from_id UUID;
    ELSIF v_data_type <> 'uuid' THEN
        -- Columna legacy era INTEGER (incompatible con decks.id UUID) y sin uso efectivo;
        -- convierte a UUID preservando valores UUID válidos y limpiando incompatibles a NULL.
        ALTER TABLE public.decks
            ALTER COLUMN cloned_from_id TYPE UUID
            USING (
                CASE
                    WHEN cloned_from_id IS NOT NULL
                     AND cloned_from_id::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    THEN cloned_from_id::text::uuid
                    ELSE NULL
                END
            );
    END IF;
END $$;

-- Clave foránea referencial con ON DELETE SET NULL para preservar clones personales
-- si un administrador elimina posteriormente el mazo origen de la comunidad.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
          FROM pg_constraint
         WHERE conname = 'decks_cloned_from_id_fkey'
           AND conrelid = 'public.decks'::regclass
    ) THEN
        ALTER TABLE public.decks
            ADD CONSTRAINT decks_cloned_from_id_fkey
            FOREIGN KEY (cloned_from_id)
            REFERENCES public.decks(id)
            ON DELETE SET NULL;
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 2. BACKFILL SEGURO DE CLONES LEGACY (SIN COLISIONES DE UNICIDAD)
-- ------------------------------------------------------------------------------
WITH matched_legacy_clones AS (
    SELECT DISTINCT ON (d.user_id, src.id)
        d.id AS cloned_deck_id,
        src.id AS source_deck_id
    FROM public.decks d
    INNER JOIN public.decks src
        ON src.is_public = true
       AND d.id <> src.id
       AND d.name = LEFT(src.name, 93) || ' (Clon)'
    WHERE d.cloned_from_id IS NULL
      AND d.user_id IS NOT NULL
      AND NOT EXISTS (
          SELECT 1
            FROM public.decks existing
           WHERE existing.user_id = d.user_id
             AND existing.cloned_from_id = src.id
      )
    ORDER BY d.user_id, src.id, d.created_at ASC
)
UPDATE public.decks target
   SET cloned_from_id = m.source_deck_id
  FROM matched_legacy_clones m
 WHERE target.id = m.cloned_deck_id
   AND target.cloned_from_id IS NULL;

-- ------------------------------------------------------------------------------
-- 3. ÍNDICES DE INTEGRIDAD ANTI-DUPLICADOS Y AUDITORÍA DE CLONES
-- ------------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS idx_decks_user_cloned_from_unique
    ON public.decks USING btree (user_id, cloned_from_id)
    WHERE (cloned_from_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_decks_user_cloned_created
    ON public.decks USING btree (user_id, created_at DESC)
    WHERE (cloned_from_id IS NOT NULL);

-- ------------------------------------------------------------------------------
-- 4. CONTADOR DIARIO ATÓMICO DE CLONACIONES EN public.users
-- ------------------------------------------------------------------------------
ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS daily_clone_usage INTEGER NOT NULL DEFAULT 0;

-- Sincronizar el contador del día calendario actual (America/Lima) para cuentas
-- que ya hayan clonado hoy antes de ejecutar la migración.
WITH today_clones AS (
    SELECT
        user_id,
        COUNT(*)::int AS clones_today
    FROM public.decks
    WHERE user_id IS NOT NULL
      AND (cloned_from_id IS NOT NULL OR name LIKE '% (Clon)')
      AND (created_at AT TIME ZONE 'America/Lima')::date = (NOW() AT TIME ZONE 'America/Lima')::date
    GROUP BY user_id
)
UPDATE public.users u
   SET daily_clone_usage = GREATEST(COALESCE(u.daily_clone_usage, 0), tc.clones_today)
  FROM today_clones tc
 WHERE u.id = tc.user_id;

-- ------------------------------------------------------------------------------
-- 5. CUMPLIMIENTO ACT-04 (RLS + GRANTS EXPLÍCITOS INTACTOS)
-- ------------------------------------------------------------------------------
ALTER TABLE public.decks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.decks TO authenticated, service_role;
GRANT SELECT ON TABLE public.decks TO anon;
GRANT SELECT, UPDATE ON TABLE public.users TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.users TO service_role;

COMMIT;

ANALYZE public.decks;
ANALYZE public.users;
