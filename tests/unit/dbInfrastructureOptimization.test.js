const fs = require('fs');
const path = require('path');

describe('Database & Vercel Serverless Infrastructure Optimization', () => {
    const rootDir = path.resolve(__dirname, '../..');
    let savedEnv;

    beforeEach(() => {
        savedEnv = { ...process.env };
        jest.resetModules();
        delete globalThis.__hubAcademiaPgPool;
    });

    afterEach(() => {
        process.env = savedEnv;
        delete globalThis.__hubAcademiaPgPool;
        jest.restoreAllMocks();
    });

    describe('1. pg.Pool Serverless Configuration & Runtime DDL Protection (db.js)', () => {
        test('configures max=1, allowExitOnIdle=true, keepAlive=false, and 30s idleTimeout in Vercel Serverless', () => {
            const mockOn = jest.fn();
            const mockQuery = jest.fn().mockResolvedValue({ rows: [{ ok: 1 }], rowCount: 1 });
            const mockEnd = jest.fn().mockResolvedValue();
            const MockPool = jest.fn().mockImplementation((opts) => ({
                options: opts,
                on: mockOn,
                query: mockQuery,
                end: mockEnd
            }));

            jest.doMock('pg', () => ({ Pool: MockPool }));

            process.env.NODE_DATABASE_URL = 'postgresql://postgres:pass@aws-0-us-east-1.pooler.supabase.com:6543/postgres';
            process.env.VERCEL = '1';
            delete process.env.PG_POOL_MAX;
            delete process.env.PG_IDLE_TIMEOUT_MS;

            const db = require('../../src/infrastructure/database/db');
            const poolInstance = db.pool();

            expect(MockPool).toHaveBeenCalledTimes(1);
            const poolConfig = MockPool.mock.calls[0][0];
            expect(poolConfig.max).toBe(1);
            expect(poolConfig.idleTimeoutMillis).toBe(30000);
            expect(poolConfig.connectionTimeoutMillis).toBe(5000);
            expect(poolConfig.query_timeout).toBe(15000);
            expect(poolConfig.allowExitOnIdle).toBe(true);
            expect(poolConfig.keepAlive).toBe(false);
            expect(poolConfig.application_name).toBe('hubacademia-vercel');
            expect(globalThis.__hubAcademiaPgPool).toBe(poolInstance);

            // Verificar que errores XX000 de desconexión inactiva de Supavisor no destruyen el pool singleton
            const errorHandler = mockOn.mock.calls.find(([event]) => event === 'error')[1];
            const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
            errorHandler(Object.assign(new Error('DbHandler exited'), { code: 'XX000' }));
            expect(mockEnd).not.toHaveBeenCalled();
            expect(db.pool()).toBe(poolInstance);
            warnSpy.mockRestore();
        });

        test('blocks runtime DDL and VACUUM statements without opening a PostgreSQL connection', async () => {
            const MockPool = jest.fn();
            jest.doMock('pg', () => ({ Pool: MockPool }));
            process.env.NODE_DATABASE_URL = 'postgresql://postgres:pass@localhost:5432/postgres';
            delete process.env.ALLOW_RUNTIME_DDL;

            const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
            const db = require('../../src/infrastructure/database/db');

            const ddlStatements = [
                'CREATE EXTENSION IF NOT EXISTS "unaccent"',
                '  /* comment */ ALTER TABLE documents ADD COLUMN IF NOT EXISTS fts tsvector',
                'VACUUM FULL documents',
                'CREATE INDEX IF NOT EXISTS idx_test ON documents(id)',
                'DROP TABLE IF EXISTS documents'
            ];

            for (const sql of ddlStatements) {
                expect(db.isBlockedRuntimeDdl(sql)).toBe(true);
                const res = await db.query(sql);
                expect(res).toEqual({ rows: [], rowCount: 0, skippedRuntimeDdl: true });
            }

            // Ninguna sentencia DDL bloqueada debió instanciar el Pool ni abrir conexión
            expect(MockPool).not.toHaveBeenCalled();
            expect(db.isBlockedRuntimeDdl('SELECT id, topic FROM question_bank WHERE domain = $1')).toBe(false);
            warnSpy.mockRestore();
        });

        test('retries once on transient connection termination (XX000 / 57P01 / ECONNRESET)', async () => {
            const mockQuery = jest.fn()
                .mockRejectedValueOnce(Object.assign(new Error('Connection terminated unexpectedly'), { code: '57P01' }))
                .mockResolvedValueOnce({ rows: [{ id: 1 }], rowCount: 1 });

            jest.doMock('pg', () => ({
                Pool: jest.fn().mockImplementation(() => ({
                    on: jest.fn(),
                    query: mockQuery,
                    end: jest.fn().mockResolvedValue()
                }))
            }));

            process.env.NODE_DATABASE_URL = 'postgresql://postgres:pass@localhost:5432/postgres';
            const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
            const db = require('../../src/infrastructure/database/db');

            const res = await db.query('SELECT 1');
            expect(res.rows).toEqual([{ id: 1 }]);
            expect(mockQuery).toHaveBeenCalledTimes(2);
            await db.closePool();
            expect(globalThis.__hubAcademiaPgPool).toBeUndefined();
            warnSpy.mockRestore();
        });
    });

    describe('2. Lazy DB Initialization on Vercel Serverless Cold Start (server.js)', () => {
        test('skips eager SELECT NOW() on cold start when running in Vercel Serverless', async () => {
            const mockQuery = jest.fn().mockResolvedValue({ rows: [{ now: '2026-11-16T00:00:00Z' }] });
            jest.doMock('../../src/infrastructure/database/db', () => ({
                query: mockQuery,
                pool: jest.fn()
            }));
            jest.doMock('../../src/infrastructure/config/googleCredentials', () => ({
                resolveGoogleAuthOptions: jest.fn().mockReturnValue({})
            }));

            process.env.VERCEL = '1';
            const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
            const Server = require('../../src/infrastructure/config/server');
            const server = new Server();

            await server.testDBConnection();
            expect(mockQuery).not.toHaveBeenCalled();

            // Si se fuerza explícitamente, sí ejecuta SELECT NOW()
            await server.testDBConnection({ force: true });
            expect(mockQuery).toHaveBeenCalledWith('SELECT NOW()');
            logSpy.mockRestore();
        });
    });

    describe('3. Auth Middleware DB Lookup Deduplication & Timer-Free Cache (authMiddleware.js)', () => {
        test('deduplicates concurrent UserRepository.findById calls and caches dbUser without setInterval', async () => {
            const authSource = fs.readFileSync(
                path.join(rootDir, 'src/infrastructure/middleware/authMiddleware.js'),
                'utf8'
            );
            expect(authSource).not.toContain('setInterval(');

            const mockGetUser = jest.fn().mockResolvedValue({
                data: {
                    user: { id: 'user-uuid-1', email: 'docente@hub.com', email_confirmed_at: '2026-01-01T00:00:00Z' }
                },
                error: null
            });
            const mockFindById = jest.fn().mockImplementation(async (id) => ({
                id,
                email: 'docente@hub.com',
                role: 'student',
                subscriptionTier: 'advanced'
            }));

            jest.doMock('../../src/infrastructure/config/supabaseClient', () => ({
                auth: { getUser: mockGetUser }
            }));
            jest.doMock('../../src/domain/repositories/userRepository', () =>
                jest.fn().mockImplementation(() => ({ findById: mockFindById }))
            );

            const { auth, clearTokenCache } = require('../../src/infrastructure/middleware/authMiddleware');
            clearTokenCache();

            const token = [
                Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
                Buffer.from(JSON.stringify({ sub: 'user-uuid-1', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url'),
                'sig'
            ].join('.');

            const makeReq = (method = 'GET', pathUrl = '/api/medico/stats') => ({
                method,
                path: pathUrl,
                originalUrl: pathUrl,
                header: (h) => (h === 'Authorization' ? `Bearer ${token}` : null)
            });
            const makeRes = () => {
                const res = { status: jest.fn(), json: jest.fn() };
                res.status.mockReturnValue(res);
                return res;
            };

            // Simular 4 peticiones GET concurrentes con el mismo token
            const reqs = [makeReq(), makeReq(), makeReq(), makeReq()];
            await Promise.all(reqs.map((r) => auth(r, makeRes(), jest.fn())));

            expect(mockGetUser).toHaveBeenCalledTimes(1);
            expect(mockFindById).toHaveBeenCalledTimes(1);
            expect(reqs[0].user).toMatchObject({ id: 'user-uuid-1', emailVerified: true });
        });
    });

    describe('4. Supabase SQL Migrations & 13-Table Schema Integrity', () => {
        test('RAM & index migration preserves core index optimizations', () => {
            const migrationSql = fs.readFileSync(
                path.join(rootDir, 'src/infrastructure/database/20261116_supabase_ram_and_index_optimization.sql'),
                'utf8'
            );
            const schemaSql = fs.readFileSync(
                path.join(rootDir, 'src/infrastructure/database/database_schema.sql'),
                'utf8'
            );

            expect(migrationSql).toContain('DROP TABLE IF EXISTS public.documents CASCADE;');
            expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.f_unaccent(text)');
            expect(migrationSql).toContain('DROP CONSTRAINT IF EXISTS unique_user_question;');
            expect(migrationSql).toContain('DROP INDEX IF EXISTS public.idx_uhist_user_q;');
            expect(migrationSql).toContain('DROP INDEX IF EXISTS public.unique_user_question;');
            expect(migrationSql).toContain('idx_question_bank_domain_created_at');
            expect(migrationSql).toContain('idx_question_bank_simulator_lookup');
            expect(migrationSql).toContain('idx_question_bank_qtext_trgm');
            expect(migrationSql).toContain('idx_user_question_history_user_seen_at');
            expect(migrationSql).toContain('purge_stale_operational_data()');

            expect(schemaSql).not.toContain('CREATE INDEX idx_uhist_user_q');
            expect(schemaSql).not.toContain('CREATE UNIQUE INDEX unique_user_question');
            expect(schemaSql).toContain('idx_question_bank_domain_created_at');
            expect(schemaSql).toContain('idx_user_question_history_user_seen_at');
        });

        test('absolute legacy cleanup migration drops 12 tables, obsolete functions, dead columns, and enforces 13-table schema', () => {
            const dbDir = path.join(rootDir, 'src/infrastructure/database');

            // Obsolete SQL files deleted
            ['stored_procedures.sql', 'monetization_migration.sql', 'supabase_explicit_grants_migration.sql'].forEach((obsoleteSql) => {
                expect(fs.existsSync(path.join(dbDir, obsoleteSql))).toBe(false);
            });

            const cleanupSql = fs.readFileSync(
                path.join(dbDir, '20261203_absolute_legacy_cleanup.sql'),
                'utf8'
            );
            const schemaSql = fs.readFileSync(path.join(dbDir, 'database_schema.sql'), 'utf8');
            const spRegisterSql = fs.readFileSync(path.join(dbDir, 'sp_register_user.sql'), 'utf8');

            // Transactional & idempotent
            expect(cleanupSql).toContain('BEGIN;');
            expect(cleanupSql).toContain('COMMIT;');

            // 1. Obsolete stored functions dropped
            [
                'DROP FUNCTION IF EXISTS public.get_all_courses_with_details();',
                'DROP FUNCTION IF EXISTS public.search_courses(text);',
                'DROP FUNCTION IF EXISTS public.find_courses_by_career_category(text);',
                'DROP FUNCTION IF EXISTS public.sp_register_user(uuid, text, text, text, text, text);'
            ].forEach((stmt) => expect(cleanupSql).toContain(stmt));

            // 2. All 12 legacy tables dropped
            const droppedTables = [
                'course_books', 'course_careers', 'course_topics', 'topic_resources',
                'user_book_library', 'user_course_library', 'page_views', 'search_history',
                'web_traffic', 'topics', 'courses', 'careers'
            ];
            droppedTables.forEach((tbl) => {
                expect(cleanupSql).toContain(`DROP TABLE IF EXISTS public.${tbl} CASCADE;`);
                expect(schemaSql).not.toContain(`CREATE TABLE IF NOT EXISTS public.${tbl}`);
            });
            expect(cleanupSql).toContain('DROP TYPE public.academic_area;');
            expect(schemaSql).not.toContain('academic_area');

            // 3. Dead columns dropped
            [
                'DROP COLUMN IF EXISTS audio_url_frente',
                'DROP COLUMN IF EXISTS audio_url_dorso',
                'DROP COLUMN IF EXISTS tts_lang_frente',
                'DROP COLUMN IF EXISTS tts_lang_dorso',
                'DROP COLUMN IF EXISTS password_hash',
                'DROP COLUMN IF EXISTS source_conversation_id'
            ].forEach((stmt) => expect(cleanupSql).toContain(stmt));

            // 4. Clean 5-arg sp_register_user without password_hash
            expect(spRegisterSql).toContain('CREATE OR REPLACE FUNCTION public.sp_register_user(');
            expect(spRegisterSql).not.toContain('p_password_hash');
            expect(spRegisterSql).not.toContain('password_hash');
            expect(spRegisterSql).toContain('p_avatar_url TEXT DEFAULT NULL');
            expect(schemaSql).toContain('avatar_url TEXT');
            expect(schemaSql).not.toContain('password_hash');
            expect(schemaSql).not.toContain('audio_url_frente');
            expect(schemaSql).not.toContain('source_conversation_id');

            // 5. public.resources strictly bulletin ('noticia', 'paper')
            expect(cleanupSql).toContain("CHECK (resource_type IN ('noticia', 'paper'))");
            expect(cleanupSql).toContain("CHECK (publish_in_bulletin = true AND resource_type IN ('noticia', 'paper'))");
            expect(schemaSql).toContain("CHECK (resource_type IN ('noticia', 'paper'))");

            // 6. purge_stale_operational_data() cleaned of dropped tables
            const purgeFnMatch = cleanupSql.match(/CREATE OR REPLACE FUNCTION public\.purge_stale_operational_data\(\)[\s\S]*?\$func\$;/);
            expect(purgeFnMatch).not.toBeNull();
            expect(purgeFnMatch[0]).not.toContain('web_traffic');
            expect(purgeFnMatch[0]).not.toContain('search_history');
            expect(purgeFnMatch[0]).not.toContain('page_views');
            expect(purgeFnMatch[0]).toContain('DELETE FROM public.quiz_sessions');
            expect(purgeFnMatch[0]).toContain('DELETE FROM public.user_question_history');

            // 7. Exactly 13 surviving core tables in database_schema.sql
            const survivingTables = [
                'users', 'case_scenarios', 'question_bank', 'quiz_history',
                'quiz_sessions', 'quiz_session_questions', 'user_question_history',
                'user_simulator_preferences', 'decks', 'user_flashcards',
                'user_notes', 'payment_events', 'resources'
            ];
            const declaredTables = [...schemaSql.matchAll(/CREATE TABLE IF NOT EXISTS public\.([a-z_]+)/g)].map((m) => m[1]);
            expect(declaredTables).toHaveLength(13);
            expect(new Set(declaredTables)).toEqual(new Set(survivingTables));
        });
    });
});
