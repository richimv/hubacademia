const fs = require('fs');
const path = require('path');
const { JWT } = require('google-auth-library');

const LOCAL_KEY_PATH = path.resolve(__dirname, '../../../service-account-key.json');
const DEFAULT_GOOGLE_CLOUD_SCOPES = ['https://www.googleapis.com/auth/cloud-platform'];

let cachedStorageAuthLib = null;

function getStorageAuthLibrary() {
    if (!cachedStorageAuthLib) {
        try {
            const storagePkgDir = path.dirname(require.resolve('@google-cloud/storage'));
            const storageAuthLibPath = require.resolve('google-auth-library', { paths: [storagePkgDir] });
            cachedStorageAuthLib = require(storageAuthLibPath);
        } catch (_) {
            cachedStorageAuthLib = require('google-auth-library');
        }
    }
    return cachedStorageAuthLib;
}

function isLocalRuntime() {
    if (process.env.VERCEL || process.env.VERCEL_ENV) return false;
    return !process.env.NODE_ENV || ['development', 'test'].includes(process.env.NODE_ENV);
}

/**
 * Intenta parsear credenciales de Service Account desde una cadena JSON directa
 * o codificada en Base64 (ideal para variables de entorno en Vercel Serverless).
 */
function parseInlineServiceAccount(rawValue, serviceName = 'GoogleCloud') {
    if (!rawValue || typeof rawValue !== 'string') return null;
    const trimmed = rawValue.trim();
    if (!trimmed) return null;

    try {
        const jsonString = trimmed.startsWith('{')
            ? trimmed
            : Buffer.from(trimmed, 'base64').toString('utf8');

        const parsed = JSON.parse(jsonString);
        if (parsed && parsed.client_email && parsed.private_key) {
            const normalizedPrivateKey = String(parsed.private_key).replace(/\\n/g, '\n');
            const credentials = {
                client_email: parsed.client_email,
                private_key: normalizedPrivateKey
            };
            if (parsed.type) {
                credentials.type = parsed.type;
            }
            if (parsed.project_id) {
                credentials.project_id = parsed.project_id;
            }
            const options = { credentials };
            if (parsed.project_id) {
                options.projectId = parsed.project_id;
                if (!process.env.GOOGLE_CLOUD_PROJECT) {
                    process.env.GOOGLE_CLOUD_PROJECT = parsed.project_id;
                }
            }
            return options;
        }
    } catch (error) {
        // JSON.parse errors may quote fragments of the credential: never log them.
        console.warn(`⚠️ [${serviceName}] Credencial GCP en memoria inválida; revise su formato JSON/Base64.`);
    }

    return null;
}

/**
 * Convierte credenciales parseadas en `{ authClient: JWT, projectId }` compatible con
 * `@google/genai` y `GoogleAuth` (raíz) sin emitir warnings de deprecación.
 */
function toAuthClientOptions(parsedOptions) {
    if (!parsedOptions || !parsedOptions.credentials) {
        return parsedOptions || {};
    }

    const { credentials, projectId } = parsedOptions;
    if (credentials.client_email && credentials.private_key) {
        const authClient = new JWT({
            email: credentials.client_email,
            key: credentials.private_key,
            scopes: DEFAULT_GOOGLE_CLOUD_SCOPES
        });
        const options = { authClient };
        if (projectId) {
            options.projectId = projectId;
        }
        return options;
    }

    const options = { credentials };
    if (projectId) {
        options.projectId = projectId;
    }
    return options;
}

/**
 * Convierte credenciales parseadas en `{ authClient: StorageGoogleAuth, projectId }`
 * usando la instancia exacta de `google-auth-library` (v11+) anidada en `@google-cloud/storage` v8.
 * Habilita firmado RSA local V4 (`file.getSignedUrl()`) y `getCredentials()` con 0 warnings.
 */
function toStorageAuthClientOptions(parsedOptions) {
    if (!parsedOptions || !parsedOptions.credentials) {
        return parsedOptions || {};
    }

    const { credentials, projectId } = parsedOptions;
    if (credentials.client_email && credentials.private_key) {
        const { GoogleAuth: StorageGoogleAuth, JWT: StorageJWT } = getStorageAuthLibrary();
        const jwt = new StorageJWT({
            email: credentials.client_email,
            key: credentials.private_key,
            scopes: DEFAULT_GOOGLE_CLOUD_SCOPES
        });
        const ga = new StorageGoogleAuth({
            authClient: jwt,
            ...(projectId ? { projectId } : {})
        });
        // Asignación posterior al constructor: evita deprecation warning y provee
        // credenciales locales para firmado RSA V4 sin consultar GCE metadata.
        ga.jsonContent = credentials;

        const options = { authClient: ga };
        if (projectId) {
            options.projectId = projectId;
        }
        return options;
    }

    return toAuthClientOptions(parsedOptions);
}

/**
 * Lee y parsea un archivo JSON de credenciales GCP en memoria para evitar pasar
 * la opción deprecada `keyFilename` a google-auth-library / @google-cloud/storage v8+.
 */
function loadCredentialsFromFile(filePath, serviceName = 'GoogleCloud') {
    if (!filePath || typeof filePath !== 'string' || !fs.existsSync(filePath)) {
        return null;
    }

    try {
        const rawContent = fs.readFileSync(filePath, 'utf8');
        const parsedServiceAccount = parseInlineServiceAccount(rawContent, serviceName);
        if (parsedServiceAccount) {
            return parsedServiceAccount;
        }

        const parsed = JSON.parse(rawContent);
        if (parsed && typeof parsed === 'object') {
            const options = { credentials: parsed };
            if (parsed.project_id) {
                options.projectId = parsed.project_id;
                if (!process.env.GOOGLE_CLOUD_PROJECT) {
                    process.env.GOOGLE_CLOUD_PROJECT = parsed.project_id;
                }
            }
            return options;
        }
    } catch (error) {
        // Never leak raw key file contents in warning logs.
        console.warn(`⚠️ [${serviceName}] Archivo de credenciales GCP inválido (${path.basename(filePath)}).`);
    }

    return null;
}

/**
 * Resuelve el DTO crudo `{ credentials, projectId }` desde variables de entorno o disco.
 */
function resolveRawCredentials(serviceName = 'GoogleCloud') {
    const inlineRaw =
        process.env.GOOGLE_SERVICE_ACCOUNT_JSON ||
        process.env.GOOGLE_CREDENTIALS_JSON ||
        process.env.GOOGLE_CREDENTIALS_BASE64 ||
        '';

    const inlineOptions = parseInlineServiceAccount(inlineRaw, serviceName);
    if (inlineOptions) {
        // Evitar que librerías de Google intenten abrir una ruta local inexistente en Serverless
        if (process.env.GOOGLE_APPLICATION_CREDENTIALS && !fs.existsSync(process.env.GOOGLE_APPLICATION_CREDENTIALS)) {
            delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
        }
        return inlineOptions;
    }

    const configuredPath = String(process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim();
    if (configuredPath) {
        // Soporte defensivo si alguien colocó el JSON directamente en GOOGLE_APPLICATION_CREDENTIALS
        if (configuredPath.startsWith('{')) {
            const embeddedOptions = parseInlineServiceAccount(configuredPath, serviceName);
            delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
            if (embeddedOptions) return embeddedOptions;
        }

        if (fs.existsSync(configuredPath)) {
            return loadCredentialsFromFile(configuredPath, serviceName);
        }

        console.warn(`⚠️ [${serviceName}] GOOGLE_APPLICATION_CREDENTIALS apunta a una ruta inexistente; se usará ADC.`);
        delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
    }

    if (isLocalRuntime() && fs.existsSync(LOCAL_KEY_PATH)) {
        return loadCredentialsFromFile(LOCAL_KEY_PATH, serviceName);
    }

    return null;
}

/**
 * Resuelve credenciales de Google Cloud para `@google/genai` y `GoogleAuth` (raíz):
 * 1. Vercel Serverless (GOOGLE_SERVICE_ACCOUNT_JSON / GOOGLE_CREDENTIALS_JSON / GOOGLE_CREDENTIALS_BASE64)
 * 2. Ruta de archivo explícita válida (GOOGLE_APPLICATION_CREDENTIALS) parseada en memoria
 * 3. Archivo local de desarrollo (service-account-key.json) parseado en memoria
 * 4. Application Default Credentials (ADC)
 */
function resolveGoogleAuthOptions(serviceName = 'GoogleCloud') {
    const rawOptions = resolveRawCredentials(serviceName);
    return rawOptions ? toAuthClientOptions(rawOptions) : {};
}

/**
 * Resuelve credenciales específicamente para `@google-cloud/storage` v8+ usando su propia
 * instancia de `google-auth-library` (v11+), garantizando firmado RSA local (`getSignedUrl`)
 * y cero warnings de deprecación o metadata lookup.
 */
function resolveStorageAuthOptions(serviceName = 'GoogleCloudStorage') {
    const rawOptions = resolveRawCredentials(serviceName);
    return rawOptions ? toStorageAuthClientOptions(rawOptions) : {};
}

module.exports = {
    resolveGoogleAuthOptions,
    resolveStorageAuthOptions,
    parseInlineServiceAccount,
    loadCredentialsFromFile,
    toAuthClientOptions,
    toStorageAuthClientOptions,
    isLocalRuntime
};
