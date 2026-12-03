const { GoogleGenAI } = require('@google/genai');
const { generateEducationDiagnostic } = require('./educationDiagnosticService');
const mineduScoringService = require('./mineduScoringService');
const securityUtils = require('../utils/securityUtils');
const { resolveGoogleAuthOptions } = require('../../infrastructure/config/googleCredentials');
const {
    getVertexCandidateModels,
    getVertexGenerativeEndpoint,
    buildVertexGenerationConfig,
    extractModelResponsePayload
} = require('../../infrastructure/config/vertexAiConfig');

class DiagnosticService {
    constructor(options = {}) {
        this.genAi = options?.genAi || options?.vertexAi || null;
        this._genAiInitialized = Boolean(this.genAi);
    }

    /**
     * Genera un diagnóstico heurístico inteligente basado en los datos reales del usuario
     * para usuarios gratuitos (Free), básicos (Basic), invitados (Guest) y fallback de IA.
     */
    generateHeuristicDiagnostic(stats, context = 'MEDICINA') {
        if (context === 'EDUCACION') return generateEducationDiagnostic(stats);
        const accuracy = Number(stats?.accuracy) || 0;
        const avgScore = Number(stats?.avg_score) || 0;

        let readinessLevel = 'Nivel Inicial';
        let readinessIndex = 45;

        if (accuracy >= 80 || avgScore >= 16) {
            readinessLevel = 'Nivel Sobresaliente';
            readinessIndex = Math.min(Math.round(accuracy * 0.6 + (avgScore / 20 * 100) * 0.4), 98);
        } else if (accuracy >= 65 || avgScore >= 13) {
            readinessLevel = 'Nivel Competente';
            readinessIndex = Math.min(Math.round(accuracy * 0.6 + (avgScore / 20 * 100) * 0.4), 84);
        } else if (accuracy >= 45 || avgScore >= 9) {
            readinessLevel = 'Nivel en Desarrollo';
            readinessIndex = Math.max(Math.round(accuracy * 0.6 + (avgScore / 20 * 100) * 0.4), 45);
        } else {
            readinessLevel = 'Nivel Inicial';
            readinessIndex = Math.max(Math.round(accuracy * 0.6 + (avgScore / 20 * 100) * 0.4), 25);
        }

        let topics = [];
        if (context !== 'EDUCACION' && Array.isArray(stats?.radar_data)) {
            topics = stats.radar_data.filter(t => t && t.subject);
        } else if (context !== 'EDUCACION' && stats?.radar_data && typeof stats.radar_data === 'object') {
            topics = Object.entries(stats.radar_data).map(([subject, acc]) => ({
                subject,
                accuracy: Number(acc) || 0,
                correct: 0,
                total: 0
            }));
        }

        topics.sort((a, b) => b.accuracy - a.accuracy);

        let strengths = '';
        let weaknesses = '';
        let strategy = '';
        let sprint = [];

        if (topics.length === 0) {
            strengths = `
                <div style="display:flex; align-items:center; gap:0.5rem; margin-bottom:0.75rem;">
                    <span style="font-size:0.72rem; font-weight:700; padding:2px 8px; border-radius:6px; background:var(--primary-glow-sm, rgba(13,148,136,0.1)); color:var(--primary); border:1px solid var(--primary-glow, rgba(13,148,136,0.25)); text-transform:uppercase; letter-spacing:0.04em;">ESTÁNDAR OFICIAL MINSA / ASPEFAM</span>
                </div>
                <p style="color:var(--text-secondary); font-size:0.85rem; line-height:1.6; margin-bottom:1rem;">Las pruebas oficiales médicas (SERUMS/ENAM) ponderan con alta carga las siguientes especialidades troncales:</p>
                <ul style="margin:0; padding:0; list-style:none;">
                    <li style="display:flex; align-items:start; gap:0.75rem; margin-bottom:0.75rem; color:var(--text-main); font-size:0.85rem; line-height:1.4;">
                        <i class="fas fa-check-circle" style="color:var(--primary); margin-top:2px;"></i>
                        <span>Diagnóstico y terapéutica en <strong>Medicina Interna</strong> y <strong>Pediatría</strong> basada en guías clínicas.</span>
                    </li>
                    <li style="display:flex; align-items:start; gap:0.75rem; margin-bottom:0.75rem; color:var(--text-main); font-size:0.85rem; line-height:1.4;">
                        <i class="fas fa-check-circle" style="color:var(--primary); margin-top:2px;"></i>
                        <span>Manejo de algoritmos de shock, soporte vital y emergencias en el primer nivel de atención.</span>
                    </li>
                </ul>
            `;
            weaknesses = `
                <div style="display:flex; align-items:center; gap:0.5rem; margin-bottom:0.75rem;">
                    <span style="font-size:0.72rem; font-weight:700; padding:2px 8px; border-radius:6px; background:var(--surface-hover); color:var(--text-secondary); border:1px solid var(--border-color); text-transform:uppercase; letter-spacing:0.04em;">CALIBRACIÓN PENDIENTE</span>
                </div>
                <p style="color:var(--text-secondary); font-size:0.85rem; line-height:1.6; margin-bottom:1rem;">Es necesario medir tu nivel inicial para identificar qué áreas requieren mayor refuerzo:</p>
                <ul style="margin:0; padding:0; list-style:none;">
                    <li style="display:flex; align-items:start; gap:0.75rem; margin-bottom:0.75rem; color:var(--text-main); font-size:0.85rem; line-height:1.4;">
                        <i class="fas fa-exclamation-triangle" style="color:var(--text-muted); margin-top:2px;"></i>
                        <span>Sin calibración en <strong>Salud Pública, Epidemiología y Gestión</strong> (Grupo D del SERUMS).</span>
                    </li>
                    <li style="display:flex; align-items:start; gap:0.75rem; margin-bottom:0.75rem; color:var(--text-main); font-size:0.85rem; line-height:1.4;">
                        <i class="fas fa-exclamation-triangle" style="color:var(--text-muted); margin-top:2px;"></i>
                        <span>Casos de alto riesgo materno-perinatal en <strong>Ginecología y Obstetricia</strong>.</span>
                    </li>
                </ul>
            `;
            strategy = 'Resuelve tu primer simulacro de 10 preguntas para diagnosticar tus áreas fuertes y focos de refuerzo.';
            sprint = [
                { step: 1, title: 'Calibración Inicial', desc: 'Completa un Simulacro Rápido (10q) para obtener tu primera radiografía de aciertos.' },
                { step: 2, title: 'Estudio Guiado', desc: 'Realiza simulacros de 20 preguntas leyendo los sustentos de cada caso clínico.' },
                { step: 3, title: 'Repaso de Salud Pública', desc: 'Refuerza la Norma Técnica MINSA y Cuidado Integral de Salud para el SERUMS.' }
            ];
        } else {
            const best1 = topics[0];
            const best2 = topics.length > 1 ? topics[1] : null;

            const reversed = [...topics].reverse();
            const worst1 = reversed[0];
            const worst2 = (reversed.length > 1 && reversed[1].subject !== worst1.subject) ? reversed[1] : null;

            const bestTotalStr1 = best1.total ? ` (${best1.correct}/${best1.total} aciertos)` : '';
            const bestTotalStr2 = (best2 && best2.total) ? ` (${best2.correct}/${best2.total} aciertos)` : '';
            const worstFailStr1 = worst1.total ? ` (${worst1.total - worst1.correct} fallas en ${worst1.total} reactivos)` : '';
            const worstFailStr2 = (worst2 && worst2.total) ? ` (${worst2.total - worst2.correct} fallas en ${worst2.total} reactivos)` : '';

            strengths = `
                <div style="display:flex; align-items:center; gap:0.5rem; margin-bottom:0.75rem;">
                    <span style="font-size:0.72rem; font-weight:700; padding:2px 8px; border-radius:6px; background:var(--primary-glow-sm, rgba(13,148,136,0.1)); color:var(--primary); border:1px solid var(--primary-glow, rgba(13,148,136,0.25)); text-transform:uppercase; letter-spacing:0.04em;">${readinessLevel.toUpperCase()}</span>
                    <span style="font-size:0.75rem; color:var(--text-secondary);">${accuracy}% Precisión Global</span>
                </div>
                <p style="color:var(--text-secondary); font-size:0.85rem; line-height:1.6; margin-bottom:1rem;">Tu perfil de respuestas refleja solvencia diagnóstica y criterio clínico en tus áreas top:</p>
                <ul style="margin:0; padding:0; list-style:none;">
                    <li style="display:flex; align-items:start; gap:0.75rem; margin-bottom:0.75rem; color:var(--text-main); font-size:0.85rem; line-height:1.4;">
                        <i class="fas fa-check-circle" style="color:var(--primary); margin-top:2px;"></i>
                        <span>Excelente precisión clínica en <strong>${best1.subject}</strong> con un <strong>${best1.accuracy}%</strong> de aciertos${bestTotalStr1}. Evidencias buen manejo de algoritmos diagnósticos y tratamiento.</span>
                    </li>
                    ${best2 ? `
                    <li style="display:flex; align-items:start; gap:0.75rem; margin-bottom:0.75rem; color:var(--text-main); font-size:0.85rem; line-height:1.4;">
                        <i class="fas fa-check-circle" style="color:var(--primary); margin-top:2px;"></i>
                        <span>Buen criterio clínico en <strong>${best2.subject}</strong> (${best2.accuracy}% de efectividad${bestTotalStr2}), manteniendo una base terapéutica sólida.</span>
                    </li>` : ''}
                </ul>
            `;

            weaknesses = `
                <div style="display:flex; align-items:center; gap:0.5rem; margin-bottom:0.75rem;">
                    <span style="font-size:0.72rem; font-weight:700; padding:2px 8px; border-radius:6px; background:var(--surface-hover); color:var(--text-secondary); border:1px solid var(--border-color); text-transform:uppercase; letter-spacing:0.04em;">FOCO CLÍNICO PRIORITARIO</span>
                </div>
                <p style="color:var(--text-secondary); font-size:0.85rem; line-height:1.6; margin-bottom:1rem;">Se detectaron áreas clínicas críticas con margen de error que deben reforzarse:</p>
                <ul style="margin:0; padding:0; list-style:none;">
                    <li style="display:flex; align-items:start; gap:0.75rem; margin-bottom:0.75rem; color:var(--text-main); font-size:0.85rem; line-height:1.4;">
                        <i class="fas fa-exclamation-triangle" style="color:var(--text-muted); margin-top:2px;"></i>
                        <span>Foco de refuerzo inmediato en <strong>${worst1.subject}</strong> con <strong>${worst1.accuracy}%</strong> de precisión${worstFailStr1}. Requiere repaso de normas técnicas y manejo de casos complejos.</span>
                    </li>
                    ${worst2 ? `
                    <li style="display:flex; align-items:start; gap:0.75rem; margin-bottom:0.75rem; color:var(--text-main); font-size:0.85rem; line-height:1.4;">
                        <i class="fas fa-exclamation-triangle" style="color:var(--text-muted); margin-top:2px;"></i>
                        <span>Inestabilidad en <strong>${worst2.subject}</strong> (${worst2.accuracy}% de aciertos${worstFailStr2}), donde los distractores farmacológicos aumentan la tasa de fallo.</span>
                    </li>` : ''}
                </ul>
            `;

            strategy = `Enfócate en resolver simulacros en ${worst1.subject} para dominar el diagnóstico diferencial y guías clínicas clave antes de la prueba oficial.`;
            sprint = [
                { step: 1, title: `Protocolos de ${worst1.subject}`, desc: `Revisa guías de práctica clínica y algoritmos de manejo para ${worst1.subject}.` },
                { step: 2, title: 'Simulacros Modo Estudio', desc: 'Entrena con reactivos comentados para afianzar el diagnóstico diferencial y tratamiento.' },
                { step: 3, title: `Retención en ${best1.subject}`, desc: `Mantén la memoria activa en ${best1.subject} con repasos ágiles de 10 preguntas.` }
            ];
        }

        const upgradeCallout = `
            <div style="margin-top:1.25rem; padding:1.1rem; background:var(--surface-hover); border:1px solid var(--border-color); border-radius:12px;">
                <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:0.4rem; flex-wrap:wrap; gap:0.5rem;">
                    <span style="font-weight:700; color:var(--text-main); font-size:0.75rem; text-transform:uppercase; letter-spacing:0.05em;">👑 Auditoría Cognitiva IA (Plan Avanzado)</span>
                    <span style="font-size:0.7rem; background:var(--primary-glow-sm, rgba(59,130,246,0.12)); color:var(--primary); border:1px solid var(--primary-glow, rgba(59,130,246,0.25)); padding:2px 6px; border-radius:6px; font-weight:700;">Deep Reasoning</span>
                </div>
                <p style="color:var(--text-secondary); margin:0 0 0.75rem 0; font-size:0.83rem; line-height:1.5;">Desbloquea análisis en tiempo real generados por Gemini con <strong>detección de sesgos de razonamiento</strong>, <strong>píldoras High-Yield</strong> y <strong>auditoría de preguntas trampa</strong>.</p>
                <a href="/pricing" style="display:inline-flex; align-items:center; gap:0.35rem; font-size:0.75rem; font-weight:700; color:var(--primary); text-decoration:none;">Activar Plan Avanzado <i class="fas fa-arrow-right"></i></a>
            </div>
        `;

        weaknesses += upgradeCallout;

        return {
            strengths,
            weaknesses,
            strategy,
            readinessIndex,
            readinessLevel,
            sprint,
            source: 'heuristic'
        };
    }

    /**
     * Inicializa el cliente @google/genai en modo Vertex AI de forma perezosa y silenciosa.
     */
    _getGenAi() {
        if (this.genAi) return this.genAi;
        if (this._genAiInitialized) return null;
        this._genAiInitialized = true;

        try {
            const googleAuthOptions = resolveGoogleAuthOptions('DiagnosticService');
            const project = process.env.GOOGLE_CLOUD_PROJECT || 'mock-gcp-project';
            const { location } = getVertexGenerativeEndpoint();
            this.genAi = new GoogleGenAI({
                vertexai: true,
                project,
                location,
                ...(Object.keys(googleAuthOptions).length > 0 ? { googleAuthOptions } : {})
            });
        } catch (err) {
            console.warn('⚠️ DiagnosticService: GoogleGenAI no inicializado:', err.message);
            this.genAi = null;
        }
        return this.genAi;
    }

    /**
     * Invoca la cascada de modelos Gemini vía @google/genai (Vertex AI) para generar el diagnóstico cognitivo.
     */
    async _callGeminiDiagnostic(prompt) {
        const client = this._getGenAi();
        if (!client || !client.models || typeof client.models.generateContent !== 'function') {
            throw new Error('GoogleGenAI no está inicializado en DiagnosticService');
        }

        const candidateModels = getVertexCandidateModels();
        const config = buildVertexGenerationConfig({
            maxOutputTokens: 2048,
            responseMimeType: 'application/json',
            thinkingLevel: process.env.VERTEX_DIAGNOSTIC_THINKING_LEVEL || null
        });
        let lastError = null;

        for (const modelName of candidateModels) {
            try {
                const result = await client.models.generateContent({
                    model: modelName,
                    contents: prompt,
                    config
                });
                const payload = extractModelResponsePayload(result?.response ? result : { response: result });
                if (payload && payload.text) {
                    return payload.text;
                }
            } catch (err) {
                lastError = err;
                console.warn(`⚠️ [DiagnosticService Fallo - ${modelName}]:`, err.message);
            }
        }

        throw (lastError || new Error('No se pudo conectar con Vertex AI en ningún modelo de la cascada.'));
    }

    /**
     * Construye el prompt de auditoría cognitiva adaptado a MEDICINA o EDUCACION.
     */
    _buildDiagnosticPrompt(stats, context, educationSummary = null) {
        let tutorRole = 'Tutor Médico experto y evaluador del Examen Nacional de Medicina (ENAM / SERUMS / Residentado)';
        let examType = 'médico cirujano en preparación intensiva para sus exámenes oficiales nacionales';
        let areaLabel = 'RENDIMIENTO Y MATRIZ POR ÁREAS CLÍNICAS';
        let scaleSectionPrompt = '';
        let strengthTextPrompt = 'El análisis debe centrarse en el dominio clínico, razonamiento diagnóstico, correlación fisiopatológica y precisión terapéutica. Destaca sus áreas más sólidas con porcentajes reales de acierto.';
        let weaknessTextPrompt = 'Identifica patrones de error sistemático, sesgos diagnósticos (ej. sesgo de anclaje, confusión en dosis críticas o no reconocer signos de alarma) y el riesgo real en el puntaje de la prueba oficial.';
        let highYieldPrompt = "Una 'Píldora Clínica High-Yield' de alto impacto que suelen preguntar en los exámenes oficiales sobre una de sus áreas débiles.";
        let step1Title = 'Refuerzo Clínico y Guías Oficiales';
        let step2Title = 'Entrenamiento en Descarte Rápido';
        let step3Title = 'Simulacros de Alta Exigencia';

        if (context === 'EDUCACION') {
            const targetScale = stats.targetScale || 2;
            const cutoff = mineduScoringService.getScaleCutoff(targetScale);
            const mineduScore = educationSummary?.mineduEvaluation?.mineduScore ?? ((stats.minedu_score !== undefined && !isNaN(parseFloat(stats.minedu_score)))
                ? parseFloat(stats.minedu_score)
                : Math.round(((stats.avg_score / 20) * 90) * 10) / 10);
            const gap = Math.round((mineduScore - cutoff.minPoints) * 10) / 10;
            const statusStr = gap >= 0
                ? `+${gap.toFixed(1)} pts de margen (PROYECCIÓN APROBATORIA)`
                : `-${Math.abs(gap).toFixed(1)} pts de déficit (BRECHA POR CUBRIR)`;

            tutorRole = 'Asesor Pedagógico Especialista en Evaluación y Currículo Nacional (CNEB / Minedu)';
            examType = `docente en preparación para la Prueba Nacional de Ascenso de Escala Magisterial (Postula a: ${cutoff.name})`;
            areaLabel = 'RENDIMIENTO GLOBAL SIN CLASIFICACIÓN TEMÁTICA';
            scaleSectionPrompt = `
                ESCALA OBJETIVO DEL POSTULANTE (MINEDU):
                - Meta Postulada: ${cutoff.name}
                - Puntaje Mínimo Requerido: ${cutoff.minPoints} / 90 puntos (equiv. ${cutoff.vigesimalEquivalent}/20)
                - Puntaje Actual Estimado: ${mineduScore} / 90 puntos
                - Estado frente al Corte: ${statusStr}
                `;
            strengthTextPrompt = 'Describe únicamente la nota, precisión y volumen de respuestas observados. No se dispone de ejes temáticos ni del contenido de las respuestas: no atribuyas competencias o fortalezas pedagógicas específicas.';
            weaknessTextPrompt = `Describe el margen o brecha frente al corte configurado de ${cutoff.minPoints} puntos. No inventes patrones de error, debilidades por área, velocidad ni tendencias temporales. La proyección de práctica no garantiza aprobación oficial.`;
            highYieldPrompt = 'Una sugerencia general de estudio, identificada como recomendación y no como una debilidad detectada en el usuario.';
            step1Title = 'Revisión de respuestas incorrectas';
            step2Title = 'Casuísticas de Retroalimentación y Rúbricas';
            step3Title = 'Simulacros Oficiales MINEDU (60q)';
        }

        return `
            Actúa como un ${tutorRole}.
            Analiza el historial de rendimiento de un ${examType}:
            
            Nota Promedio: ${stats.avg_score} / 20
            Precisión Global: ${stats.accuracy}%
            ${context === 'EDUCACION' ? `Preguntas respondidas: ${stats.total_questions ?? 'Sin volumen disponible'}. No hay datos fiables de rendimiento por ejes temáticos.` : ''}
            Tarjetas Repasadas y Dominadas: ${stats.mastered_cards}
            ${scaleSectionPrompt}
            
            ${areaLabel}:
            ${JSON.stringify(stats.radar_data, null, 2)}
            
            TAREA:
            Genera una auditoría diagnóstica cognitiva profunda de alto nivel profesional y analítico. Detecta sesgos de razonamiento, patrones de error frente a distractores y oportunidades críticas de mejora antes de la prueba oficial. Usa un tono de mentor de élite: analítico, riguroso, pero altamente motivador y accionable.
            
            JSON ESTRICTO:
            {
                "readinessIndex": 82,
                "readinessLevel": "Nivel Competente Avanzado",
                "strengths": "HTML sin etiquetas <html> o <body>. Usa <p style='color:var(--text-secondary); font-size:0.85rem; line-height:1.6; margin-bottom:1rem;'> para un resumen inicial. Luego usa <ul style='margin:0; padding:0; list-style:none;'> con items <li style='display:flex; align-items:start; gap:0.75rem; margin-bottom:0.75rem; color:var(--text-main); font-size:0.85rem; line-height:1.4;'><i class='fas fa-check-circle' style='color:var(--primary); margin-top:2px;'></i><span>...</span></li>. ${strengthTextPrompt} Menciona su precisión específica.",
                "weaknesses": "Mismo formato HTML (Párrafo + Lista ul/li). El icono de la lista debe ser: <i class='fas fa-crosshairs' style='color:var(--text-muted); margin-top:2px;'></i>. ${weaknessTextPrompt}",
                "strategy": "Texto conciso de 1 o 2 oraciones con la recomendación de estudio más importante para su próxima sesión.",
                "highYieldTip": "${highYieldPrompt}",
                "sprint": [
                    { "step": 1, "title": "${step1Title}", "desc": "Acción concreta de estudio y revisión teórica recomendada." },
                    { "step": 2, "title": "${step2Title}", "desc": "Acción de práctica focalizada en simuladores comentados." },
                    { "step": 3, "title": "${step3Title}", "desc": "Acción de consolidación y prueba de velocidad para la prueba oficial." }
                ]
            }
            `;
    }

    /**
     * Genera el diagnóstico cognitivo por IA (Vertex AI vía @google/genai) para cuentas Advanced/Admin
     * con fallback determinista hacia generateHeuristicDiagnostic.
     */
    async generateDiagnosticInsight({
        user = null,
        userTier = null,
        stats: rawStats,
        context: rawContext = 'MEDICINA',
        targetScale: rawTargetScale,
        target: rawTarget,
        fallbackToStatic = false
    } = {}) {
        const context = typeof rawContext === 'string'
            ? (rawContext.toUpperCase().replace(/[^A-Z]/g, '').substring(0, 20) || 'MEDICINA')
            : 'MEDICINA';

        if (!rawStats || (context !== 'EDUCACION' && !rawStats.radar_data)) {
            const missingErr = new Error('Faltan datos estadísticos para analizar.');
            missingErr.code = 'MISSING_DIAGNOSTIC_STATS';
            throw missingErr;
        }

        const stats = securityUtils.validateDiagnosticStats(rawStats);
        const targetScale = rawTargetScale || rawStats.targetScale || stats.targetScale || 2;
        stats.targetScale = targetScale;
        if (context === 'EDUCACION') stats.radar_data = [];
        if (rawTarget && !stats.target) stats.target = rawTarget;

        const educationSummary = context === 'EDUCACION' ? generateEducationDiagnostic(stats) : null;
        if (educationSummary && !educationSummary.hasHistory) {
            return educationSummary;
        }

        const resolvedTier = String(
            userTier ||
            (user && (user.role === 'admin' ? 'admin' : (user.subscriptionTier || user.subscription_tier))) ||
            'free'
        ).toLowerCase();

        if ((resolvedTier !== 'advanced' && resolvedTier !== 'admin') || fallbackToStatic) {
            return this.generateHeuristicDiagnostic(stats, context);
        }

        const prompt = this._buildDiagnosticPrompt(stats, context, educationSummary);

        try {
            const rawText = await this._callGeminiDiagnostic(prompt);
            let diagnostic = JSON.parse(rawText.replace(/```json/g, '').replace(/```/g, '').trim());
            if (!diagnostic || !['strengths', 'weaknesses', 'strategy'].every(key => typeof diagnostic[key] === 'string')) {
                throw new Error('INVALID_DIAGNOSTIC_RESPONSE');
            }
            diagnostic.source = 'ai';
            if (educationSummary) {
                diagnostic = {
                    ...diagnostic,
                    source: 'ai',
                    hasHistory: true,
                    readinessIndex: educationSummary.readinessIndex,
                    readinessLevel: educationSummary.readinessLevel,
                    ...(educationSummary.mineduEvaluation ? { mineduEvaluation: educationSummary.mineduEvaluation } : {})
                };
            }
            return diagnostic;
        } catch (err) {
            console.warn('⚠️ [Diagnóstico IA Fallback] Usando motor heurístico enriquecido por:', err.message);
            return this.generateHeuristicDiagnostic(stats, context);
        }
    }
}

module.exports = DiagnosticService;
