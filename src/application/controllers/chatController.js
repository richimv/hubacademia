const TutorAiService = require('../../domain/services/tutorAiService');
const UsageService = require('../../domain/services/usageService');
const asistenteGuiaKnowledge = require('../../domain/services/asistenteGuiaKnowledge');
const { MAX_MESSAGE_CHARS } = require('../../domain/services/platformSupportService');
const { buildQuizTutorPrompt } = require('../../domain/prompts/chatPrompts');
const { isValidUsageColumn } = require('../../domain/utils/securityUtils');

class ChatController {
    constructor(usageService = null, platformSupportService = null) {
        this.usageService = usageService || new UsageService();
        this.platformSupportService = platformSupportService;
        this.processMessage = this.processMessage.bind(this);
    }

    /**
     * Procesa un mensaje del usuario para el soporte de plataforma, tutor de simulador o tutor de flashcards.
     */
    async processMessage(req, res) {
        try {
            const { message, context, resourceContext = null } = req.body;
            let { conversationId } = req.body;
            const userId = req.user ? req.user.id : null;

            if (typeof message !== 'string' || message.trim() === '') {
                return res.status(400).json({ error: 'El mensaje no puede estar vacío' });
            }

            const isQuizTutor = context && context.type === 'quiz_tutor';
            const isFlashcardTutor = context && context.type === 'flashcard_tutor';
            const isGeneralChat = !isQuizTutor && !isFlashcardTutor;

            if (isGeneralChat) {
                if (message.length > MAX_MESSAGE_CHARS) {
                    return res.status(400).json({ error: `Resume tu consulta a un máximo de ${MAX_MESSAGE_CHARS} caracteres.` });
                }
                res.set('Cache-Control', 'no-store');
                const guideResponse = this.platformSupportService
                    ? await this.platformSupportService.reply({ message, history: req.body.history, registered: Boolean(userId) })
                    : { ...asistenteGuiaKnowledge.matchIntent(message), isStatic: true };
                return res.json({
                    ...guideResponse,
                    conversationId: 'ephemeral',
                    messageId: 'temp',
                    timestamp: new Date().toISOString()
                });
            }

            conversationId = conversationId || 'ephemeral';
            const conversationHistory = req.body.history || [];

            let finalSpecialization;
            if (isFlashcardTutor) {
                finalSpecialization = 'flashcard_tutor';
            } else {
                const rawSpec = req.body.specialization || req.userSpecialization || (context && (context.examContext || context.specialization)) || 'medicine';
                finalSpecialization = (rawSpec.toLowerCase().includes('educa') || rawSpec === 'EDUCACION') ? 'education' : 'medicine';
            }
            const targetExam = (context && context.target) || req.body.target || req.userTarget || (finalSpecialization === 'education' ? 'ASCENSO' : 'SERUMS');

            // RAG solo se activa si req.useRag fue evaluado como true en checkLimitsMiddleware (exclusivo para Quiz Tutor)
            const hasRAGAccess = isQuizTutor ? (req.useRag === true) : false;

            let processedMessage = message;
            if (isFlashcardTutor) {
                const deckCategory = context.deckCategory || 'General';
                const deckName = context.deckName || 'Mazo de Estudio';
                const topic = context.topic || 'General';
                const front = context.front || 'Sin texto';
                const back = context.back || 'Sin texto';
                const hasImages = (context.imageUrl || context.explanationImageUrl) ? 'Sí (imágenes disponibles en la tarjeta)' : 'No';

                let visualSection = '';
                if (context.imageUrl) {
                    visualSection += `\n- IMAGEN DEL ANVERSO / CONCEPTO: ${context.imageUrl}`;
                }
                if (context.explanationImageUrl) {
                    visualSection += `\n- IMAGEN DEL REVERSO / EXPLICACIÓN: ${context.explanationImageUrl}`;
                }

                processedMessage = `[MODO: TUTOR ACADÉMICO MULTIDISCIPLINARIO DE FLASHCARDS]
Eres un tutor y mentor senior en Hub Academia, experto en la disciplina de **${deckCategory}**.
El estudiante está repasando sus tarjetas mnemotécnicas y tiene una duda específica.

ESTRUCTURA DEL MAZO Y CONTEXTO DE LA TARJETA:
- ÁREA TEMÁTICA / DISCIPLINA: ${deckCategory}
- MAZO DE ESTUDIO: ${deckName}
- TEMA ESPECÍFICO: ${topic}
- ANVERSO DE LA TARJETA (Pregunta / Concepto Clave):
${front}
- REVERSO DE LA TARJETA (Respuesta / Fundamento Doctrinal / Explicación):
${back}
- RECURSOS VISUALES: ${hasImages}${visualSection}

DIRECTRICES DE RESPUESTA:
1. Adopta de inmediato la mentalidad, terminología y rigor técnico de la disciplina correspondiente (${deckCategory}). Por ejemplo:
   - Si es **Derecho**: Fundamenta con doctrina jurídica, preceptos normativos, jurisprudencia y principios generales del derecho.
   - Si es **Medicina**: Explica con precisión clínica, fisiopatología, farmacología o guías de práctica.
   - Si es **Educación**: Explica con didáctica pedagógica, enfoque por competencias y lineamientos del CNEB/MINEDU.
   - Si es **Tecnología / Programación**: Explica con rigor técnico de computación, algoritmos, arquitectura de software, redes, bases de datos, ciberseguridad o conceptos de IA, con ejemplos de código limpio cuando aplique.
   - Si es otra materia (**Matemáticas, Historia, Ciencias**): Utiliza el marco teórico y analítico exacto de la materia.
2. Explica con claridad pedagógica y expande el concepto para consolidar el aprendizaje significativo.
3. 🚨 PROHIBICIÓN ESTRICTA: NO hagas referencias a "consultas médicas", "normas de salud" o temas no relacionados a menos que la tarjeta sea explícitamente de esa materia.

PREGUNTA DEL ESTUDIANTE:
${message}`;
            }

            if (isQuizTutor) {
                const built = buildQuizTutorPrompt({
                    context,
                    message,
                    finalSpecialization,
                    targetExam
                });
                processedMessage = built.tutorInstruction;
            }

            let aiResult;
            try {
                aiResult = await TutorAiService.handleChat(processedMessage, conversationHistory, {
                    rawUserMessage: message,
                    target: targetExam,
                    specialization: finalSpecialization,
                    category: (context && context.deckCategory) || null,
                    userTier: req.userTier,
                    namespace: (finalSpecialization === 'medicine' || finalSpecialization === 'education') ? finalSpecialization : 'general',
                    resourceContext,
                    context,
                    useRag: hasRAGAccess
                });
            } catch (aiError) {
                console.error('❌ ERROR CRÍTICO llamando a TutorAiService:', aiError);
                return res.status(500).json({ error: 'El servicio de IA no está disponible' });
            }

            const response = await this.enrichResponse(message, aiResult);

            if (userId && req.usageType) {
                try {
                    if (req.usageType === 'usage_count') {
                        const cost = req.cost || 1;
                        await this.usageService.checkAndIncrementUsage(userId, cost);
                    } else if (isValidUsageColumn(req.usageType)) {
                        const updates = [this.usageService.incrementUsageColumn(userId, req.usageType, 1)];
                        if (req.incrementRag) {
                            updates.push(this.usageService.incrementUsageColumn(userId, 'daily_rag_usage', 1));
                        }
                        await Promise.all(updates);
                    }
                } catch (limitErr) {
                    console.error('⚠️ No se pudo actualizar el límite del usuario:', limitErr.message);
                }
            }

            return res.json({
                ...response,
                conversationId,
                messageId: 'temp',
                timestamp: new Date().toISOString()
            });
        } catch (error) {
            console.error('❌ Error en ChatController.processMessage:', error);
            return res.status(500).json({
                error: 'Error al procesar el mensaje',
                respuesta: 'Lo siento, hubo un error al procesar tu mensaje. Por favor, intenta nuevamente.'
            });
        }
    }

    async enrichResponse(userMessage, llmResult) {
        const { intencion, confianza, respuesta, idioma_detectado, citas, sources, ragSources, contextUsed, thoughtSignature } = llmResult;
        const isRagActive = Boolean(contextUsed && Array.isArray(citas) && citas.length > 0);
        return {
            intencion,
            confianza: confianza || 0.85,
            respuesta,
            citas: isRagActive ? citas : [],
            sources: isRagActive ? (sources || null) : null,
            ragSources: isRagActive ? (Array.isArray(ragSources) ? ragSources : []) : [],
            contextUsed: isRagActive,
            idioma_detectado: idioma_detectado || 'es',
            thoughtSignature: thoughtSignature || null,
            sugerencias: await this.generateChatSuggestions(intencion, llmResult)
        };
    }

    async generateChatSuggestions(intencion, llmResult) {
        if (llmResult.sugerencias && llmResult.sugerencias.length > 0) {
            return llmResult.sugerencias;
        }

        const predefinedSuggestions = {
            duda_teorica: [
                'Dame un ejemplo práctico',
                '¿Por qué las otras opciones se descartan?'
            ],
            consulta_evaluacion: [
                '¿Cuál es la clave normativa?',
                'Resúmeme el criterio principal'
            ]
        };
        return predefinedSuggestions[intencion] || [
            'Quiero saber más',
            'Dame un ejemplo',
            '¿Cómo puedo aplicar esto?'
        ];
    }
}

module.exports = ChatController;
