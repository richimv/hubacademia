/**
 * Gobernanza Centralizada de Modelos y Parámetros en Google Cloud Vertex AI
 * - Plataforma académica exclusiva: Google Enterprise AI (@google/genai >= 3.9.0, Interactions API v1).
 * - Modelos únicos por defecto: gemini-3.5-flash-lite (primario) -> gemini-3.6-flash (respaldo).
 * - Privacidad explícita por defecto: store: false (Zero Data Retention en servidor).
 * - Higiene de parámetros (ACT-01): adopción exclusiva de thinking_level ("minimal" | "low" | "medium" | "high")
 *   y omisión estricta de parámetros de muestreo y presupuesto depreciados.
 * - Separación nativa de pasos thought vs model_output y preservación de Thought Signatures.
 * - Durable Caching implícito de 24h en GCP (ACT-03).
 */

const { GoogleGenAI } = require('@google/genai');
const { resolveGoogleAuthOptions } = require('./googleCredentials');

const ALLOWED_THINKING_LEVELS = new Set(['minimal', 'low', 'medium', 'high']);

const VERTEX_DURABLE_CACHE_POLICY = Object.freeze({
    retentionType: 'DURABLE',
    defaultTtlHours: 24,
    region: 'us-central1',
    projects: ['gen-lang-client-0179928353', 'meducat'],
    buildEphemeralPatchConfig(projectId, location = 'us-central1') {
        return {
            method: 'PATCH',
            url: `https://${location}-aiplatform.googleapis.com/v1/projects/${projectId}/cacheConfig`,
            body: {
                retentionType: 'EPHEMERAL'
            }
        };
    }
});

function getVertexCandidateModels() {
    const primary = String(process.env.VERTEX_MODEL_PRIMARY || 'gemini-3.5-flash-lite').trim();
    const fallback = String(process.env.VERTEX_MODEL_FALLBACK || 'gemini-3.6-flash').trim();
    return Array.from(new Set([primary, fallback].filter(Boolean)));
}

// Gemini generation uses the global endpoint; embedding requests keep their
// GOOGLE_CLOUD_LOCATION (us-central1). Do not apply the region of one to the other.
function getVertexGenerativeEndpoint() {
    const location = String(process.env.VERTEX_GENERATIVE_LOCATION || 'global').trim() || 'global';
    return { location, ...(location === 'global' ? { apiEndpoint: 'aiplatform.googleapis.com' } : {}) };
}

function normalizeThinkingLevel(rawLevel) {
    if (!rawLevel || typeof rawLevel !== 'string') return null;
    const normalized = rawLevel.trim().toLowerCase();
    return ALLOWED_THINKING_LEVELS.has(normalized) ? normalized : null;
}

/**
 * Crea un cliente @google/genai configurado en modo Vertex AI con credenciales seguras en memoria.
 */
function createVertexGenAiClient(serviceName = 'VertexAi') {
    try {
        const googleAuthOptions = resolveGoogleAuthOptions(serviceName);
        const project = process.env.GOOGLE_CLOUD_PROJECT || 'mock-gcp-project';
        const { location } = getVertexGenerativeEndpoint();
        return new GoogleGenAI({
            vertexai: true,
            project,
            location,
            ...(Object.keys(googleAuthOptions).length > 0 ? { googleAuthOptions } : {})
        });
    } catch (err) {
        console.warn(`⚠️ ${serviceName}: GoogleGenAI no inicializado:`, err.message);
        return null;
    }
}

/**
 * Construye generation_config para Interactions API v1 sin parámetros de muestreo depreciados.
 */
function buildInteractionGenerationConfig({ maxOutputTokens = 8192, thinkingLevel = undefined } = {}) {
    const config = {
        max_output_tokens: maxOutputTokens
    };

    const effectiveThinkingLevel = thinkingLevel !== undefined
        ? thinkingLevel
        : (process.env.VERTEX_THINKING_LEVEL || null);

    const validThinkingLevel = normalizeThinkingLevel(effectiveThinkingLevel);
    if (validThinkingLevel) {
        config.thinking_level = validThinkingLevel;
    }

    return config;
}

/**
 * Construye el payload completo para client.interactions.create() (v1, store: false por defecto).
 */
function buildInteractionRequest({
    model,
    input,
    systemInstruction = null,
    maxOutputTokens = 8192,
    responseMimeType = 'application/json',
    thinkingLevel = undefined,
    store = false
} = {}) {
    const request = {
        model,
        input,
        store: Boolean(store),
        generation_config: buildInteractionGenerationConfig({ maxOutputTokens, thinkingLevel })
    };

    if (typeof systemInstruction === 'string' && systemInstruction.trim()) {
        request.system_instruction = systemInstruction;
    }

    if (responseMimeType) {
        request.response_format = {
            type: 'text',
            mime_type: responseMimeType
        };
    }

    return request;
}

/**
 * Convierte turnos estilo [{ role: 'user'|'model', parts: [...] }] al esquema nativo Array<Step>
 * de la Interactions API (user_input, thought, model_output), incluyendo imágenes inline.
 */
function toInteractionSteps(contents) {
    if (typeof contents === 'string') {
        return [{ type: 'user_input', content: [{ type: 'text', text: contents }] }];
    }
    if (!Array.isArray(contents)) return [];

    const steps = [];
    for (const turn of contents) {
        if (!turn || typeof turn !== 'object') continue;
        if (turn.type === 'user_input' || turn.type === 'model_output' || turn.type === 'thought') {
            steps.push(turn);
            continue;
        }

        const role = turn.role === 'model' ? 'model' : 'user';
        const parts = Array.isArray(turn.parts) ? turn.parts : [];
        const contentBlocks = [];
        let thoughtSignature = null;

        for (const part of parts) {
            if (!part || typeof part !== 'object') continue;
            if (role === 'model' && typeof part.thoughtSignature === 'string' && part.thoughtSignature.trim()) {
                thoughtSignature = part.thoughtSignature.trim();
            }
            if (typeof part.text === 'string' && part.text.length > 0) {
                contentBlocks.push({ type: 'text', text: part.text });
            } else if (part.inlineData && typeof part.inlineData.data === 'string' && part.inlineData.mimeType) {
                contentBlocks.push({
                    type: 'image',
                    mime_type: part.inlineData.mimeType,
                    data: part.inlineData.data
                });
            }
        }

        if (role === 'model' && thoughtSignature) {
            steps.push({ type: 'thought', signature: thoughtSignature });
        }
        if (contentBlocks.length > 0) {
            steps.push({
                type: role === 'model' ? 'model_output' : 'user_input',
                content: contentBlocks
            });
        }
    }
    return steps;
}

/**
 * Extrae el texto final de respuesta y la firma de pensamiento (thoughtSignature)
 * de una respuesta de Interactions API (steps + output_text), aislando pasos thought.
 */
function extractInteractionPayload(interaction) {
    if (!interaction || typeof interaction !== 'object') return null;

    let thoughtSignature = null;
    const textChunks = [];

    if (Array.isArray(interaction.steps)) {
        for (const step of interaction.steps) {
            if (!step || typeof step !== 'object') continue;
            if (step.type === 'thought' && typeof step.signature === 'string' && step.signature.trim()) {
                thoughtSignature = step.signature.trim();
                continue;
            }
            if (step.type !== 'model_output' || !Array.isArray(step.content)) {
                continue;
            }
            for (const block of step.content) {
                if (block && block.type === 'text' && typeof block.text === 'string') {
                    textChunks.push(block.text);
                }
            }
        }
    }

    const text = textChunks.length > 0
        ? textChunks.join('')
        : (typeof interaction.output_text === 'string' ? interaction.output_text : '');

    if (!text) return null;

    return {
        text,
        thoughtSignature,
        status: interaction.status || 'completed'
    };
}

/**
 * Ejecuta client.interactions.create() recorriendo la cascada de modelos configurados.
 */
async function createVertexInteractionWithFallback(client, requestOptions, logTag = 'VertexAI') {
    if (!client || !client.interactions || typeof client.interactions.create !== 'function') {
        throw new Error(`GoogleGenAI Interactions API no está inicializada en ${logTag}`);
    }

    const candidateModels = getVertexCandidateModels();
    let lastError = null;

    for (const modelName of candidateModels) {
        try {
            const request = buildInteractionRequest({
                ...requestOptions,
                model: modelName
            });
            const interaction = await client.interactions.create(request);
            const payload = extractInteractionPayload(interaction);
            if (payload && payload.text) {
                return payload;
            }
        } catch (err) {
            lastError = err;
            console.warn(`⚠️ [${logTag} Fallo - ${modelName}]:`, err.message);
        }
    }

    throw (lastError || new Error(`No se pudo conectar con Vertex AI Interactions API en ${logTag}.`));
}

module.exports = {
    ALLOWED_THINKING_LEVELS,
    VERTEX_DURABLE_CACHE_POLICY,
    getVertexCandidateModels,
    getVertexGenerativeEndpoint,
    normalizeThinkingLevel,
    createVertexGenAiClient,
    buildInteractionGenerationConfig,
    buildInteractionRequest,
    toInteractionSteps,
    extractInteractionPayload,
    createVertexInteractionWithFallback
};
