/** Gemini Developer Interactions API (v1, store: false) is authorized only for public company support, never academic tutors. */
const {
    toInteractionSteps,
    extractInteractionPayload
} = require('../config/vertexAiConfig');

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const INTERACTIONS_API_URL = 'https://generativelanguage.googleapis.com/v1/interactions';
const INTERACTIONS_API_REVISION = '2026-05-20';
const REQUEST_TIMEOUT_MS = 10000;

function providerError(code) {
    return Object.assign(new Error('El servicio de atención no está disponible.'), { code });
}

async function generatePlatformSupportText({ systemInstruction, contents }) {
    const apiKey = process.env.HUBI_AI_STUDIO_API_KEY?.trim();
    if (!apiKey) throw providerError('NOT_CONFIGURED');
    const model = (process.env.HUBI_AI_STUDIO_MODEL || DEFAULT_MODEL).trim();
    if (!/^gemini-[a-z0-9.-]+$/.test(model)) throw providerError('INVALID_MODEL');

    const generationConfig = { max_output_tokens: 512 };
    if (/^gemini-3[.-]/.test(model)) generationConfig.thinking_level = 'minimal';

    const payload = {
        model,
        input: toInteractionSteps(contents),
        system_instruction: systemInstruction,
        store: false,
        generation_config: generationConfig
    };

    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS);
    try {
        const response = await fetch(INTERACTIONS_API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey,
                'Api-Revision': INTERACTIONS_API_REVISION
            },
            body: JSON.stringify(payload),
            signal: abort.signal
        });
        if (!response.ok) throw providerError(response.status === 429 ? 'QUOTA_EXCEEDED' : 'PROVIDER_REJECTED');
        const data = await response.json();
        if (data?.status && !['completed', 'incomplete'].includes(data.status)) {
            throw providerError('CONTENT_BLOCKED');
        }
        const extracted = extractInteractionPayload(data);
        const text = extracted?.text?.trim();
        if (!text) throw providerError('EMPTY_RESPONSE');
        return text;
    } catch (error) {
        // Never propagate a request object, provider body, key, or user input to application logs.
        throw providerError(['NOT_CONFIGURED', 'INVALID_MODEL', 'QUOTA_EXCEEDED', 'PROVIDER_REJECTED', 'CONTENT_BLOCKED', 'EMPTY_RESPONSE'].includes(error.code) ? error.code : 'PROVIDER_UNAVAILABLE');
    } finally {
        clearTimeout(timer);
    }
}

module.exports = { generatePlatformSupportText };
