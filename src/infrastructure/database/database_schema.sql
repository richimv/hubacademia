-- ==============================================================================
-- HUB ACADEMIA - MASTER PRODUCTION DATABASE SCHEMA (SUPABASE POSTGRESQL 15+)
-- Crisp 13-Table Architecture (12 Core Tables + Bulletin-Only `resources`)
-- Updated: 2026-12-03
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. EXTENSIONS & IMMUTABLE WRAPPERS
-- ------------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS "fuzzystrmatch" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "pg_stat_statements" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "pg_trgm" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "plpgsql" WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS "supabase_vault" WITH SCHEMA vault;
CREATE EXTENSION IF NOT EXISTS "unaccent" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.f_unaccent(text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE STRICT
SET search_path = public, extensions, pg_temp
AS $func$
    SELECT extensions.unaccent($1);
$func$;

-- ------------------------------------------------------------------------------
-- 2. TABLE DEFINITIONS & PRIMARY KEYS (13 SURVIVING CORE TABLES)
-- ------------------------------------------------------------------------------

-- 1. Table: public.users
CREATE TABLE IF NOT EXISTS public.users (
    id UUID NOT NULL,
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL,
    avatar_url TEXT,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT now(),
    subscription_status VARCHAR(50) DEFAULT 'pending'::character varying,
    subscription_tier VARCHAR(50) DEFAULT 'free'::character varying,
    subscription_expires_at TIMESTAMPTZ,
    payment_id VARCHAR(255) DEFAULT NULL::character varying,
    usage_count INTEGER DEFAULT 0,
    max_free_limit INTEGER DEFAULT 50,
    monthly_flashcards_usage INTEGER DEFAULT 0,
    daily_ai_usage INTEGER DEFAULT 0,
    daily_simulator_usage INTEGER DEFAULT 0,
    daily_import_usage INTEGER DEFAULT 0,
    daily_clone_usage INTEGER NOT NULL DEFAULT 0,
    daily_rag_usage INTEGER DEFAULT 0,
    last_usage_reset DATE,
    last_free_renewal TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    last_name_change_at TIMESTAMPTZ,
    CONSTRAINT users_pkey PRIMARY KEY (id)
);

-- 2. Table: public.case_scenarios
CREATE TABLE IF NOT EXISTS public.case_scenarios (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    code VARCHAR(100) UNIQUE,
    title VARCHAR(255),
    description_text TEXT DEFAULT ''::text,
    image_url TEXT,
    domain VARCHAR(50) DEFAULT 'education'::character varying,
    target VARCHAR(100),
    topic VARCHAR(100) DEFAULT 'General'::character varying,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    CONSTRAINT case_scenarios_pkey PRIMARY KEY (id)
);

-- 3. Table: public.question_bank
CREATE TABLE IF NOT EXISTS public.question_bank (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    domain VARCHAR(255) DEFAULT 'GENERAL'::character varying,
    topic VARCHAR(100) NOT NULL,
    difficulty VARCHAR(50) DEFAULT 'Senior'::character varying,
    question_text TEXT NOT NULL,
    options JSONB NOT NULL,
    correct_option_index INTEGER NOT NULL,
    explanation TEXT,
    times_used INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now(),
    question_hash TEXT,
    image_url TEXT,
    target VARCHAR(255),
    career VARCHAR(100),
    subtopic VARCHAR(255),
    explanation_image_url TEXT,
    case_id UUID REFERENCES public.case_scenarios(id) ON DELETE SET NULL,
    case_order INTEGER DEFAULT 1,
    CONSTRAINT question_bank_pkey PRIMARY KEY (id)
);

-- 4. Table: public.quiz_history
CREATE TABLE IF NOT EXISTS public.quiz_history (
    id UUID DEFAULT uuid_generate_v4() NOT NULL,
    user_id UUID NOT NULL,
    topic VARCHAR(100) NOT NULL,
    difficulty VARCHAR(20) DEFAULT 'ENAM'::character varying,
    score INTEGER NOT NULL,
    total_questions INTEGER NOT NULL,
    weak_points text[],
    created_at TIMESTAMPTZ DEFAULT now(),
    area_stats JSONB DEFAULT '{}'::jsonb,
    target VARCHAR(50),
    career VARCHAR(100),
    source_session_id UUID,
    CONSTRAINT quiz_history_pkey PRIMARY KEY (id)
);

-- 5. Table: public.quiz_sessions (server-authoritative simulator sessions)
CREATE TABLE IF NOT EXISTS public.quiz_sessions (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    user_id UUID,
    domain VARCHAR(20) NOT NULL,
    status VARCHAR(20) DEFAULT 'active' NOT NULL,
    expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '24 hours') NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    completed_at TIMESTAMPTZ,
    submitted_at TIMESTAMPTZ,
    quiz_history_id UUID,
    CONSTRAINT quiz_sessions_pkey PRIMARY KEY (id),
    CONSTRAINT quiz_sessions_domain_check CHECK (domain IN ('medicine', 'education')),
    CONSTRAINT quiz_sessions_status_check CHECK (status IN ('active', 'completed', 'submitted')),
    CONSTRAINT quiz_sessions_history_id_fkey FOREIGN KEY (quiz_history_id) REFERENCES public.quiz_history(id) ON DELETE SET NULL
);

-- 6. Table: public.quiz_session_questions
CREATE TABLE IF NOT EXISTS public.quiz_session_questions (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    session_id UUID NOT NULL,
    bank_question_id UUID,
    position INTEGER NOT NULL,
    public_payload JSONB NOT NULL,
    answer_payload JSONB NOT NULL,
    selected_option_index INTEGER,
    is_correct BOOLEAN,
    answered_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL,
    CONSTRAINT quiz_session_questions_pkey PRIMARY KEY (id),
    CONSTRAINT quiz_session_questions_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.quiz_sessions(id) ON DELETE CASCADE,
    CONSTRAINT quiz_session_questions_position_unique UNIQUE (session_id, position),
    CONSTRAINT quiz_session_questions_position_check CHECK (position >= 0),
    CONSTRAINT quiz_session_questions_answer_consistency CHECK (
        (selected_option_index IS NULL AND is_correct IS NULL AND answered_at IS NULL)
        OR
        (selected_option_index IS NOT NULL AND is_correct IS NOT NULL AND answered_at IS NOT NULL)
    )
);

-- 7. Table: public.user_question_history
CREATE TABLE IF NOT EXISTS public.user_question_history (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    user_id UUID,
    question_id UUID,
    seen_at TIMESTAMP DEFAULT now(),
    times_seen INTEGER DEFAULT 1,
    CONSTRAINT user_question_history_pkey PRIMARY KEY (id)
);

-- 8. Table: public.user_simulator_preferences
CREATE TABLE IF NOT EXISTS public.user_simulator_preferences (
    user_id UUID NOT NULL,
    domain VARCHAR(50) NOT NULL,
    config_json JSONB DEFAULT '{}'::jsonb NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT now(),
    CONSTRAINT user_simulator_preferences_pkey PRIMARY KEY (user_id, domain)
);

-- 9. Table: public.decks
CREATE TABLE IF NOT EXISTS public.decks (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    user_id UUID,
    name VARCHAR(100) NOT NULL,
    type VARCHAR(20) DEFAULT 'USER'::character varying,
    source_module VARCHAR(50) DEFAULT 'MANUAL'::character varying,
    icon VARCHAR(50) DEFAULT '📚'::character varying,
    created_at TIMESTAMPTZ DEFAULT now(),
    parent_id UUID,
    description TEXT,
    is_public BOOLEAN DEFAULT false,
    cloned_from_id UUID,
    likes_count INTEGER DEFAULT 0,
    saves_count INTEGER DEFAULT 0,
    color VARCHAR(50) DEFAULT NULL::character varying,
    category VARCHAR(50) DEFAULT 'General'::character varying,
    updated_at TIMESTAMPTZ DEFAULT now(),
    CONSTRAINT decks_pkey PRIMARY KEY (id)
);

-- 10. Table: public.user_flashcards
CREATE TABLE IF NOT EXISTS public.user_flashcards (
    id UUID DEFAULT uuid_generate_v4() NOT NULL,
    user_id UUID,
    front_content TEXT NOT NULL,
    back_content TEXT NOT NULL,
    topic VARCHAR(100),
    source_quiz_id UUID,
    repetition_number INTEGER DEFAULT 0,
    easiness_factor REAL DEFAULT 2.5,
    interval_days INTEGER DEFAULT 0,
    last_reviewed_at TIMESTAMPTZ,
    next_review_at TIMESTAMPTZ DEFAULT now(),
    created_at TIMESTAMPTZ DEFAULT now(),
    deck_id UUID,
    sort_order INTEGER DEFAULT 0,
    last_quality INTEGER DEFAULT 0,
    image_url TEXT,
    explanation_image_url TEXT,
    is_template BOOLEAN DEFAULT false,
    hide_text_frente BOOLEAN DEFAULT false,
    hide_text_dorso BOOLEAN DEFAULT false,
    CONSTRAINT user_flashcards_pkey PRIMARY KEY (id)
);

-- 11. Table: public.user_notes
CREATE TABLE IF NOT EXISTS public.user_notes (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY NOT NULL,
    user_id UUID NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    source_type TEXT DEFAULT 'manual'::text,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    color VARCHAR(50) DEFAULT NULL::character varying,
    CONSTRAINT user_notes_pkey PRIMARY KEY (id)
);

-- 12. Table: public.payment_events
CREATE TABLE IF NOT EXISTS public.payment_events (
    payment_id TEXT PRIMARY KEY,
    user_id UUID NOT NULL,
    plan_id TEXT NOT NULL,
    amount NUMERIC(12, 2) NOT NULL,
    status TEXT DEFAULT 'processing'::text NOT NULL,
    received_at TIMESTAMPTZ DEFAULT now() NOT NULL,
    processed_at TIMESTAMPTZ,
    error_message TEXT,
    CONSTRAINT payment_events_status_check CHECK (status = ANY (ARRAY['processing'::text, 'processed'::text, 'failed'::text]))
);

-- 13. Table: public.resources (Boletín IA — strictly 'noticia' & 'paper')
CREATE TABLE IF NOT EXISTS public.resources (
    id INTEGER GENERATED BY DEFAULT AS IDENTITY NOT NULL,
    resource_id VARCHAR(50) NOT NULL,
    title VARCHAR(255) NOT NULL,
    author VARCHAR(255),
    url TEXT,
    image_url TEXT,
    resource_type VARCHAR(50) DEFAULT 'noticia'::character varying NOT NULL,
    is_premium BOOLEAN DEFAULT false,
    content_html TEXT,
    publish_in_bulletin BOOLEAN NOT NULL DEFAULT true,
    visible BOOLEAN DEFAULT true,
    open_directly BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT resources_pkey PRIMARY KEY (id),
    CONSTRAINT check_resource_type CHECK (resource_type IN ('noticia', 'paper')),
    CONSTRAINT resources_bulletin_type_check CHECK (publish_in_bulletin = true AND resource_type IN ('noticia', 'paper'))
);

-- ------------------------------------------------------------------------------
-- 3. FOREIGN KEYS & REFERENTIAL CONSTRAINTS
-- ------------------------------------------------------------------------------
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'decks_parent_id_fkey') THEN
        ALTER TABLE public.decks ADD CONSTRAINT decks_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.decks(id) ON DELETE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'decks_cloned_from_id_fkey') THEN
        ALTER TABLE public.decks ADD CONSTRAINT decks_cloned_from_id_fkey FOREIGN KEY (cloned_from_id) REFERENCES public.decks(id) ON DELETE SET NULL;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'decks_user_id_fkey') THEN
        ALTER TABLE public.decks ADD CONSTRAINT decks_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quiz_history_user_id_fkey') THEN
        ALTER TABLE public.quiz_history ADD CONSTRAINT quiz_history_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quiz_sessions_user_id_fkey') THEN
        ALTER TABLE public.quiz_sessions ADD CONSTRAINT quiz_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_flashcards_deck_id_fkey') THEN
        ALTER TABLE public.user_flashcards ADD CONSTRAINT user_flashcards_deck_id_fkey FOREIGN KEY (deck_id) REFERENCES public.decks(id) ON DELETE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_flashcards_user_id_fkey') THEN
        ALTER TABLE public.user_flashcards ADD CONSTRAINT user_flashcards_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_notes_user_id_fkey') THEN
        ALTER TABLE public.user_notes ADD CONSTRAINT user_notes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_question_history_question_id_fkey') THEN
        ALTER TABLE public.user_question_history ADD CONSTRAINT user_question_history_question_id_fkey FOREIGN KEY (question_id) REFERENCES public.question_bank(id) ON DELETE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_question_history_user_id_fkey') THEN
        ALTER TABLE public.user_question_history ADD CONSTRAINT user_question_history_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_simulator_preferences_user_id_fkey') THEN
        ALTER TABLE public.user_simulator_preferences ADD CONSTRAINT user_simulator_preferences_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY (RLS) POLICIES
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

DROP POLICY IF EXISTS "Users manage own decks" ON public.decks;
CREATE POLICY "Users manage own decks" ON public.decks
    AS PERMISSIVE
    FOR ALL
    TO authenticated
    USING ((auth.uid() = user_id))
    WITH CHECK ((auth.uid() = user_id));

DROP POLICY IF EXISTS "Public Read Decks" ON public.decks;
CREATE POLICY "Public Read Decks" ON public.decks
    AS PERMISSIVE
    FOR SELECT
    TO anon, authenticated
    USING (is_public = true);

DROP POLICY IF EXISTS "Users insert own history" ON public.quiz_history;
CREATE POLICY "Users insert own history" ON public.quiz_history
    AS PERMISSIVE
    FOR INSERT
    TO authenticated
    WITH CHECK ((auth.uid() = user_id));

DROP POLICY IF EXISTS "Users view own history" ON public.quiz_history;
CREATE POLICY "Users view own history" ON public.quiz_history
    AS PERMISSIVE
    FOR SELECT
    TO authenticated
    USING ((auth.uid() = user_id));

DROP POLICY IF EXISTS "Public Read Resources" ON public.resources;
CREATE POLICY "Public Read Resources" ON public.resources
    AS PERMISSIVE
    FOR SELECT
    TO anon, authenticated
    USING (visible = true AND publish_in_bulletin = true);

DROP POLICY IF EXISTS "Users manage own flashcards" ON public.user_flashcards;
CREATE POLICY "Users manage own flashcards" ON public.user_flashcards
    AS PERMISSIVE
    FOR ALL
    TO authenticated
    USING ((auth.uid() = user_id))
    WITH CHECK ((auth.uid() = user_id));

DROP POLICY IF EXISTS "Usuarios pueden borrar sus propias notas" ON public.user_notes;
CREATE POLICY "Usuarios pueden borrar sus propias notas" ON public.user_notes
    AS PERMISSIVE
    FOR DELETE
    TO authenticated
    USING ((auth.uid() = user_id));

DROP POLICY IF EXISTS "Usuarios pueden crear sus propias notas" ON public.user_notes;
CREATE POLICY "Usuarios pueden crear sus propias notas" ON public.user_notes
    AS PERMISSIVE
    FOR INSERT
    TO authenticated
    WITH CHECK ((auth.uid() = user_id));

DROP POLICY IF EXISTS "Usuarios pueden editar sus propias notas" ON public.user_notes;
CREATE POLICY "Usuarios pueden editar sus propias notas" ON public.user_notes
    AS PERMISSIVE
    FOR UPDATE
    TO authenticated
    USING ((auth.uid() = user_id))
    WITH CHECK ((auth.uid() = user_id));

DROP POLICY IF EXISTS "Usuarios pueden ver sus propias notas" ON public.user_notes;
CREATE POLICY "Usuarios pueden ver sus propias notas" ON public.user_notes
    AS PERMISSIVE
    FOR SELECT
    TO authenticated
    USING ((auth.uid() = user_id));

DROP POLICY IF EXISTS "Users can manage own question history" ON public.user_question_history;
CREATE POLICY "Users can manage own question history" ON public.user_question_history
    AS PERMISSIVE
    FOR ALL
    TO authenticated
    USING ((auth.uid() = user_id))
    WITH CHECK ((auth.uid() = user_id));

DROP POLICY IF EXISTS "Users manage own preferences" ON public.user_simulator_preferences;
CREATE POLICY "Users manage own preferences" ON public.user_simulator_preferences
    AS PERMISSIVE
    FOR ALL
    TO authenticated
    USING ((auth.uid() = user_id))
    WITH CHECK ((auth.uid() = user_id));

DROP POLICY IF EXISTS "Users can update own profile" ON public.users;
CREATE POLICY "Users can update own profile" ON public.users
    AS PERMISSIVE
    FOR UPDATE
    TO authenticated
    USING ((auth.uid() = id))
    WITH CHECK ((auth.uid() = id));

DROP POLICY IF EXISTS "Users can view own profile" ON public.users;
CREATE POLICY "Users can view own profile" ON public.users
    AS PERMISSIVE
    FOR SELECT
    TO authenticated
    USING ((auth.uid() = id));

-- ------------------------------------------------------------------------------
-- 5. PERFORMANCE & UNIQUE INDEXES
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_case_scenarios_domain_target_topic ON public.case_scenarios USING btree (domain, target, topic);
CREATE UNIQUE INDEX IF NOT EXISTS case_scenarios_code_key ON public.case_scenarios USING btree (code);
CREATE INDEX IF NOT EXISTS idx_case_scenarios_title_trgm ON public.case_scenarios USING gin (title extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_case_scenarios_code_trgm ON public.case_scenarios USING gin (code extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_decks_public_category ON public.decks USING btree (is_public, category) WHERE (is_public = true);
CREATE INDEX IF NOT EXISTS idx_decks_user_parent ON public.decks USING btree (user_id, parent_id, type);
CREATE UNIQUE INDEX IF NOT EXISTS idx_decks_user_cloned_from_unique ON public.decks USING btree (user_id, cloned_from_id) WHERE (cloned_from_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_decks_user_cloned_created ON public.decks USING btree (user_id, created_at DESC) WHERE (cloned_from_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_payment_events_user_id ON public.payment_events USING btree (user_id, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_qbank_topic ON public.question_bank USING btree (topic);
CREATE INDEX IF NOT EXISTS idx_question_bank_career ON public.question_bank USING btree (career);
CREATE INDEX IF NOT EXISTS idx_question_bank_case_id_order ON public.question_bank USING btree (case_id, case_order ASC);
CREATE INDEX IF NOT EXISTS idx_question_bank_created_at ON public.question_bank USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_question_bank_domain_created_at ON public.question_bank USING btree (domain, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_question_bank_simulator_lookup ON public.question_bank USING btree (domain, target, difficulty, topic);
CREATE INDEX IF NOT EXISTS idx_question_bank_domain_topic_unaccent ON public.question_bank USING btree (domain, public.f_unaccent(upper((topic)::text)));
CREATE INDEX IF NOT EXISTS idx_question_bank_domain_topic_sub ON public.question_bank USING btree (domain, topic, subtopic);
CREATE INDEX IF NOT EXISTS idx_question_bank_qtext_trgm ON public.question_bank USING gin (question_text extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_question_bank_topic_trgm ON public.question_bank USING gin (topic extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_question_bank_subtopic_trgm ON public.question_bank USING gin (subtopic extensions.gin_trgm_ops);
CREATE UNIQUE INDEX IF NOT EXISTS question_bank_question_hash_key ON public.question_bank USING btree (question_hash);

CREATE INDEX IF NOT EXISTS idx_quiz_history_user_date ON public.quiz_history USING btree (user_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS quiz_history_source_session_unique ON public.quiz_history USING btree (source_session_id) WHERE (source_session_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS quiz_sessions_user_status_idx ON public.quiz_sessions USING btree (user_id, status, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_resources_created_at ON public.resources USING btree (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_resources_bulletin_created ON public.resources (created_at DESC, id DESC) WHERE (publish_in_bulletin AND visible);
CREATE INDEX IF NOT EXISTS idx_resources_title_trgm ON public.resources USING gin (public.f_unaccent(lower((title)::text)) extensions.gin_trgm_ops);
CREATE UNIQUE INDEX IF NOT EXISTS resources_resource_id_key ON public.resources USING btree (resource_id);
CREATE UNIQUE INDEX IF NOT EXISTS resources_url_key ON public.resources USING btree (url);

CREATE INDEX IF NOT EXISTS idx_flashcards_user_review ON public.user_flashcards USING btree (user_id, next_review_at);
CREATE INDEX IF NOT EXISTS idx_user_flashcards_deck_sort ON public.user_flashcards USING btree (deck_id, sort_order, created_at);
CREATE INDEX IF NOT EXISTS idx_user_flashcards_user_deck_next ON public.user_flashcards USING btree (user_id, deck_id, next_review_at);

CREATE UNIQUE INDEX IF NOT EXISTS user_question_history_user_id_question_id_key ON public.user_question_history USING btree (user_id, question_id);
CREATE INDEX IF NOT EXISTS idx_user_question_history_user_seen_at ON public.user_question_history USING btree (user_id, seen_at DESC) INCLUDE (question_id);

CREATE INDEX IF NOT EXISTS idx_users_name_trgm ON public.users USING gin (public.f_unaccent((name)::text) extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_users_subscription_status ON public.users USING btree (subscription_status);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON public.users USING btree (email);

-- ------------------------------------------------------------------------------
-- 6. STORED FUNCTIONS (AUTH SYNC & OPERATIONAL MAINTENANCE)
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
    DELETE FROM public.quiz_sessions
    WHERE expires_at < NOW() - INTERVAL '7 days'
      AND status <> 'submitted';
    GET DIAGNOSTICS v_deleted_sessions = ROW_COUNT;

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
-- 7. EXPLICIT DATA API GRANTS (SUPABASE PUBLIC SCHEMA GOVERNANCE — ACT-04)
-- From October 30, 2026 onward, new tables in public no longer receive automatic
-- grants for PostgREST / Data API. Every migration in public MUST pair strict RLS
-- with explicit GRANT statements for anon, authenticated, and service_role.
-- ------------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- Public read-only tables (governed by RLS SELECT policies)
GRANT SELECT ON TABLE
    public.resources,
    public.decks
TO anon;

-- Authenticated user-scoped & bulletin read tables (governed by strict RLS auth.uid())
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

-- Full backend/admin privileges for service_role across all 13 public tables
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

-- Enforce server-only isolation on exam keys and payment ledgers (never exposed to PostgREST clients)
REVOKE ALL ON TABLE public.question_bank FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.case_scenarios FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.payment_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.quiz_sessions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.quiz_session_questions FROM PUBLIC, anon, authenticated;
