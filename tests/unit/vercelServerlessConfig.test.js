const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { JWT } = require('google-auth-library');
const { Storage } = require('@google-cloud/storage');
const {
    resolveGoogleAuthOptions,
    resolveStorageAuthOptions,
    parseInlineServiceAccount
} = require('../../src/infrastructure/config/googleCredentials');
const { resolvePublicBaseUrl } = require('../../src/infrastructure/config/publicUrl');

describe('Fase 1: Vercel Serverless Architecture & Zero-Warning Infra Verification', () => {
    const rootDir = path.resolve(__dirname, '../..');
    let savedEnv;

    beforeEach(() => {
        savedEnv = { ...process.env };
    });

    afterEach(() => {
        process.env = savedEnv;
        jest.restoreAllMocks();
    });

    test('vercel.json routes /api/* and /health to /api/index with clean headers, 301 redirects, and zero legacy refs', () => {
        const vercelConfigPath = path.join(rootDir, 'vercel.json');
        const raw = fs.readFileSync(vercelConfigPath, 'utf8');
        expect(raw).not.toContain('onrender.com');
        expect(raw).not.toContain('fondo_simulador.png');
        expect(raw).not.toContain('ml_service');
        expect(raw).not.toContain('(admin|dashboard)');

        const parsed = JSON.parse(raw);
        expect(parsed.headers.some((h) => /dashboard/.test(h.source))).toBe(false);
        expect(parsed.outputDirectory).toBe('src/presentation/public');
        expect(parsed.cleanUrls).toBe(true);
        expect(parsed.functions['api/*.js'].maxDuration).toBe(300);

        const apiRewrite = parsed.rewrites.find((r) => r.source === '/api/:apiRoute*');
        expect(apiRewrite).toBeDefined();
        expect(apiRewrite.destination).toBe('/api/index');
        expect(parsed.functions['api/*.js'].excludeFiles).toContain('src/presentation/public/**');
        expect(parsed.functions['api/*.js'].excludeFiles).toContain('scripts/**');
        expect(parsed.functions['api/*.js'].excludeFiles).toContain('tests/**');

        const adminHeader = parsed.headers.find((h) => h.source === '/(admin)(.*)');
        expect(adminHeader).toBeDefined();
        expect(adminHeader.headers).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' })
            ])
        );

        const privateHeader = parsed.headers.find((h) => h.source === '/(login|profile|flashcards|quiz|notas)(.*)');
        expect(privateHeader).toBeDefined();

        const redirects = parsed.redirects.map((r) => `${r.source}->${r.destination}:${r.permanent}`);
        expect(redirects).toEqual(
            expect.arrayContaining([
                '/simulators->/simulator-dashboard:true',
                '/notes->/notas:true',
                '/my-vocabulary->/repaso:true',
                '/language-tutor->/simulator-dashboard:true',
                '/deck-editor->/repaso:true',
                '/deck-editor.html->/repaso:true'
            ])
        );
    });

    test('build hygiene: no ml_service, no obsolete scripts, pruned dependencies, direct @google/genai, and clean CI', () => {
        expect(fs.existsSync(path.join(rootDir, 'requirements.txt'))).toBe(false);
        expect(fs.existsSync(path.join(rootDir, 'ml_service'))).toBe(false);

        // Obsolete scripts removed, active scripts preserved
        ['split_pdf.py', 'prepare-landing-videos.py', 'prepare-landing-assets.js', 'autoIngestResources.js'].forEach((file) => {
            expect(fs.existsSync(path.join(rootDir, 'scripts', file))).toBe(false);
        });
        ['render-particle-stills.js', 'ingest_rag.py', 'extract_context.js'].forEach((file) => {
            expect(fs.existsSync(path.join(rootDir, 'scripts', file))).toBe(true);
        });

        const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
        expect(pkg.type).not.toBe('module');
        expect(pkg.dependencies['@google/genai']).toBeDefined();
        expect(pkg.dependencies.bcryptjs).toBeUndefined();
        expect(pkg.dependencies.natural).toBeUndefined();
        expect(pkg.dependencies.googleapis).toBeUndefined();
        expect(pkg.dependencies['@google-cloud/text-to-speech']).toBeUndefined();
        expect(pkg.dependencies['@google-cloud/vertexai']).toBeUndefined();
        expect(pkg.allowScripts).toEqual({
            '@google/genai': false,
            '@parcel/watcher': false,
            protobufjs: false
        });

        const ciYml = fs.readFileSync(path.join(rootDir, '.github/workflows/ci.yml'), 'utf8');
        expect(ciYml).not.toContain('setup-python');
        expect(ciYml).not.toContain('ml_service');

        const vertexAiConfig = fs.readFileSync(path.join(rootDir, 'src/infrastructure/config/vertexAiConfig.js'), 'utf8');
        expect(vertexAiConfig).not.toContain('@google-cloud/vertexai');
    });

    test('server.js serves only active pages, redirects /deck-editor to /repaso, and removes fondo_simulador.png', () => {
        const serverSource = fs.readFileSync(path.join(rootDir, 'src/infrastructure/config/server.js'), 'utf8');
        expect(serverSource).not.toContain('fondo_simulador.png');
        expect(serverSource).toContain("'/deck-editor', '/deck-editor.html'");
        expect(serverSource).toContain("res.redirect(301, '/repaso')");

        const pagesMatch = serverSource.match(/const pages = \[([\s\S]*?)\];/);
        expect(pagesMatch).not.toBeNull();
        ['chat', 'career', 'category', 'course', 'resource', 'dashboard', 'deck-editor'].forEach((deadPage) => {
            expect(pagesMatch[1]).not.toContain(`'${deadPage}'`);
        });
        ['login', 'admin', 'pricing', 'privacy', 'terms', 'quiz', 'profile', 'flashcards', 'repaso', 'notas', 'simulator-dashboard', 'library'].forEach((activePage) => {
            expect(pagesMatch[1]).toContain(`'${activePage}'`);
        });
    });

    test('api/index.js exports an async serverless handler function', () => {
        const handlerPath = path.join(rootDir, 'api/index.js');
        expect(fs.existsSync(handlerPath)).toBe(true);
        const handler = require(handlerPath);
        expect(typeof handler).toBe('function');
    });

    test('googleCredentials resolves inline JSON, GOOGLE_CREDENTIALS_JSON, Base64, and key file into warning-free JWT authClient', () => {
        const fakeSa = {
            type: 'service_account',
            project_id: 'hub-vercel-test',
            client_email: 'vertex-bot@hub-vercel-test.iam.gserviceaccount.com',
            private_key: '-----BEGIN PRIVATE KEY-----\\nABC123XYZ\\n-----END PRIVATE KEY-----\\n'
        };

        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

        process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify(fakeSa);
        delete process.env.GOOGLE_CREDENTIALS_JSON;
        delete process.env.GOOGLE_CLOUD_PROJECT;

        const directOpts = resolveGoogleAuthOptions('UnitTest');
        expect(directOpts.projectId).toBe('hub-vercel-test');
        expect(directOpts.keyFilename).toBeUndefined();
        expect(directOpts.credentials).toBeUndefined();
        expect(directOpts.authClient).toBeInstanceOf(JWT);
        expect(directOpts.authClient.email).toBe(fakeSa.client_email);
        expect(directOpts.authClient.key).toContain('\nABC123XYZ\n');

        // Instantiating @google-cloud/storage v8 with resolved options must produce ZERO deprecation warnings
        const storage = new Storage(directOpts);
        expect(typeof storage.bucket).toBe('function');
        expect(warnSpy).not.toHaveBeenCalled();

        // Also supports GOOGLE_CREDENTIALS_JSON env var
        delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
        process.env.GOOGLE_CREDENTIALS_JSON = JSON.stringify(fakeSa);
        const credsJsonOpts = resolveGoogleAuthOptions('UnitTestCredsJson');
        expect(credsJsonOpts.authClient).toBeInstanceOf(JWT);
        expect(credsJsonOpts.projectId).toBe('hub-vercel-test');

        // Also supports key file path via GOOGLE_APPLICATION_CREDENTIALS without returning keyFilename
        delete process.env.GOOGLE_CREDENTIALS_JSON;
        const tmpKeyFile = path.join(os.tmpdir(), `hub-sa-test-${Date.now()}.json`);
        fs.writeFileSync(tmpKeyFile, JSON.stringify(fakeSa), 'utf8');
        try {
            process.env.GOOGLE_APPLICATION_CREDENTIALS = tmpKeyFile;
            const fileOpts = resolveGoogleAuthOptions('UnitTestKeyFile');
            expect(fileOpts.keyFilename).toBeUndefined();
            expect(fileOpts.credentials).toBeUndefined();
            expect(fileOpts.authClient).toBeInstanceOf(JWT);
            expect(fileOpts.authClient.email).toBe(fakeSa.client_email);
            new Storage(fileOpts);
            expect(warnSpy).not.toHaveBeenCalled();
        } finally {
            if (fs.existsSync(tmpKeyFile)) fs.unlinkSync(tmpKeyFile);
        }

        // Base64 helper continues returning parsed credentials DTO
        const base64Payload = Buffer.from(JSON.stringify(fakeSa), 'utf8').toString('base64');
        const b64Opts = parseInlineServiceAccount(base64Payload, 'UnitTestBase64');
        expect(b64Opts.credentials.client_email).toBe(fakeSa.client_email);
    });

    test('resolveStorageAuthOptions signs GCS V4 URLs locally with RSA and zero warnings (inline & key file)', async () => {
        const { privateKey } = crypto.generateKeyPairSync('rsa', {
            modulusLength: 2048,
            privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
            publicKeyEncoding: { type: 'spki', format: 'pem' }
        });

        const fakeSa = {
            type: 'service_account',
            project_id: 'hub-storage-sign-test',
            client_email: 'gcs-signer@hub-storage-sign-test.iam.gserviceaccount.com',
            private_key: privateKey
        };

        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        const emitWarningSpy = jest.spyOn(process, 'emitWarning').mockImplementation(() => {});

        process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify(fakeSa);
        delete process.env.GOOGLE_CREDENTIALS_JSON;
        delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

        const storageOpts = resolveStorageAuthOptions('UnitTestSignedUrl');
        expect(storageOpts.projectId).toBe('hub-storage-sign-test');
        expect(storageOpts.keyFilename).toBeUndefined();
        expect(storageOpts.credentials).toBeUndefined();
        expect(storageOpts.authClient).toBeDefined();

        const storage = new Storage(storageOpts);
        const [signedUrl] = await storage
            .bucket('test-bucket')
            .file('cases/sample.webp')
            .getSignedUrl({
                version: 'v4',
                action: 'read',
                expires: Date.now() + 60 * 1000
            });

        expect(signedUrl).toMatch(/^https:\/\/storage\.googleapis\.com\/test-bucket\/cases\/sample\.webp\?/);
        expect(signedUrl).toContain('X-Goog-Algorithm=GOOG4-RSA-SHA256');
        expect(signedUrl).toContain('X-Goog-Signature=');
        expect(warnSpy).not.toHaveBeenCalled();
        expect(emitWarningSpy).not.toHaveBeenCalled();

        // Also verify file-based key resolution signs locally with 0 warnings
        delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
        const tmpKeyFile = path.join(os.tmpdir(), `hub-sa-sign-${Date.now()}.json`);
        fs.writeFileSync(tmpKeyFile, JSON.stringify(fakeSa), 'utf8');
        try {
            process.env.GOOGLE_APPLICATION_CREDENTIALS = tmpKeyFile;
            const fileStorageOpts = resolveStorageAuthOptions('UnitTestSignedUrlFile');
            const fileStorage = new Storage(fileStorageOpts);
            const [fileSignedUrl] = await fileStorage
                .bucket('test-bucket')
                .file('recursos/thumb.webp')
                .getSignedUrl({
                    version: 'v4',
                    action: 'read',
                    expires: Date.now() + 60 * 1000
                });

            expect(fileSignedUrl).toContain('X-Goog-Signature=');
            expect(warnSpy).not.toHaveBeenCalled();
            expect(emitWarningSpy).not.toHaveBeenCalled();
        } finally {
            if (fs.existsSync(tmpKeyFile)) fs.unlinkSync(tmpKeyFile);
        }
    });

    test('gcsMediaStorage initializes Storage lazily with zero startup instantiation or warnings', () => {
        jest.isolateModules(() => {
            const MockStorage = jest.fn().mockImplementation(() => ({
                bucket: jest.fn()
            }));
            jest.doMock('@google-cloud/storage', () => ({ Storage: MockStorage }));

            const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
            const gcsMediaStorage = require('../../src/infrastructure/storage/gcsMediaStorage');

            // Zero eager Storage construction on require()
            expect(MockStorage).not.toHaveBeenCalled();
            expect(warnSpy).not.toHaveBeenCalled();

            // Instantiated on first access
            const client = gcsMediaStorage.storage;
            expect(MockStorage).toHaveBeenCalledTimes(1);
            expect(typeof client.bucket).toBe('function');
        });
    });

    test('resolvePublicBaseUrl resolves Vercel production URLs and defaults to www.hubacademia.com', () => {
        delete process.env.BACKEND_PUBLIC_URL;
        delete process.env.BACKEND_URL;
        delete process.env.API_URL;
        delete process.env.FRONTEND_URL;
        process.env.VERCEL_PROJECT_PRODUCTION_URL = 'www.hubacademia.com';

        expect(resolvePublicBaseUrl()).toBe('https://www.hubacademia.com');
    });

    test('Render solo se reconoce para normalizar contenido antiguo; API y archivos se sirven en el origen actual', () => {
        const compatibilityFile = path.join(rootDir, 'src/presentation/public/js/config.js');
        const windowMock = { location: { hostname: 'www.hubacademia.com', origin: 'https://www.hubacademia.com' } };
        require('vm').runInNewContext(fs.readFileSync(compatibilityFile, 'utf8'), {
            window: windowMock, URL, document: { currentScript: null },
            console: { log() {}, info() {}, debug() {}, warn() {}, error() {} }
        });
        expect(windowMock.AppConfig.API_URL).toBe(windowMock.location.origin);
        const resolved = new URL(windowMock.resolveImageUrl('https://tutor-ia-backend.onrender.com/api/media/gcs?file=questions%2Fsample.webp'));
        expect(resolved.origin).toBe(windowMock.location.origin);
        expect(resolved.pathname).toBe('/api/media/gcs');
        expect(resolved.searchParams.get('file')).toBe('questions/sample.webp');
        expect(windowMock.resolveImageUrl('https://tutor-ia-backend.onrender.com/assets/legacy.webp')).toBe(windowMock.location.origin + '/assets/legacy.webp');
    });
});
