-- sp_register_user.sql
-- Procedimiento robusto para registrar o sincronizar usuarios desde Supabase Auth (Google OAuth).
-- Soporta correos institucionales y asegura que no haya duplicados por ID.
-- Firma limpia de 5 parámetros para autenticación exclusiva OAuth.

DROP FUNCTION IF EXISTS public.sp_register_user(uuid, text, text, text, text, text);

CREATE OR REPLACE FUNCTION public.sp_register_user(
    p_id UUID,
    p_name TEXT,
    p_email TEXT,
    p_role TEXT DEFAULT 'student',
    p_avatar_url TEXT DEFAULT NULL
)
RETURNS SETOF public.users AS $$
BEGIN
    -- Realizamos un UPSERT atómico:
    -- 1. Si el correo ya existe, sincronizamos el ID, avatar y actualizamos timestamp.
    -- 2. Si es nuevo, insertamos el registro.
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
        id = EXCLUDED.id, -- Sincronizar el ID de Supabase Auth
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
