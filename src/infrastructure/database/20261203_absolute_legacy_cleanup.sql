-- ==============================================================================
-- HUB ACADEMIA — ABSOLUTE LEGACY CLEANUP MIGRATION (IDEMPOTENT)
-- Fecha: 2026-12-03
-- Propósito:
--   1. Eliminar funciones almacenadas obsoletas del catálogo legacy de cursos
--      y la firma legacy de 6 argumentos de sp_register_user (con password_hash).
--   2. Eliminar de forma segura las 12 tablas legacy fuera de alcance:
--      course_books, course_careers, course_topics, topic_resources,
--      user_book_library, user_course_library, page_views, search_history,
--      web_traffic, topics, courses, careers + enum no referenciado academic_area.
--   3. Eliminar columnas muertas en tablas núcleo:
--      user_flashcards (audio_url_frente, audio_url_dorso, tts_lang_frente, tts_lang_dorso),
--      users (password_hash), user_notes (source_conversation_id).
--   4. Actualizar public.sp_register_user a la firma limpia de 5 parámetros (OAuth).
--   5. Limpiar public.resources para restringirlo estrictamente al Boletín IA
--      ('noticia' y 'paper' con publish_in_bulletin = true).
--   6. Actualizar public.purge_stale_operational_data() sin referencias a
--      web_traffic, search_history ni page_views.
--   7. Reafirmar RLS y permisos explícitos ACT-04 sobre las 13 tablas vigentes.
--
-- NOTA: 100% idempotente. Ejecutar en Supabase SQL Editor tras el merge en main.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. ELIMINACIÓN DE FUNCIONES ALMACENADAS OBSOLETAS
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_all_courses_with_details();
DROP FUNCTION IF EXISTS public.search_courses(text);
DROP FUNCTION IF EXISTS public.find_courses_by_career_category(text);
DROP FUNCTION IF EXISTS public.sp_register_user(uuid, text, text, text, text, text);

-- ------------------------------------------------------------------------------
-- 2. ELIMINACIÓN SEGURA DE LAS 12 TABLAS LEGACY Y ENUM NO REFERENCIADO
-- ------------------------------------------------------------------------------
DROP TABLE IF EXISTS public.course_books CASCADE;
DROP TABLE IF EXISTS public.course_careers CASCADE;
DROP TABLE IF EXISTS public.course_topics CASCADE;
DROP TABLE IF EXISTS public.topic_resources CASCADE;
DROP TABLE IF EXISTS public.user_book_library CASCADE;
DROP TABLE IF EXISTS public.user_course_library CASCADE;
DROP TABLE IF EXISTS public.page_views CASCADE;
DROP TABLE IF EXISTS public.search_history CASCADE;
DROP TABLE IF EXISTS public.web_traffic CASCADE;
DROP TABLE IF EXISTS public.topics CASCADE;
DROP TABLE IF EXISTS public.courses CASCADE;
DROP TABLE IF EXISTS public.careers CASCADE;

-- Limpieza defensiva de secuencias huérfanas si no tenían OWNED BY
DROP SEQUENCE IF EXISTS public.careers_id_seq;
DROP SEQUENCE IF EXISTS public.courses_id_seq;
DROP SEQUENCE IF EXISTS public.topics_id_seq;
DROP SEQUENCE IF EXISTS public.page_views_id_seq;
DROP SEQUENCE IF EXISTS public.search_history_id_seq;

-- Eliminar enum legacy public.academic_area únicamente si no tiene columnas dependientes
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public'
          AND t.typname = 'academic_area'
    ) AND NOT EXISTS (
        SELECT 1
        FROM pg_attribute a
        JOIN pg_type t ON t.oid = a.atttypid
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public'
          AND t.typname = 'academic_area'
          AND a.attnum > 0
          AND NOT a.attisdropped
    ) THEN
        DROP TYPE public.academic_area;
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 3. ELIMINACIÓN DE COLUMNAS MUERTAS EN TABLAS VIGENTES
-- ------------------------------------------------------------------------------
ALTER TABLE public.user_flashcards
    DROP COLUMN IF EXISTS audio_url_frente,
    DROP COLUMN IF EXISTS audio_url_dorso,
    DROP COLUMN IF EXISTS tts_lang_frente,
    DROP COLUMN IF EXISTS tts_lang_dorso;

ALTER TABLE public.users
    DROP COLUMN IF EXISTS password_hash;

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS avatar_url TEXT;

ALTER TABLE public.user_notes
    DROP COLUMN IF EXISTS source_conversation_id;

-- ------------------------------------------------------------------------------
-- 4. RECONSTRUCCIÓN LIMPIA DE public.sp_register_user (5 PARÁMETROS, SIN PASSWORD)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sp_register_user(
    p_id UUID,
    p_name TEXT,
    p_email TEXT,
    p_role TEXT DEFAULT 'student',
    p_avatar_url TEXT DEFAULT NULL
)
RETURNS SETOF public.users AS $$
BEGIN
    RETURN QUERY
    INSERT INTO public.users (
        id, name, email, role, avatar_url,
        subscription_status, subscription_tier,
        usage_count, max_free_limit, last_usage_reset,
        last_free_renewal, created_at, updated_at
    )
    VALUES (
        p_id, p_name, lower(p_email), p_role, p_avatar_url,
        'pending', 'free', 0, 10, CURRENT_DATE, NOW(), NOW(), NOW()
    )
    ON CONFLICT (email)
    DO UPDATE SET
        id = EXCLUDED.id,
        name = COALESCE(NULLIF(TRIM(public.users.name), ''), EXCLUDED.name),
        role = CASE
            WHEN EXCLUDED.role = 'admin' THEN 'admin'
            ELSE public.users.role
        END,
        avatar_url = COALESCE(EXCLUDED.avatar_url, public.users.avatar_url),
        updated_at = NOW()
    RETURNING *;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE EXECUTE ON FUNCTION public.sp_register_user(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sp_register_user(uuid, text, text, text, text) TO service_role;

-- ------------------------------------------------------------------------------
-- 5. SANEAMIENTO DE public.resources PARA BOLETÍN IA ('noticia' y 'paper')
-- ------------------------------------------------------------------------------
ALTER TABLE public.resources
    ADD COLUMN IF NOT EXISTS publish_in_bulletin BOOLEAN NOT NULL DEFAULT true;

DELETE FROM public.resources
WHERE resource_type IS NULL
   OR resource_type NOT IN ('noticia', 'paper')
   OR publish_in_bulletin IS NOT TRUE;

ALTER TABLE public.resources
    ALTER COLUMN resource_type SET DEFAULT 'noticia'::character varying,
    ALTER COLUMN resource_type SET NOT NULL;

ALTER TABLE public.resources
    ALTER COLUMN publish_in_bulletin SET DEFAULT true;

ALTER TABLE public.resources
    DROP CONSTRAINT IF EXISTS check_resource_type;

ALTER TABLE public.resources
    ADD CONSTRAINT check_resource_type
    CHECK (resource_type IN ('noticia', 'paper'));

ALTER TABLE public.resources
    DROP CONSTRAINT IF EXISTS resources_bulletin_type_check;

ALTER TABLE public.resources
    ADD CONSTRAINT resources_bulletin_type_check
    CHECK (publish_in_bulletin = true AND resource_type IN ('noticia', 'paper'));

CREATE INDEX IF NOT EXISTS idx_resources_bulletin_created
    ON public.resources (created_at DESC, id DESC)
    WHERE (publish_in_bulletin AND visible);

-- ------------------------------------------------------------------------------
-- 6. ACTUALIZACIÓN DE public.purge_stale_operational_data() (SIN TABLAS RETIRADAS)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purge_stale_operational_data()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $func$
DECLARE
    v_deleted_sessions INTEGER := 0;
    v_deleted_seen INTEGER := 0;
BEGIN
    -- Sesiones de simulador expiradas y no enviadas (libera payloads JSONB en cascada)
    DELETE FROM public.quiz_sessions
    WHERE expires_at < NOW() - INTERVAL '7 days'
      AND status <> 'submitted';
    GET DIAGNOSTICS v_deleted_sessions = ROW_COUNT;

    -- Historial de preguntas vistas mayor a 7 días (anti-repetición usa ventana de 24h)
    DELETE FROM public.user_question_history
    WHERE seen_at < NOW() - INTERVAL '7 days';
    GET DIAGNOSTICS v_deleted_seen = ROW_COUNT;

    RETURN jsonb_build_object(
        'deleted_quiz_sessions', v_deleted_sessions,
        'deleted_user_question_history', v_deleted_seen,
        'executed_at', NOW()
    );
END;
$func$;

REVOKE EXECUTE ON FUNCTION public.purge_stale_operational_data() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_stale_operational_data() TO service_role;

-- ------------------------------------------------------------------------------
-- 7. REAFIRMACIÓN DE RLS Y PERMISOS EXPLÍCITOS ACT-04 (13 TABLAS VIGENTES)
-- ------------------------------------------------------------------------------
ALTER TABLE public.case_scenarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.decks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_bank ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_session_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_flashcards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_question_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_simulator_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- Lectura pública controlada por RLS (Boletín y mazos públicos)
GRANT SELECT ON TABLE
    public.resources,
    public.decks
TO anon;

-- Tablas operativas de usuario autenticado (protegidas por RLS auth.uid())
REVOKE INSERT, UPDATE, DELETE ON TABLE public.resources FROM anon, authenticated;
GRANT SELECT ON TABLE
    public.resources
TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.decks,
    public.quiz_history,
    public.user_flashcards,
    public.user_notes,
    public.user_question_history,
    public.user_simulator_preferences,
    public.users
TO authenticated;

-- Acceso administrativo completo de backend (service_role) sobre las 13 tablas
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.case_scenarios,
    public.decks,
    public.payment_events,
    public.question_bank,
    public.quiz_history,
    public.quiz_sessions,
    public.quiz_session_questions,
    public.resources,
    public.user_flashcards,
    public.user_notes,
    public.user_question_history,
    public.user_simulator_preferences,
    public.users
TO service_role;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- Aislamiento estricto server-only en claves de examen y ledger de pagos
REVOKE ALL ON TABLE
    public.question_bank,
    public.case_scenarios,
    public.payment_events,
    public.quiz_sessions,
    public.quiz_session_questions
FROM PUBLIC, anon, authenticated;

COMMIT;

-- ------------------------------------------------------------------------------
-- 8. ACTUALIZACIÓN DE ESTADÍSTICAS DEL PLANIFICADOR (FUERA DE TRANSACCIÓN)
-- ------------------------------------------------------------------------------
ANALYZE public.case_scenarios;
ANALYZE public.decks;
ANALYZE public.payment_events;
ANALYZE public.question_bank;
ANALYZE public.quiz_history;
ANALYZE public.quiz_sessions;
ANALYZE public.quiz_session_questions;
ANALYZE public.resources;
ANALYZE public.user_flashcards;
ANALYZE public.user_notes;
ANALYZE public.user_question_history;
ANALYZE public.user_simulator_preferences;
ANALYZE public.users;
