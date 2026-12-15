const fs = require('fs');
const path = require('path');

jest.mock('../../src/domain/repositories/docenteRepository', () => ({
    findQuestionsInBankBatch: jest.fn(),
    recordSeenQuestions: jest.fn().mockResolvedValue()
}));

jest.mock('../../src/domain/repositories/medicoRepository', () => ({
    findQuestionsInBankBatch: jest.fn(),
    recordSeenQuestions: jest.fn().mockResolvedValue()
}));

const docenteRepository = require('../../src/domain/repositories/docenteRepository');
const medicoRepository = require('../../src/domain/repositories/medicoRepository');
const docenteService = require('../../src/domain/services/docenteService');
const medicoService = require('../../src/domain/services/medicoService');
const {
    VERTEX_DURABLE_CACHE_POLICY,
    getVertexCandidateModels,
    normalizeThinkingLevel,
    buildInteractionGenerationConfig,
    buildInteractionRequest,
    toInteractionSteps,
    extractInteractionPayload,
    createVertexInteractionWithFallback
} = require('../../src/infrastructure/config/vertexAiConfig');
const { generatePlatformSupportText } = require('../../src/infrastructure/services/platformSupportGateway');

const ROOT = path.resolve(__dirname, '../..');

function readProjectFile(relPath) {
    return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Vertex AI model configuration, Sniper-RAG Eradication & Supabase Explicit GRANTs', () => {
    const originalEnv = { ...process.env };

    afterEach(() => {
        process.env = { ...originalEnv };
        jest.clearAllMocks();
    });

    test('ACT-01 & ACT-02: Vertex AI Interactions API enforces default models, store:false, thinking_level and omits deprecated sampling params', () => {
        delete process.env.VERTEX_MODEL_PRIMARY;
        delete process.env.VERTEX_MODEL_FALLBACK;
        delete process.env.VERTEX_THINKING_LEVEL;

        expect(getVertexCandidateModels()).toEqual(['gemini-3.5-flash-lite', 'gemini-3.6-flash']);

        const defaultGenConfig = buildInteractionGenerationConfig({ maxOutputTokens: 2048 });
        expect(defaultGenConfig).toEqual({
            max_output_tokens: 2048
        });
        expect(defaultGenConfig).not.toHaveProperty('temperature');
        expect(defaultGenConfig).not.toHaveProperty('topP');
        expect(defaultGenConfig).not.toHaveProperty('top_p');
        expect(defaultGenConfig).not.toHaveProperty('topK');
        expect(defaultGenConfig).not.toHaveProperty('top_k');
        expect(defaultGenConfig).not.toHaveProperty('thinking_budget');
        expect(defaultGenConfig).not.toHaveProperty('thinkingBudget');

        const reqPayload = buildInteractionRequest({
            model: 'gemini-3.5-flash-lite',
            input: 'Hola',
            systemInstruction: 'Responde JSON.',
            maxOutputTokens: 4096,
            responseMimeType: 'application/json',
            thinkingLevel: 'MEDIUM'
        });
        expect(reqPayload).toEqual({
            model: 'gemini-3.5-flash-lite',
            input: 'Hola',
            store: false,
            system_instruction: 'Responde JSON.',
            generation_config: {
                max_output_tokens: 4096,
                thinking_level: 'medium'
            },
            response_format: {
                type: 'text',
                mime_type: 'application/json'
            }
        });

        expect(normalizeThinkingLevel('minimal')).toBe('minimal');
        expect(normalizeThinkingLevel('low')).toBe('low');
        expect(normalizeThinkingLevel('medium')).toBe('medium');
        expect(normalizeThinkingLevel('high')).toBe('high');
        expect(normalizeThinkingLevel('invalid_budget')).toBeNull();
    });

    test('Interactions API natively separates thought steps, preserves Thought Signatures, and converts multi-turn multimodal steps', async () => {
        const steps = toInteractionSteps([
            { role: 'user', parts: [{ text: 'Pregunta 1' }] },
            { role: 'model', parts: [{ text: 'Respuesta 1', thoughtSignature: 'sig-turn-1' }] },
            { role: 'user', parts: [{ text: 'Mira imagen' }, { inlineData: { mimeType: 'image/png', data: 'AAA=' } }] }
        ]);
        expect(steps).toEqual([
            { type: 'user_input', content: [{ type: 'text', text: 'Pregunta 1' }] },
            { type: 'thought', signature: 'sig-turn-1' },
            { type: 'model_output', content: [{ type: 'text', text: 'Respuesta 1' }] },
            {
                type: 'user_input',
                content: [
                    { type: 'text', text: 'Mira imagen' },
                    { type: 'image', mime_type: 'image/png', data: 'AAA=' }
                ]
            }
        ]);

        const mockInteraction = {
            status: 'completed',
            steps: [
                { type: 'thought', signature: 'sig-vertex-36-xyz', summary: [{ type: 'text', text: 'Internal chain of thought' }] },
                { type: 'model_output', content: [{ type: 'text', text: '{"answer":"Respuesta pedagógica"}' }] }
            ],
            output_text: '{"answer":"Respuesta pedagógica"}'
        };

        const extracted = extractInteractionPayload(mockInteraction);
        expect(extracted).toEqual({
            text: '{"answer":"Respuesta pedagógica"}',
            thoughtSignature: 'sig-vertex-36-xyz',
            status: 'completed'
        });

        delete process.env.VERTEX_MODEL_PRIMARY;
        delete process.env.VERTEX_MODEL_FALLBACK;
        const mockCreate = jest.fn()
            .mockRejectedValueOnce(new Error('primary transient 503'))
            .mockResolvedValueOnce(mockInteraction);

        const cascaded = await createVertexInteractionWithFallback(
            { interactions: { create: mockCreate } },
            { input: 'Test', maxOutputTokens: 256, responseMimeType: 'application/json', store: false },
            'TestCascade'
        );
        expect(cascaded.text).toBe('{"answer":"Respuesta pedagógica"}');
        expect(mockCreate).toHaveBeenCalledTimes(2);
        expect(mockCreate.mock.calls[0][0].model).toBe('gemini-3.5-flash-lite');
        expect(mockCreate.mock.calls[0][0].store).toBe(false);
        expect(mockCreate.mock.calls[1][0].model).toBe('gemini-3.6-flash');
    });

    test('ACT-03: Durable Caching policy documents 24h implicit retention and valid EPHEMERAL PATCH helper', () => {
        expect(VERTEX_DURABLE_CACHE_POLICY.retentionType).toBe('DURABLE');
        expect(VERTEX_DURABLE_CACHE_POLICY.defaultTtlHours).toBe(24);
        expect(VERTEX_DURABLE_CACHE_POLICY.projects).toEqual(
            expect.arrayContaining(['gen-lang-client-0179928353', 'meducat'])
        );

        const patchSpec = VERTEX_DURABLE_CACHE_POLICY.buildEphemeralPatchConfig('meducat', 'us-central1');
        expect(patchSpec.method).toBe('PATCH');
        expect(patchSpec.url).toBe('https://us-central1-aiplatform.googleapis.com/v1/projects/meducat/cacheConfig');
        expect(patchSpec.body).toEqual({ retentionType: 'EPHEMERAL' });
    });

    test("Los servicios académicos y Hubi usan Interactions API v1 (store:false), sin :generateContent ni parámetros depreciados", async () => {
        const aiFiles = [
            'src/infrastructure/config/vertexAiConfig.js',
            'src/domain/services/tutorAiService.js',
            'src/domain/services/ragService.js',
            'src/domain/services/diagnosticService.js',
            'src/application/controllers/diagnosticController.js'
        ];
        for (const rel of aiFiles) {
            const source = readProjectFile(rel);
            expect(source).not.toMatch(/generativelanguage\.googleapis\.com/i);
            expect(source).not.toMatch(/thinking_budget|thinkingBudget/i);
            expect(source).not.toMatch(/\b(temperature|topP|top_p|top_k)\s*:/);
            expect(source).not.toMatch(/\.models\.generateContent|:generateContent/);
        }
        const hubiGateway = readProjectFile('src/infrastructure/services/platformSupportGateway.js');
        expect(hubiGateway).not.toMatch(/thinking_budget|thinkingBudget|\b(temperature|topP|top_p|topK|top_k)\s*:/);
        expect(hubiGateway).not.toMatch(/:generateContent/);
        expect(hubiGateway).toContain('https://generativelanguage.googleapis.com/v1/interactions');
        expect(hubiGateway).toContain("thinking_level = 'minimal'");
        expect(require('../../src/domain/services/tutorAiService').generateConversationTitle).toBeUndefined();
        expect(fs.existsSync(path.join(ROOT, 'src/domain/utils/textUtils.js'))).toBe(false);

        const originalFetch = global.fetch;
        try {
            process.env.HUBI_AI_STUDIO_API_KEY = 'test-hubi-key';
            delete process.env.HUBI_AI_STUDIO_MODEL;
            global.fetch = jest.fn().mockResolvedValue({
                ok: true,
                status: 200,
                json: async () => ({
                    status: 'completed',
                    steps: [
                        { type: 'thought', signature: 'sig-hubi' },
                        { type: 'model_output', content: [{ type: 'text', text: 'Hola desde Hubi' }] }
                    ]
                })
            });
            const reply = await generatePlatformSupportText({
                systemInstruction: 'Eres Hubi',
                contents: [{ role: 'user', parts: [{ text: '¿Qué es Hub Academia?' }] }]
            });
            expect(reply).toBe('Hola desde Hubi');
            expect(global.fetch).toHaveBeenCalledTimes(1);
            const [url, reqInit] = global.fetch.mock.calls[0];
            expect(url).toBe('https://generativelanguage.googleapis.com/v1/interactions');
            expect(reqInit.headers['Api-Revision']).toBe('2026-05-20');
            const parsedBody = JSON.parse(reqInit.body);
            expect(parsedBody.model).toBe('gemini-3.5-flash-lite');
            expect(parsedBody.store).toBe(false);
            expect(parsedBody.generation_config).toEqual({ max_output_tokens: 512, thinking_level: 'minimal' });
        } finally {
            global.fetch = originalFetch;
        }

        const vertexConfigSrc = readProjectFile('src/infrastructure/config/vertexAiConfig.js');
        expect(vertexConfigSrc).toContain("require('@google/genai')");
        for (const genaiFile of [
            'src/domain/services/tutorAiService.js',
            'src/domain/services/ragService.js',
            'src/domain/services/diagnosticService.js'
        ]) {
            const source = readProjectFile(genaiFile);
            expect(source).not.toContain('@google-cloud/vertexai');
        }
        process.env.VERTEX_MODEL_PRIMARY = 'primary-project-model';
        process.env.VERTEX_MODEL_FALLBACK = 'fallback-project-model';
        expect(getVertexCandidateModels()).toEqual(['primary-project-model', 'fallback-project-model']);
        process.env.VERTEX_MODEL_FALLBACK = 'primary-project-model';
        expect(getVertexCandidateModels()).toEqual(['primary-project-model']);
    });

    test('Sniper-RAG question generation files and endpoints are 100% eradicated', () => {
        expect(fs.existsSync(path.join(ROOT, 'src/domain/services/questionRagService.js'))).toBe(false);
        expect(fs.existsSync(path.join(ROOT, 'src/domain/services/adminAiService.js'))).toBe(false);
        expect(fs.existsSync(path.join(ROOT, 'src/domain/prompts/generationPrompts.js'))).toBe(false);

        const apiRoutes = readProjectFile('src/infrastructure/routes/apiRoutes.js');
        const adminController = readProjectFile('src/application/controllers/adminController.js');
        const adminJs = readProjectFile('src/presentation/public/js/admin.js');

        expect(apiRoutes).not.toMatch(/questions\/generate-ai/);
        expect(adminController).not.toMatch(/generateAiQuestions|adminAiService/);
        expect(adminJs).not.toMatch(/openModal\('ai-question'\)|questions\/generate-ai/);
    });

    test('DocenteService and MedicoService serve exclusively curated BANK questions even when bank count < limit', async () => {
        docenteRepository.findQuestionsInBankBatch.mockResolvedValue([
            {
                id: 'q-doc-1',
                topic: 'Enfoque por competencias',
                question_text: 'Caso pedagógico curado MINEDU',
                options: ['A', 'B', 'C'],
                correct_option_index: 0
            }
        ]);

        const docenteQuiz = await docenteService.generateQuiz(
            { target: 'ASCENSO', career: 'EBR - Primaria', mode: 'standard' },
            'user-123',
            10,
            'advanced'
        );

        expect(docenteQuiz.source).toBe('BANK');
        expect(docenteQuiz.questions).toHaveLength(1);

        medicoRepository.findQuestionsInBankBatch.mockResolvedValue([
            {
                id: 'q-med-1',
                topic: 'Salud Pública',
                question_text: 'Caso clínico curado SERUMS',
                options: ['A', 'B', 'C', 'D'],
                correct_option_index: 1
            }
        ]);

        const medicoQuiz = await medicoService.generateQuiz(
            { target: 'SERUMS', career: 'Medicina Humana', mode: 'standard' },
            'user-123',
            10,
            'advanced'
        );

        expect(medicoQuiz.source).toBe('BANK');
        expect(medicoQuiz.questions).toHaveLength(1);
    });

    test('ACT-04: Supabase SQL schema enforces RLS and explicit GRANT statements for anon, authenticated, and service_role', () => {
        const masterSchema = readProjectFile('src/infrastructure/database/database_schema.sql');

        expect(masterSchema).toMatch(/GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;/i);
        expect(masterSchema).toMatch(/GRANT SELECT ON TABLE[\s\S]*TO anon;/i);
        expect(masterSchema).toMatch(/GRANT SELECT, INSERT, UPDATE, DELETE ON[\s\S]*TO authenticated;/i);
        expect(masterSchema).toMatch(/TO service_role;/i);
        expect(masterSchema).toMatch(/REVOKE ALL ON TABLE[\s\S]*public\.question_bank[\s\S]*FROM PUBLIC, anon, authenticated;/i);
    });
});
