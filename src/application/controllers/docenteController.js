const docenteService = require('../../domain/services/docenteService');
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
const mineduScoringService = require('../../domain/services/mineduScoringService');

class DocenteController {

    async startQuiz(req, res) {
        try {
            const { target, round = 1, limit = 5, career, difficulty, mode } = req.body;
            const user = req.user;

            const finalTarget = target || 'ASCENSO';
            const finalCareer = career || 'EBR - Primaria';
            const finalAreas = []; // Legacy thematic filters are intentionally ignored in education.


            const accessCheck = validateSimulatorStartAccess({ user, limit, mode, round });
            if (!accessCheck.allowed) {
                return res.status(accessCheck.status).json(accessCheck.payload);
            }

            const { access, shouldIncrementFreeSimulatorUsage, dailySimulatorLimit } = accessCheck;

            console.log(`🎮 Generando Ronda ${round} de ${finalTarget} para ${user.name}. Limit: ${limit}`);

            const seenIds = extractSeenIds(req.body);
            const categoryOptions = { target: finalTarget, areas: finalAreas, career: finalCareer, difficulty, mode };
            const quizData = await docenteService.generateQuiz(categoryOptions, user.id, limit, user.subscriptionTier, seenIds);
            const secureSession = secureQuizSessionsEnabled()
                ? await quizSessionService.createSession({ userId: user.id, domain: 'education', questions: quizData.questions })
                : null;

            if (shouldIncrementFreeSimulatorUsage) {
                await docenteService.incrementUserSimulatorUsage(user.id);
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
            return handleStartQuizError(res, error, 'Docente');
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
                domain: 'education',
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

            const result = await docenteService.submitQuizResult(userId, {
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
                    await docenteService.incrementUserSimulatorUsage(userId);
                    console.log(`📉 [Simulator Limit] +1 Simulator Usage (Culminación) para Premium: ${req.user.email}`);
                } catch (limitErr) {
                    console.error("⚠️ Error incrementando uso de simulador al culminar (Docente):", limitErr);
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
            console.error('Error en submitScore (Docente):', error);
            if (sendQuizSessionError(res, error)) return;
            res.status(500).json({ error: 'Error guardando el puntaje.' });
        }
    }

    async getStats(req, res) {
        try {
            const { context, target, limit, days, career, targetScale } = req.query;
            const scaleCutoff = mineduScoringService.getScaleCutoff(targetScale || 2);

            if (!req.user) {
                const exampleKpis = {
                    avg_score: "14.5",
                    accuracy: 72,
                    total_correct: 145,
                    total_incorrect: 55,
                    mastered_cards: 12,
                    strongest_topic: "N/A",
                    weakest_topic: "N/A",
                    radar_data: [],
                    system_deck_id: "example-deck",
                    isGuest: true,
                    minedu_avg_score_90: ((14.5 / 20) * 90).toFixed(1),
                    scaleEvaluation: mineduScoringService.evaluateScaleStatus((14.5 / 20) * 90, targetScale || 2),
                    targetScale: scaleCutoff.scale,
                    targetScaleName: scaleCutoff.name
                };
                return res.json({ success: true, kpis: exampleKpis });
            }

            const access = resolveUserPlanAccess(req.user);
            if (!access.isPremium) {
                const lockedKpis = buildLockedFreeStats({ isDocente: true, scaleCutoff });
                return res.json({
                    success: true,
                    historyLocked: true,
                    isPremium: false,
                    kpis: lockedKpis
                });
            }

            const kpis = await docenteService.getUserQuizStats(req.user.id, context || 'EDUCACION', target, limit, days, null, career);
            if (kpis && kpis.avg_score) {
                const numericAvg = parseFloat(kpis.avg_score) || 0;
                kpis.minedu_avg_score_90 = ((numericAvg / 20) * 90).toFixed(1);
                kpis.scaleEvaluation = mineduScoringService.evaluateScaleStatus((numericAvg / 20) * 90, targetScale || 2);
                kpis.targetScale = scaleCutoff.scale;
                kpis.targetScaleName = scaleCutoff.name;
            }
            res.json({ success: true, kpis });
        } catch (error) {
            console.error('Error en getStats (Docente):', error);
            res.status(500).json({ error: 'Error obteniendo estadísticas.' });
        }
    }

    async getEvolution(req, res) {
        try {
            const { target, limit, days, career, targetScale } = req.query;
            const scaleInfo = mineduScoringService.getScaleCutoff(targetScale || 2);

            if (!req.user) {
                const exampleChart = {
                    labels: ["Sesión 1", "Sesión 2", "Sesión 3"],
                    scores: ["14.0", "15.5", "16.0"],
                    scores10: ["14.0", "15.5", "16.0"],
                    scores20: [null, null, null],
                    scoresReal: [null, null, null],
                    scoresMinedu: ["63.0", "69.8", "72.0"],
                    approvalThreshold20: scaleInfo.vigesimalEquivalent,
                    approvalThreshold90: scaleInfo.minPoints,
                    targetScale: scaleInfo.scale,
                    targetScaleName: scaleInfo.name,
                    approvalLabel: `Aprobatorio ${scaleInfo.name} ≥ ${scaleInfo.vigesimalEquivalent.toFixed(1)} (${scaleInfo.minPoints} pts)`
                };
                return res.json({ success: true, chart: exampleChart });
            }

            const access = resolveUserPlanAccess(req.user);
            if (!access.isPremium) {
                const lockedChart = buildLockedFreeEvolution({ isDocente: true, scaleInfo });
                return res.json({
                    success: true,
                    historyLocked: true,
                    isPremium: false,
                    chart: lockedChart
                });
            }

            const userId = req.user.id;
            const docenteRepository = require('../../domain/repositories/docenteRepository');
            const timeFilter = buildSafeTimeFilter(days);

            const data = await docenteRepository.getQuizEvolution(userId, target, limit, timeFilter, null, career);
            const chartData = {
                ...buildQuizEvolutionChartData(data),
                scoresMinedu: data.map(d => {
                    const mineduVal = (d.score / (d.total_questions || 1)) * 90;
                    return parseFloat(mineduVal.toFixed(1));
                }),
                approvalThreshold20: scaleInfo.vigesimalEquivalent,
                approvalThreshold90: scaleInfo.minPoints,
                targetScale: scaleInfo.scale,
                targetScaleName: scaleInfo.name,
                approvalLabel: `Aprobatorio ${scaleInfo.name} ≥ ${scaleInfo.vigesimalEquivalent.toFixed(1)} (${scaleInfo.minPoints} pts)`
            };

            res.json({ success: true, chart: chartData });
        } catch (error) {
            console.error('Error fetching evolution (Docente):', error);
            res.status(500).json({ error: 'Error obteniendo evolución.' });
        }
    }

    async getNextBatch(req, res) {
        try {
            const accessCheck = validateNextBatchAccess(req.user);
            if (!accessCheck.allowed) {
                return res.status(accessCheck.status).json(accessCheck.payload);
            }

            const { quizSessionId, target, difficulty, career, seenIds, mode } = req.body;
            const userId = req.user.id;

            if (secureQuizSessionsEnabled() && !quizSessionId) {
                return res.status(400).json({ error: 'Identificador de sesión requerido.' });
            }

            const finalTarget = target || 'ASCENSO';
            const finalCareer = career || 'EBR - Primaria';
            const finalAreas = []; // Legacy thematic filters are intentionally ignored in education.


            const batchLimit = parseInt(req.body.limit, 10) || 10;
            const result = await docenteService.generateQuiz(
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
                    domain: 'education',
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
            console.error('❌ [Error] getNextBatch (Docente):', error);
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
            
            const target = req.query.target || 'ASCENSO';
            const career = req.query.career || null;
            const difficulty = req.query.difficulty || null;

            const docenteRepository = require('../../domain/repositories/docenteRepository');
            const questions = await docenteRepository.getRandomDemoQuestions(limit, excludeIds, target, career, difficulty);
            const secureSession = secureQuizSessionsEnabled()
                ? await quizSessionService.createSession({
                    userId: req.user?.id || null,
                    domain: 'education',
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
            console.error('Error fetching demo questions (Docente):', error);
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
                domain: 'education'
            });
            res.json({ success: true, answer });
        } catch (error) {
            console.error('Error registrando respuesta (Docente):', error);
            if (sendQuizSessionError(res, error)) return;
            res.status(500).json({ error: 'Error registrando la respuesta.' });
        }
    }
}

module.exports = new DocenteController();
