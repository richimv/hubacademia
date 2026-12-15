const medicoService = require('../../domain/services/medicoService');
const quizSessionService = require('../../domain/services/quizSessionService');
const {
    secureQuizSessionsEnabled,
    sendQuizSessionError,
    resolveUserPlanAccess,
    validateNextBatchAccess,
    validateSimulatorStartAccess,
    resolveSubmissionGrade,
    buildLockedFreeStats,
    buildLockedFreeEvolution,
    buildQuizEvolutionChartData,
    buildSafeTimeFilter,
    extractSeenIds,
    parseDemoExcludeIds,
    handleStartQuizError
} = require('./quizSessionControllerSupport');

class MedicoController {

    async startQuiz(req, res) {
        try {
            const { target, areas, round = 1, limit = 5, topic, career, difficulty, mode } = req.body;
            const user = req.user;

            const finalTarget = target || 'SERUMS';
            const finalCareer = career || 'Medicina Humana';
            let finalAreas = (areas && areas.length > 0) ? areas : (topic ? [topic] : []);

            if (!finalAreas || finalAreas.length === 0) {
                return res.status(400).json({ error: 'Debes configurar tu examen (áreas y especialidad) antes de comenzar.' });
            }

            const accessCheck = validateSimulatorStartAccess({ user, limit, mode, round });
            if (!accessCheck.allowed) {
                return res.status(accessCheck.status).json(accessCheck.payload);
            }

            const { access, shouldIncrementFreeSimulatorUsage, dailySimulatorLimit } = accessCheck;

            console.log(`🎮 Generando Ronda ${round} de ${finalTarget} para ${user.name}. Limit: ${limit}`);

            const seenIds = extractSeenIds(req.body);
            const categoryOptions = { target: finalTarget, areas: finalAreas, career: finalCareer, difficulty, mode };
            const quizData = await medicoService.generateQuiz(categoryOptions, user.id, limit, user.subscriptionTier, seenIds);
            const secureSession = secureQuizSessionsEnabled()
                ? await quizSessionService.createSession({ userId: user.id, domain: 'medicine', questions: quizData.questions })
                : null;

            if (shouldIncrementFreeSimulatorUsage) {
                await medicoService.incrementUserSimulatorUsage(user.id);
            }

            const returnedTopic = quizData.topic || finalAreas[0];
            const logTopic = finalAreas.length > 1 ? `Multi-Área (${finalAreas.length} áreas)` : returnedTopic;
            console.log(`✅ Quiz Generado. Tema Real: ${logTopic} en Target: ${finalTarget}`);

            res.json({
                success: true,
                topic: returnedTopic,
                areas: quizData.areas || finalAreas,
                round: round,
                quizSessionId: secureSession?.quizSessionId || null,
                quizSessionExpiresAt: secureSession?.expiresAt || null,
                questions: secureSession?.questions || quizData.questions,
                isPremium: access.isPremium,
                ephemeral: !access.isPremium,
                ...(access.isPremium ? {} : { dailySimulatorLimit }),
                source: quizData.source
            });

        } catch (error) {
            return handleStartQuizError(res, error, 'Medico');
        }
    }

    async submitScore(req, res) {
        try {
            const { quizSessionId, topic, areas, target, difficulty, career, score, total_questions, questions } = req.body;
            const userId = req.user.id;

            if (!topic || (!quizSessionId && score === undefined)) {
                return res.status(400).json({ error: 'Datos de puntaje incompletos.' });
            }

            if (quizSessionId && !secureQuizSessionsEnabled()) {
                return res.status(409).json({ error: 'El flujo seguro del simulador aún no está habilitado.' });
            }

            const access = resolveUserPlanAccess(req.user);
            const { grading, finalQuestions, finalScore, finalTotal } = await resolveSubmissionGrade({
                quizSessionService,
                quizSessionId,
                userId,
                domain: 'medicine',
                score,
                totalQuestions: total_questions,
                questions
            });

            if (!access.isPremium) {
                if (grading) {
                    await quizSessionService.markSubmitted(grading.sessionId, null);
                }

                return res.json({
                    success: true,
                    persisted: false,
                    historyLocked: true,
                    message: 'Resultado calculado para esta sesión.',
                    attemptId: null,
                    flashcardsCreated: 0,
                    score: finalScore,
                    totalQuestions: finalTotal
                });
            }

            const result = await medicoService.submitQuizResult(userId, {
                topic,
                areas,
                target,
                career,
                difficulty,
                score: finalScore,
                totalQuestions: finalTotal,
                questions: finalQuestions,
                sourceSessionId: grading?.sessionId || null,
                mode: req.body.mode || (finalTotal >= 50 ? 'real' : undefined)
            });

            if (grading) {
                await quizSessionService.markSubmitted(grading.sessionId, result.attemptId);
            }

            if (result.wasCreated !== false && access.isActivePaid) {
                try {
                    await medicoService.incrementUserSimulatorUsage(userId);
                    console.log(`📉 [Simulator Limit] +1 Simulator Usage (Culminación) para Premium: ${req.user.email}`);
                } catch (limitErr) {
                    console.error("⚠️ Error incrementando uso de simulador al culminar (Medico):", limitErr);
                }
            }

            res.json({
                success: true,
                persisted: true,
                message: 'Puntaje registrado exitosamente.',
                attemptId: result.attemptId,
                flashcardsCreated: result.flashcardsCreated,
                score: finalScore,
                totalQuestions: finalTotal
            });

        } catch (error) {
            console.error('Error en submitScore (Medico):', error);
            if (sendQuizSessionError(res, error)) return;
            res.status(500).json({ error: 'Error guardando el puntaje.' });
        }
    }

    async getStats(req, res) {
        try {
            const { context, target, limit, days, areas, career } = req.query;
            const areaList = areas ? areas.split(',') : null;

            if (!req.user) {
                const exampleKpis = {
                    avg_score: "14.5",
                    accuracy: 72,
                    total_correct: 145,
                    total_incorrect: 55,
                    mastered_cards: 12,
                    strongest_topic: "Salud Pública",
                    weakest_topic: "Gestión de Servicios de Salud",
                    radar_data: [
                        { subject: "Ética e Interculturalidad", accuracy: 85, correct: 40, total: 47 },
                        { subject: "Salud Pública", accuracy: 80, correct: 38, total: 47 },
                        { subject: "Gestión de Servicios de Salud", accuracy: 75, correct: 35, total: 47 },
                        { subject: "Investigación", accuracy: 68, correct: 32, total: 47 },
                        { subject: "Cuidado Integral de Salud", accuracy: 60, correct: 28, total: 47 }
                    ],
                    system_deck_id: "example-deck",
                    isGuest: true
                };
                return res.json({ success: true, kpis: exampleKpis });
            }

            const access = resolveUserPlanAccess(req.user);
            if (!access.isPremium) {
                const lockedKpis = buildLockedFreeStats({ isDocente: false });
                return res.json({
                    success: true,
                    historyLocked: true,
                    isPremium: false,
                    kpis: lockedKpis
                });
            }

            const kpis = await medicoService.getUserQuizStats(req.user.id, context || 'MEDICINA', target, limit, days, areaList, career);
            res.json({ success: true, kpis });
        } catch (error) {
            console.error('Error en getStats (Medico):', error);
            res.status(500).json({ error: 'Error obteniendo estadísticas.' });
        }
    }

    async getEvolution(req, res) {
        try {
            const { target, limit, days, areas, career } = req.query;
            const areaList = areas ? areas.split(',') : null;

            if (!req.user) {
                const exampleChart = {
                    labels: ["1 Mar", "2 Mar", "3 Mar", "4 Mar", "5 Mar"],
                    scores: ["12.0", "13.5", "12.8", "15.0", "14.5"]
                };
                return res.json({ success: true, chart: exampleChart });
            }

            const access = resolveUserPlanAccess(req.user);
            if (!access.isPremium) {
                const lockedChart = buildLockedFreeEvolution({ isDocente: false });
                return res.json({
                    success: true,
                    historyLocked: true,
                    isPremium: false,
                    chart: lockedChart
                });
            }

            const userId = req.user.id;
            const medicoRepository = require('../../domain/repositories/medicoRepository');
            const timeFilter = buildSafeTimeFilter(days);

            const data = await medicoRepository.getQuizEvolution(userId, target, limit, timeFilter, areaList, career);
            const chartData = buildQuizEvolutionChartData(data);

            res.json({ success: true, chart: chartData });
        } catch (error) {
            console.error('Error fetching evolution (Medico):', error);
            res.status(500).json({ error: 'Error obteniendo evolución.' });
        }
    }

    async getNextBatch(req, res) {
        try {
            const accessCheck = validateNextBatchAccess(req.user);
            if (!accessCheck.allowed) {
                return res.status(accessCheck.status).json(accessCheck.payload);
            }

            const { quizSessionId, target, areas, difficulty, topic, career, seenIds, mode } = req.body;
            const userId = req.user.id;

            if (secureQuizSessionsEnabled() && !quizSessionId) {
                return res.status(400).json({ error: 'Identificador de sesión requerido.' });
            }

            const finalTarget = target || 'SERUMS';
            const finalCareer = career || 'Medicina Humana';
            let finalAreas = (areas && areas.length > 0) ? areas : (topic ? [topic] : []);

            if (!finalAreas || finalAreas.length === 0) {
                return res.status(400).json({ error: 'Configuración de áreas no encontrada.' });
            }

            const batchLimit = parseInt(req.body.limit, 10) || 10;
            const result = await medicoService.generateQuiz(
                { target: finalTarget, areas: finalAreas, career: finalCareer, difficulty, mode, configType: req.body.configType },
                userId,
                batchLimit,
                req.user.subscriptionTier,
                seenIds || []
            );
            const secureQuestions = secureQuizSessionsEnabled() && quizSessionId
                ? await quizSessionService.appendQuestions({
                    sessionId: quizSessionId,
                    userId,
                    domain: 'medicine',
                    questions: result.questions
                })
                : null;

            res.json({
                success: true,
                quizSessionId: quizSessionId || null,
                questions: secureQuestions || result.questions,
                areas: result.areas || finalAreas,
                source: result.source
            });

        } catch (error) {
            console.error('❌ [Error] getNextBatch (Medico):', error);
            if (sendQuizSessionError(res, error)) return;
            if (error.message && error.message.includes("No hay preguntas disponibles")) {
                return res.status(404).json({ error: error.message, noQuestions: true });
            }
            res.status(500).json({ error: 'Error cargando más preguntas.' });
        }
    }

    async getDemoQuestions(req, res) {
        try {
            const limit = parseInt(req.query.limit, 10) || 10;
            const excludeIds = parseDemoExcludeIds(req.query.excludeIds);
            
            const target = req.query.target || 'SERUMS';
            const career = req.query.career || null;
            const difficulty = req.query.difficulty || null;
            const areas = req.query.areas || null;

            const medicoRepository = require('../../domain/repositories/medicoRepository');
            const questions = await medicoRepository.getRandomDemoQuestions(limit, excludeIds, target, career, difficulty, areas);
            const secureSession = secureQuizSessionsEnabled()
                ? await quizSessionService.createSession({
                    userId: req.user?.id || null,
                    domain: 'medicine',
                    questions
                })
                : null;

            res.json({
                success: true,
                quizSessionId: secureSession?.quizSessionId || null,
                quizSessionExpiresAt: secureSession?.expiresAt || null,
                questions: secureSession?.questions || questions,
                topic: `DEMO: ${target}`,
                isPremium: false,
                source: 'BANK'
            });
        } catch (error) {
            console.error('Error fetching demo questions (Medico):', error);
            if (sendQuizSessionError(res, error)) return;
            res.status(500).json({ error: 'Error cargando preguntas de demostración.' });
        }
    }

    async answerQuestion(req, res) {
        try {
            if (!secureQuizSessionsEnabled()) {
                return res.status(404).json({ error: 'Flujo seguro no habilitado.' });
            }
            const { quizSessionId, sessionQuestionId, selectedOptionIndex } = req.body;
            const answer = await quizSessionService.recordAnswer({
                sessionId: quizSessionId,
                sessionQuestionId,
                selectedOptionIndex,
                userId: req.user?.id || null,
                domain: 'medicine'
            });
            res.json({ success: true, answer });
        } catch (error) {
            console.error('Error registrando respuesta (Medico):', error);
            if (sendQuizSessionError(res, error)) return;
            res.status(500).json({ error: 'Error registrando la respuesta.' });
        }
    }
}

module.exports = new MedicoController();
