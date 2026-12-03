const { GoogleGenAI } = require('@google/genai');
const path = require('path');
const fs = require('fs');
const RagService = require('./ragService');
const chatPrompts = require('../prompts/chatPrompts');
const securityUtils = require('../utils/securityUtils');
const gcsMediaStorage = require('../../infrastructure/storage/gcsMediaStorage');

const { resolveGoogleAuthOptions } = require('../../infrastructure/config/googleCredentials');
const {
    getVertexCandidateModels,
    getVertexGenerativeEndpoint,
    buildVertexGenerationConfig,
    extractModelResponsePayload
} = require('../../infrastructure/config/vertexAiConfig');

const MAX_TOPIC_CACHE_SIZE = 200;
const TOPIC_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutos

/**
 * 🎓 TUTOR AI SERVICE V8.0: El Cerebro del Chat y Tutoría.
 * - Migrado a @google/genai en modo Vertex AI (lazy-init, cero warnings de arranque).
 * - Circulación obligatoria de Thought Signatures en sesiones multi-turno.
 * - RAG Semántico (Pinecone) exclusivo para Quiz Tutor (Advanced/Admin).
 */
class TutorAiService {
    constructor() {
        this._topicCache = new Map();
        this.genAi = null;
        this._genAiInitialized = false;
    }

    /**
     * Inicializa el cliente @google/genai en modo Vertex AI de forma perezosa y silenciosa.
     */
    _getGenAi() {
        if (this.genAi) return this.genAi;
        if (this._genAiInitialized) return null;
        this._genAiInitialized = true;

        try {
            const googleAuthOptions = resolveGoogleAuthOptions('TutorAiService');
            const project = process.env.GOOGLE_CLOUD_PROJECT || 'mock-gcp-project';
            const { location } = getVertexGenerativeEndpoint();
            this.genAi = new GoogleGenAI({
                vertexai: true,
                project,
                location,
                ...(Object.keys(googleAuthOptions).length > 0 ? { googleAuthOptions } : {})
            });
        } catch (err) {
            console.warn('⚠️ TutorAiService: GoogleGenAI no inicializado:', err.message);
            this.genAi = null;
        }
        return this.genAi;
    }

    /**
     * Obtiene temas en caché para una conversación con control de expiración TTL.
     */
    _getCachedTopics(conversationId) {
        if (!this._topicCache || !this._topicCache.has(conversationId)) return null;
        const entry = this._topicCache.get(conversationId);
        if (Array.isArray(entry)) return entry;
        if (entry && Array.isArray(entry.topics)) {
            if (Date.now() - (entry.timestamp || 0) <= TOPIC_CACHE_TTL_MS) {
                return entry.topics;
            }
            this._topicCache.delete(conversationId);
        }
        return null;
    }

    /**
     * Guarda temas en caché con cota máxima (LRU/FIFO) y marca de tiempo TTL.
     */
    _setCachedTopics(conversationId, topics) {
        if (!this._topicCache) this._topicCache = new Map();
        if (this._topicCache.size >= MAX_TOPIC_CACHE_SIZE && !this._topicCache.has(conversationId)) {
            const oldestKey = this._topicCache.keys().next().value;
            if (oldestKey !== undefined) {
                this._topicCache.delete(oldestKey);
            }
        }
        this._topicCache.set(conversationId, {
            topics,
            timestamp: Date.now()
        });
    }

    /**
     * Extrae imágenes en base64 de un texto y resuelve imágenes de GCS / locales
     * a partir del texto y del objeto context (Quiz y Flashcards) para la API de Gemini.
     */
    async _extractMultimodalParts(text, context = null) {
        const parts = [];
        if (!text && !context) return { cleanedText: '', parts };

        const visitedSources = new Set();

        if (text) {
            const base64Regex = /data:(image\/[a-z0-9-+.]+);base64,([^"'\s)>]+)/gi;
            let match;
            while ((match = base64Regex.exec(text)) !== null) {
                const mimeType = match[1];
                const base64Data = match[2].replace(/\s/g, '');
                if (base64Data && !visitedSources.has(base64Data.substring(0, 40))) {
                    visitedSources.add(base64Data.substring(0, 40));
                    parts.push({
                        inlineData: {
                            mimeType,
                            data: base64Data
                        }
                    });
                }
            }
        }

        const rawCandidates = [];

        if (text) {
            const imgSrcRegex = /<img[^>]+src=["']([^"']+)["']/gi;
            let match;
            while ((match = imgSrcRegex.exec(text)) !== null) {
                rawCandidates.push(match[1]);
            }
        }

        if (context) {
            if (context.caseImageUrl) rawCandidates.push(context.caseImageUrl);
            if (context.imageUrl) rawCandidates.push(context.imageUrl);
            if (context.explanationImageUrl) rawCandidates.push(context.explanationImageUrl);

            const extraTextFields = [
                context.caseDescription,
                context.case_description,
                context.front,
                context.questionText,
                context.question_text,
                context.question,
                context.back,
                context.explanation
            ];

            extraTextFields.forEach(field => {
                if (typeof field === 'string') {
                    const imgRegex = /<img[^>]+src=["']([^"']+)["']/gi;
                    let m;
                    while ((m = imgRegex.exec(field)) !== null) {
                        rawCandidates.push(m[1]);
                    }
                }
            });
        }

        for (const candidate of rawCandidates) {
            if (!candidate || typeof candidate !== 'string') continue;
            if (parts.length >= 4) break;

            if (candidate.startsWith('data:image/')) {
                const b64Match = candidate.match(/data:(image\/[a-z0-9-+.]+);base64,([^"'\s)>]+)/i);
                if (b64Match) {
                    const key = b64Match[2].substring(0, 40);
                    if (!visitedSources.has(key)) {
                        visitedSources.add(key);
                        parts.push({
                            inlineData: {
                                mimeType: b64Match[1],
                                data: b64Match[2].replace(/\s/g, '')
                            }
                        });
                    }
                }
                continue;
            }

            const gcsPath = gcsMediaStorage.resolveGcsPath(candidate);

            if (gcsPath) {
                try {
                    if (visitedSources.has(gcsPath)) continue;
                    visitedSources.add(gcsPath);

                    const ext = path.extname(gcsPath).toLowerCase();
                    const mimeType = ext === '.png' ? 'image/png' : (ext === '.jpg' || ext === '.jpeg') ? 'image/jpeg' : 'image/webp';

                    const buffer = await gcsMediaStorage.downloadImageBuffer(gcsPath);
                    if (buffer && buffer.length > 0) {
                        parts.push({
                            inlineData: {
                                mimeType,
                                data: buffer.toString('base64')
                            }
                        });
                    }
                } catch (gcsErr) {
                    console.warn(`⚠️ [TutorAiService] No se pudo descargar imagen de GCS (${gcsPath}):`, gcsErr.message);
                }
                continue;
            }

            if (candidate.startsWith('/assets/') || candidate.startsWith('assets/')) {
                try {
                    const cleanPath = candidate.replace(/^\/+/, '');
                    if (visitedSources.has(cleanPath)) continue;
                    visitedSources.add(cleanPath);

                    const localFullPath = path.join(__dirname, '../../presentation/public', cleanPath);
                    if (fs.existsSync(localFullPath)) {
                        const buffer = fs.readFileSync(localFullPath);
                        const ext = path.extname(cleanPath).toLowerCase();
                        const mimeType = ext === '.png' ? 'image/png' : (ext === '.jpg' || ext === '.jpeg') ? 'image/jpeg' : 'image/webp';
                        parts.push({
                            inlineData: {
                                mimeType,
                                data: buffer.toString('base64')
                            }
                        });
                    }
                } catch (localErr) {
                    console.warn(`⚠️ [TutorAiService] Error leyendo asset local (${candidate}):`, localErr.message);
                }
            }
        }

        const cleanedText = (text || '').replace(/data:(image\/[a-z0-9-+.]+);base64,([^"'\s)>]+)/gi, '[Imagen Adjunta]');

        return { cleanedText, parts };
    }

    /**
     * Ejecuta una llamada resiliente hacia Vertex AI vía @google/genai
     * preservando Thought Signatures y sin parámetros de muestreo depreciados.
     */
    async _callModelResilientWithMetadata(contents, systemPrompt, options = {}) {
        let lastError = null;
        const client = this._getGenAi();

        if (client && client.models && typeof client.models.generateContent === 'function') {
            const candidateModels = getVertexCandidateModels();
            const generationConfig = buildVertexGenerationConfig({
                maxOutputTokens: options.maxOutputTokens || 8192,
                responseMimeType: options.responseMimeType || 'application/json',
                thinkingLevel: options.thinkingLevel || process.env.VERTEX_TUTOR_THINKING_LEVEL || null
            });

            const config = {
                ...generationConfig,
                ...(systemPrompt ? { systemInstruction: systemPrompt } : {})
            };

            for (const modelName of candidateModels) {
                try {
                    const result = await client.models.generateContent({
                        model: modelName,
                        contents,
                        config
                    });

                    const payload = extractModelResponsePayload(result?.response ? result : { response: result });
                    if (payload && payload.text) {
                        return payload;
                    }
                } catch (err) {
                    lastError = err;
                    console.warn(`⚠️ [TutorAiService Fallo - ${modelName}]:`, err.message);
                }
            }
        }

        console.error('❌ [TutorAiService] La llamada a Vertex AI falló con todos los modelos de la cascada.');
        throw (lastError || new Error('GoogleGenAI no está inicializado'));
    }

    async _callModelResilient(contents, systemPrompt, options = {}) {
        const payload = await this._callModelResilientWithMetadata(contents, systemPrompt, options);
        return payload.text;
    }

    /**
     * Maneja la conversación del usuario con el Tutor.
     * Optimizado: solo invoca extractSmartTerms() y Pinecone RAG cuando useRag === true en medicine/education.
     */
    async handleChat(userMessage, history = [], filters = {}) {
        const { cleanedText: preCleanedMessage, parts: imageParts } = await this._extractMultimodalParts(userMessage, filters.context);

        const message = securityUtils.sanitizeInputForAI(preCleanedMessage, securityUtils.LIMITS.CONTEXT_TEXT);
        const conversationId = filters.conversationId || 'default';

        const target = (filters.target || 'ENAM').toUpperCase();
        const specialization = filters.specialization || 'medicine';
        const namespace = filters.namespace || specialization;

        try {
            if (!this._topicCache) this._topicCache = new Map();

            const resourceContext = filters.resourceContext || null;
            const plainResourceText = resourceContext?.content_html
                ? resourceContext.content_html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
                : '';
            const isShortResource = Boolean(plainResourceText && plainResourceText.length > 0 && plainResourceText.length < 15000);

            const shouldRunRag = Boolean(
                filters.useRag === true &&
                specialization !== 'flashcard_tutor' &&
                (['medicine', 'education'].includes(specialization) || (resourceContext && !isShortResource))
            );

            let smartTopics = [];
            let ragQuerySeed = message;
            if (filters.context && filters.context.type === 'quiz_tutor') {
                const qTopic = filters.context.topic || filters.context.area || '';
                const qText = (filters.context.questionText || '').replace(/<[^>]*>/g, ' ').trim();
                const studentDoubt = (filters.rawUserMessage || '').trim();
                ragQuerySeed = `${qTopic ? `Tema: ${qTopic}. ` : ''}${qText}. Consulta: ${studentDoubt}`.trim();
                if (!ragQuerySeed) ragQuerySeed = message;
            } else if (filters.rawUserMessage) {
                ragQuerySeed = filters.rawUserMessage;
            }

            if (shouldRunRag) {
                smartTopics = await RagService.extractSmartTerms(ragQuerySeed, specialization, target);

                const cachedTopics = this._getCachedTopics(conversationId);
                if ((!smartTopics || smartTopics.length === 0 || smartTopics[0].toLowerCase() === 'ninguno') && cachedTopics) {
                    smartTopics = cachedTopics;
                } else if (smartTopics && smartTopics.length > 0 && smartTopics[0].toLowerCase() !== 'ninguno') {
                    this._setCachedTopics(conversationId, smartTopics);
                }
            }

            const mainSearchQuery = (smartTopics && smartTopics.length > 0) ? smartTopics.join(' ') : ragQuerySeed;

            let context = '';
            let retrievedRagData = null;

            if (resourceContext) {
                if (isShortResource) {
                    context = `--- CONTEXTO OFICIAL DEL RECURSO: "${resourceContext.title}" ---\n${plainResourceText}\n\n[INSTRUCCIONES DE RESPUESTA]:\nResponde a la pregunta del usuario utilizando este material como tu base de verdad técnica primaria. Si la pregunta requiere profundizar o no está explícita aquí, usa tu experiencia clínica/pedagógica para dar una respuesta rica y veraz.`;
                } else if (filters.useRag === true) {
                    retrievedRagData = await RagService.searchContextSmart(
                        `${resourceContext.title} ${mainSearchQuery}`,
                        8,
                        {
                            mode: 'SEMANTIC',
                            target,
                            namespace,
                            predefinedTerms: smartTopics
                        }
                    );
                    context = (retrievedRagData && typeof retrievedRagData === 'object' && retrievedRagData.contextText !== undefined)
                        ? retrievedRagData.contextText
                        : (retrievedRagData ? String(retrievedRagData) : '');

                    if (!context || context.trim() === '') {
                        if (plainResourceText && plainResourceText.length > 0) {
                            context = `--- CONTEXTO OFICIAL DEL RECURSO (Fragmento Contingencia): "${resourceContext.title}" ---\n${plainResourceText.substring(0, 20000)}\n\n[INSTRUCCIONES DE RESPUESTA]:\nResponde a la pregunta utilizando este fragmento del material como tu base primaria de verdad.`;
                        } else {
                            context = `[MODO ASISTENTE DE RECURSO - FALLBACK GENERATIVO EXPERTO]\nTema principal de estudio: "${resourceContext.title}".\nResponde directamente con una explicación experta y estructurada sobre el tema del título.`;
                        }
                    }
                } else {
                    context = `[MODO ASISTENTE DE RECURSO - FALLBACK GENERATIVO EXPERTO]\nTema principal de estudio: "${resourceContext.title}".\nResponde directamente con una explicación experta y estructurada sobre el tema del título.`;
                }
            } else if (shouldRunRag) {
                retrievedRagData = await RagService.searchContextSmart(mainSearchQuery, 20, {
                    mode: 'SEMANTIC',
                    target,
                    namespace,
                    predefinedTerms: smartTopics
                });
                context = (retrievedRagData && typeof retrievedRagData === 'object' && retrievedRagData.contextText !== undefined)
                    ? retrievedRagData.contextText
                    : (retrievedRagData ? String(retrievedRagData) : '');
            }

            const hasRagContext = Boolean(
                retrievedRagData &&
                Array.isArray(retrievedRagData.sources) &&
                retrievedRagData.sources.length > 0 &&
                context &&
                context.trim().length > 0
            );

            const systemPrompt = chatPrompts.buildPrompt(specialization, target, context, { hasRagContext });

            const contents = history.map(h => {
                const role = (h.role === 'user' || h.sender === 'user') ? 'user' : 'model';
                const text = h.content || '';
                const cleanedText = text.replace(/data:(image\/[a-z0-9-+.]+);base64,([a-zA-Z0-9+/=\s\r\n]+?)(?=["'\s\)])/gi, '[Imagen]');
                const part = { text: cleanedText };
                if (role === 'model' && typeof h.thoughtSignature === 'string' && h.thoughtSignature.trim()) {
                    part.thoughtSignature = h.thoughtSignature;
                }
                return {
                    role,
                    parts: [part]
                };
            });

            const userParts = [{ text: message }];
            if (imageParts && imageParts.length > 0) {
                userParts.push(...imageParts);
            }
            contents.push({ role: 'user', parts: userParts });

            const modelPayload = await this._callModelResilientWithMetadata(contents, systemPrompt, {
                thinkingLevel: filters.thinkingLevel || null
            });
            const rawText = modelPayload.text;
            const thoughtSignature = modelPayload.thoughtSignature || null;

            const parsed = this._parseAiResponse(rawText);
            let sanitizedRespuesta = parsed.respuesta || '';

            if (!hasRagContext) {
                sanitizedRespuesta = sanitizedRespuesta
                    .replace(/,\s*Pág\.?\s*\d+/gi, '')
                    .replace(/\s*\(\s*Pág\.?\s*\d+\s*\)/gi, '')
                    .replace(/\[\s*([^\]]+?)\s*,\s*Pág\.?\s*\d+\s*\]/gi, '[$1]')
                    .replace(/\[\s*Pág\.?\s*\d+\s*\]/gi, '');
            }

            sanitizedRespuesta = sanitizedRespuesta.replace(/Caso-[A-Za-z0-9_-]+/gi, 'esta casuística');

            const rawCitas = Array.isArray(parsed?.citas) ? parsed.citas : [];
            let finalizedCitas = [];

            if (hasRagContext) {
                if (rawCitas.length > 0) {
                    finalizedCitas = rawCitas.map(c => {
                        if (typeof c === 'string') {
                            return { fuente: c, pagina: 'Consultada' };
                        }
                        const fuente = c.fuente || c.documento || c.title || c.recurso || 'Documento Oficial';
                        const pagina = c.pagina || c.page || 'Consultada';
                        return { fuente, pagina };
                    }).filter(c => c.fuente);
                }

                if (finalizedCitas.length === 0 && retrievedRagData?.sources && retrievedRagData.sources.length > 0) {
                    finalizedCitas = retrievedRagData.sources.slice(0, 3).map(s => ({
                        fuente: s.title || s.fuente || 'Documento Oficial',
                        pagina: s.page ? `Pág. ${s.page}` : (s.pagina || 'Consultada')
                    }));
                }
            }

            const ragSourcesSummary = (hasRagContext && retrievedRagData?.sources && retrievedRagData.sources.length > 0)
                ? retrievedRagData.sources.map(s => `${s.title}${s.page ? ` (Pág. ${s.page})` : ''}`).join(', ')
                : null;

            return {
                intencion: parsed?.intencion || `consulta_${specialization}`,
                respuesta: sanitizedRespuesta,
                sugerencias: Array.isArray(parsed?.sugerencias) ? parsed.sugerencias : [],
                citas: finalizedCitas,
                idioma_detectado: parsed?.idioma_detectado || 'es',
                confianza: 0.9,
                contextUsed: hasRagContext,
                sources: ragSourcesSummary,
                ragSources: hasRagContext ? (retrievedRagData?.sources || []) : [],
                thoughtSignature
            };
        } catch (error) {
            console.error('❌ Error en TutorAiService:', error.message);
            throw error;
        }
    }

    /**
     * Parsea la respuesta del modelo IA de forma ultra-resiliente.
     */
    _parseAiResponse(rawText) {
        if (!rawText || typeof rawText !== 'string') {
            return { intencion: 'consulta', respuesta: '', sugerencias: [], idioma_detectado: 'es' };
        }

        let text = rawText.trim();

        const codeBlockMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
        if (codeBlockMatch && codeBlockMatch[1]) {
            text = codeBlockMatch[1].trim();
        }

        try {
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed.respuesta === 'string' && parsed.respuesta.trim()) {
                const rawCitas = Array.isArray(parsed.citas) ? parsed.citas : (Array.isArray(parsed.fuentes) ? parsed.fuentes : []);
                return {
                    intencion: parsed.intencion || 'consulta',
                    respuesta: this._cleanResponseText(parsed.respuesta),
                    sugerencias: Array.isArray(parsed.sugerencias) ? parsed.sugerencias : [],
                    citas: rawCitas,
                    idioma_detectado: parsed.idioma_detectado || 'es'
                };
            }
        } catch (e) {
            // Continuar a la extracción semántica defensiva
        }

        const respKeyMatch = text.match(/"respuesta"\s*:\s*"/i);
        if (respKeyMatch) {
            const valueStartIndex = respKeyMatch.index + respKeyMatch[0].length;
            const remainder = text.substring(valueStartIndex);

            const boundaryRegex = /",\s*"(?:sugerencias|citas|fuentes|idioma_detectado|intencion|confianza|sources|contextUsed)"\s*:|"\s*\}\s*$/i;
            const boundaryMatch = remainder.match(boundaryRegex);

            let extractedRespuesta = '';
            if (boundaryMatch) {
                extractedRespuesta = remainder.substring(0, boundaryMatch.index);
            } else {
                const lastBraceIdx = remainder.lastIndexOf('}');
                if (lastBraceIdx !== -1) {
                    const quoteBefore = remainder.lastIndexOf('"', lastBraceIdx);
                    extractedRespuesta = quoteBefore !== -1 ? remainder.substring(0, quoteBefore) : remainder.substring(0, lastBraceIdx);
                } else {
                    extractedRespuesta = remainder;
                }
            }

            let sugerencias = [];
            const sugMatch = text.match(/"sugerencias"\s*:\s*\[([\s\S]*?)\]/i);
            if (sugMatch && sugMatch[1]) {
                try {
                    sugerencias = JSON.parse(`[${sugMatch[1]}]`);
                } catch (err) {}
            }

            let citas = [];
            const citMatch = text.match(/"(?:citas|fuentes)"\s*:\s*\[([\s\S]*?)\]/i);
            if (citMatch && citMatch[1]) {
                try {
                    citas = JSON.parse(`[${citMatch[1]}]`);
                } catch (err) {}
            }

            let intencion = 'consulta';
            const intMatch = text.match(/"intencion"\s*:\s*"([^"]+)"/i);
            if (intMatch && intMatch[1]) intencion = intMatch[1];

            let idioma = 'es';
            const langMatch = text.match(/"idioma_detectado"\s*:\s*"([^"]+)"/i);
            if (langMatch && langMatch[1]) idioma = langMatch[1];

            return {
                intencion,
                respuesta: this._cleanResponseText(extractedRespuesta),
                sugerencias,
                citas: Array.isArray(citas) ? citas : [],
                idioma_detectado: idioma
            };
        }

        return {
            intencion: 'consulta',
            respuesta: this._cleanResponseText(text),
            sugerencias: [],
            idioma_detectado: 'es'
        };
    }

    /**
     * Sanitiza el texto de respuesta final preservando comandos LaTeX.
     */
    _cleanResponseText(text) {
        if (!text || typeof text !== 'string') return '';
        let cleaned = text.trim();

        const codeBlockMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
        if (codeBlockMatch && codeBlockMatch[1]) {
            cleaned = codeBlockMatch[1].trim();
        }

        if (cleaned.startsWith('{') && (cleaned.includes('"respuesta"') || cleaned.includes('"intencion"'))) {
            try {
                const parsed = JSON.parse(cleaned);
                if (parsed && typeof parsed.respuesta === 'string') {
                    cleaned = parsed.respuesta;
                }
            } catch (e) {
                const respKeyMatch = cleaned.match(/"respuesta"\s*:\s*"/i);
                if (respKeyMatch) {
                    const valStart = respKeyMatch.index + respKeyMatch[0].length;
                    const remainder = cleaned.substring(valStart);
                    const boundaryMatch = remainder.match(/",\s*"(?:sugerencias|idioma_detectado|intencion|confianza|sources|contextUsed)"\s*:|"\s*\}\s*$/i);
                    if (boundaryMatch) {
                        cleaned = remainder.substring(0, boundaryMatch.index);
                    } else {
                        const lastBraceIdx = remainder.lastIndexOf('}');
                        if (lastBraceIdx !== -1) {
                            const quoteBefore = remainder.lastIndexOf('"', lastBraceIdx);
                            cleaned = quoteBefore !== -1 ? remainder.substring(0, quoteBefore) : remainder.substring(0, lastBraceIdx);
                        }
                    }
                }
            }
        }

        cleaned = cleaned
            .replace(/\\r\\n/g, '\n')
            .replace(/\r\n/g, '\n')
            .replace(/\\"/g, '"');

        const latexNRemainders = 'eq|abla|eg|u|otin|i|ull|exists|rightarrow|leftarrow|subseteq|supseteq|less|gtr|leq|geq|sim|cong|mid|atural';
        const latexNRegex = new RegExp(`\\\\n(?!(?:${latexNRemainders})\\b)`, 'g');
        cleaned = cleaned.replace(latexNRegex, '\n');

        cleaned = cleaned
            .replace(/^\s*\{\s*"respuesta"\s*:\s*"/i, '')
            .replace(/^\s*\{\s*"intencion"\s*:\s*"[^"]*",\s*"respuesta"\s*:\s*"/i, '')
            .replace(/"\s*,\s*"sugerencias"[\s\S]*\}\s*$/i, '')
            .replace(/"\s*\}\s*$/i, '');

        return cleaned.trim();
    }

    async generateConversationTitle(userMessage, botResponse) {
        try {
            const prompt = `Analiza el primer intercambio de un chat y genera un título corto, elegante y descriptivo de máximo 5 palabras.
            Usuario: ${userMessage}
            IA: ${botResponse.substring(0, 150)}...
            
            Devuelve un JSON con el campo "titulo".`;

            const contents = [{ role: 'user', parts: [{ text: prompt }] }];
            const systemInstruction = 'Eres un experto en síntesis de contenido. Generas títulos para chats de medicina y educación.';
            const rawText = await this._callModelResilient(contents, systemInstruction);

            let parsed;
            try {
                parsed = JSON.parse(rawText);
            } catch (e) {
                const cleaned = rawText.replace(/```json\s*/gi, '').replace(/```\s*/gi, '').trim();
                try {
                    parsed = JSON.parse(cleaned);
                } catch (e2) {
                    parsed = { titulo: userMessage.substring(0, 30) };
                }
            }

            return parsed.titulo || userMessage.substring(0, 30);
        } catch (error) {
            console.error('⚠️ Error generando título:', error.message);
            return userMessage.substring(0, 30) + '...';
        }
    }
}

module.exports = new TutorAiService();
