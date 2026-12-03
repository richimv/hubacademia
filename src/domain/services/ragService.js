const axios = require('axios');
const { GoogleAuth } = require('google-auth-library');
const { GoogleGenAI } = require('@google/genai');
const { resolveGoogleAuthOptions } = require('../../infrastructure/config/googleCredentials');
const {
    getVertexCandidateModels,
    getVertexGenerativeEndpoint,
    buildVertexGenerationConfig,
    extractModelResponsePayload
} = require('../../infrastructure/config/vertexAiConfig');

const MAX_EMBEDDING_CACHE_SIZE = 200;
const EMBEDDING_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutos
const MAX_SEARCH_CACHE_SIZE = 100;
const SEARCH_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutos

/**
 * 🚀 RAG SERVICE V7.0: Motor Vectorial Puro (Pinecone + @google/genai Vertex AI)
 * - Inicialización perezosa de GoogleAuth y GoogleGenAI (cero warnings de arranque).
 * - Agentic Rewriter Multi-Dominio (Medicina / Educación).
 * - Sincronizado con text-multilingual-embedding-002 (768 dim).
 */
class RagService {
    constructor() {
        this._genAi = null;
        this._auth = null;
        this._embeddingCache = new Map();
        this._searchCache = new Map();
        this._pineconeHost = process.env.PINECONE_HOST;
        this._pineconeKey = process.env.PINECONE_API_KEY;
    }

    _getAuth() {
        if (!this._auth) {
            const authOptions = resolveGoogleAuthOptions('RagService');
            this._auth = new GoogleAuth({
                scopes: 'https://www.googleapis.com/auth/cloud-platform',
                ...authOptions
            });
        }
        return this._auth;
    }

    _getGenAi() {
        if (!this._genAi) {
            const googleAuthOptions = resolveGoogleAuthOptions('RagService');
            const project = process.env.GOOGLE_CLOUD_PROJECT || 'mock-gcp-project';
            const { location } = getVertexGenerativeEndpoint();
            this._genAi = new GoogleGenAI({
                vertexai: true,
                project,
                location,
                ...(Object.keys(googleAuthOptions).length > 0 ? { googleAuthOptions } : {})
            });
        }
        return this._genAi;
    }

    clearCache() {
        this._embeddingCache.clear();
        this._searchCache.clear();
    }

    get pineconeHost() {
        return process.env.PINECONE_HOST || this._pineconeHost;
    }

    get pineconeKey() {
        return process.env.PINECONE_API_KEY || this._pineconeKey;
    }

    /**
     * 🧠 AGENTIC REWRITER MULTI-DOMINIO: Optimiza la búsqueda según la especialidad.
     */
    async extractSmartTerms(message, specialization, target = '') {
        try {
            const client = this._getGenAi();
            const candidateModels = getVertexCandidateModels();
            const config = buildVertexGenerationConfig({
                maxOutputTokens: 512,
                responseMimeType: 'application/json',
                thinkingLevel: 'minimal'
            });

            const role = specialization === 'medicine'
                ? 'indexador médico experto. Extrae términos clínicos (diagnósticos, síntomas, fármacos, normas NTS/GPC).'
                : 'indexador pedagógico experto. Extrae términos del CNEB, RVM, RM, casuística docente y competencias.';

            const prompt = `Eres un ${role} 
            PREGUNTA DEL USUARIO: "${message}" 
            CONTEXTO/TARGET: ${target}
            Responde SOLO JSON: {"terms": ["término1", "término2", ...]}`;

            let extractedPayload = null;
            for (const modelName of candidateModels) {
                try {
                    const result = await client.models.generateContent({
                        model: modelName,
                        contents: [{ role: 'user', parts: [{ text: prompt }] }],
                        config
                    });
                    const payload = extractModelResponsePayload(result?.response ? result : { response: result });
                    if (payload && payload.text) {
                        extractedPayload = payload;
                        break;
                    }
                } catch (err) {
                    // Continuar al siguiente modelo en cascada
                }
            }

            if (!extractedPayload || !extractedPayload.text) {
                throw new Error('Ningún modelo de la cascada respondió en RagService');
            }

            const cleanJson = extractedPayload.text.replace(/```json\s*/gi, '').replace(/```\s*/gi, '').trim();
            const parsed = JSON.parse(cleanJson);
            return parsed.terms || [];
        } catch (error) {
            console.warn('⚠️ Rewriter IA falló (RagService). Usando fallback heurístico.');
            const cleaned = String(message || '').replace(/[^\w\sáéíóúÁÉÍÓÚñÑ]/g, ' ');
            const stopWords = new Set([
                'modo', 'tutor', 'simulador', 'examen', 'para', 'como', 'sobre', 'este',
                'esta', 'estos', 'estas', 'cual', 'quien', 'donde', 'cuando', 'porque',
                'pregunta', 'respuesta', 'estudiante', 'opcion', 'clave', 'eres'
            ]);
            return cleaned.split(/\s+/)
                .map(w => w.trim())
                .filter(w => w.length > 3 && !stopWords.has(w.toLowerCase()))
                .slice(0, 5);
        }
    }

    /**
     * Normaliza los namespaces hacia los identificadores canónicos de Pinecone.
     */
    normalizeNamespace(rawNamespace) {
        if (!rawNamespace) return 'general';
        const ns = String(rawNamespace).toLowerCase().trim();
        if (['educacion', 'educación', 'docente', 'education', 'cneb', 'minedu'].includes(ns)) {
            return 'education';
        }
        if (['medicina', 'salud', 'clinica', 'clínica', 'medicine', 'minsa', 'essalud'].includes(ns)) {
            return 'medicine';
        }
        return ns || 'general';
    }

    _cleanResourceTitle(rawTitle, rawSource, defaultLabel = 'Biblioteca Especializada') {
        const candidate = rawTitle || rawSource || defaultLabel;
        return candidate
            .replace(/\.pdf$/i, '')
            .replace(/[-_]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    /**
     * Genera un embedding para la búsqueda semántica con caché LRU/TTL en memoria.
     */
    async _getEmbedding(text) {
        try {
            const cleanText = String(text || '').trim();
            if (!cleanText) return null;

            const cacheKey = cleanText.toLowerCase();
            const cached = this._embeddingCache.get(cacheKey);
            if (cached && (Date.now() - cached.timestamp < EMBEDDING_CACHE_TTL_MS)) {
                return cached.vector;
            }

            const client = await this._getAuth().getClient();
            const tokenRes = await client.getAccessToken();
            const location = process.env.GOOGLE_CLOUD_LOCATION || 'us-central1';
            const url = `https://${location}-aiplatform.googleapis.com/v1/projects/${process.env.GOOGLE_CLOUD_PROJECT}/locations/${location}/publishers/google/models/text-multilingual-embedding-002:predict`;

            const response = await axios.post(url, {
                instances: [{ content: cleanText, task_type: 'RETRIEVAL_QUERY' }]
            }, {
                headers: { Authorization: `Bearer ${tokenRes.token}`, 'Content-Type': 'application/json' },
                timeout: 8000
            });

            const vector = response.data.predictions[0].embeddings.values;
            if (vector) {
                if (this._embeddingCache.size >= MAX_EMBEDDING_CACHE_SIZE && !this._embeddingCache.has(cacheKey)) {
                    const oldestKey = this._embeddingCache.keys().next().value;
                    if (oldestKey !== undefined) this._embeddingCache.delete(oldestKey);
                }
                this._embeddingCache.set(cacheKey, { vector, timestamp: Date.now() });
            }
            return vector;
        } catch (error) {
            console.error('❌ Error en Vectorización (Vertex AI):', error.message);
            return null;
        }
    }

    async searchContextSmart(queryText, limit = 10, filters = {}) {
        const specialization = filters.specialization || 'general';
        const namespace = this.normalizeNamespace(filters.namespace || specialization);
        const target = (filters.target || '').toUpperCase();

        const smartTerms = filters.predefinedTerms || await this.extractSmartTerms(queryText, specialization, target);
        const enhancedQuery = (smartTerms && smartTerms.length > 0) ? smartTerms.join(' ') : queryText;

        return this._executeSemanticSearch(enhancedQuery, limit, target, namespace);
    }

    async _executeSemanticSearch(query, limit, target, namespace) {
        const host = this.pineconeHost;
        const key = this.pineconeKey;
        const activeNamespace = this.normalizeNamespace(namespace);

        if (!host || !key) {
            console.warn('⚠️ [RagService] PINECONE_HOST o PINECONE_API_KEY no configurados. Omitiendo búsqueda vectorial.');
            return this._formatResults([], activeNamespace);
        }

        try {
            const searchCacheKey = `${activeNamespace}|${limit}|${String(query || '').trim().toLowerCase()}`;
            const cachedSearch = this._searchCache.get(searchCacheKey);
            if (cachedSearch && (Date.now() - cachedSearch.timestamp < SEARCH_CACHE_TTL_MS)) {
                return cachedSearch.result;
            }

            const vector = await this._getEmbedding(query);
            if (!vector) return this._formatResults([], activeNamespace);

            const response = await axios.post(`https://${host}/query`, {
                vector,
                topK: limit,
                includeMetadata: true,
                namespace: activeNamespace
            }, {
                headers: { 'Api-Key': key, 'Content-Type': 'application/json' },
                timeout: 8000
            });

            const matches = response.data.matches || [];
            const validMatches = matches.filter(m => (m.score === undefined || m.score === null || m.score >= 0.35));

            const results = validMatches.map(m => ({
                content: m.metadata.text || m.metadata.content || '',
                metadata: m.metadata || {},
                score: m.score
            }));

            const formatted = this._formatResults(results, activeNamespace);
            if (this._searchCache.size >= MAX_SEARCH_CACHE_SIZE && !this._searchCache.has(searchCacheKey)) {
                const oldestKey = this._searchCache.keys().next().value;
                if (oldestKey !== undefined) this._searchCache.delete(oldestKey);
            }
            this._searchCache.set(searchCacheKey, { result: formatted, timestamp: Date.now() });
            return formatted;
        } catch (error) {
            console.error(`❌ Error crítico en Pinecone [${activeNamespace}]:`, error.message);
            return this._formatResults([], activeNamespace);
        }
    }

    _formatResults(results, namespace) {
        const labels = {
            medicine: 'Fuente Médica Oficial (MINSA / GPC)',
            education: 'Biblioteca Magisterial Oficial (MINEDU / CNEB)'
        };
        const domainLabel = labels[namespace] || 'Biblioteca Especializada';

        if (!results || results.length === 0) {
            return {
                text: '',
                contextText: '',
                sources: [],
                matchesCount: 0,
                toString() { return ''; }
            };
        }

        const seenSources = new Map();
        const seenContents = new Set();
        const formattedChunks = [];

        results.forEach((res) => {
            const rawContent = (res.content || '').trim();
            if (!rawContent) return;

            const contentHash = rawContent.substring(0, 120);
            if (seenContents.has(contentHash)) return;
            seenContents.add(contentHash);

            const title = this._cleanResourceTitle(res.metadata?.title, res.metadata?.source, domainLabel);
            const rawPage = res.metadata?.page;
            const pageNum = (rawPage !== undefined && rawPage !== null && !isNaN(Number(rawPage)))
                ? Number(rawPage)
                : null;
            const pageStr = pageNum ? ` (Pág. ${pageNum})` : '';

            const sourceKey = `${title}|${pageNum || '0'}`;
            if (!seenSources.has(sourceKey)) {
                seenSources.set(sourceKey, {
                    fuente: title,
                    title,
                    pagina: pageNum || 'No especificada',
                    page: pageNum,
                    source: res.metadata?.source || null,
                    score: res.score || 0
                });
            }

            const chunkIndex = formattedChunks.length + 1;
            formattedChunks.push(`--- FUENTE ${chunkIndex}: [${title}${pageStr}] ---\n${rawContent}\n`);
        });

        const formattedText = formattedChunks.join('\n');
        const uniqueSources = Array.from(seenSources.values());

        return {
            text: formattedText,
            contextText: formattedText,
            sources: uniqueSources,
            matchesCount: formattedChunks.length,
            toString() { return formattedText; }
        };
    }
}

module.exports = new RagService();
