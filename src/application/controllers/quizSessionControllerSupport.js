const { LIMITS, FREE_PLAN_CONFIG } = require('../../infrastructure/config/limits');

const ERROR_RESPONSES = {
    INVALID_QUIZ_SESSION_ID: [400, 'Identificador de sesión inválido.'],
    INVALID_OPTION_INDEX: [400, 'La opción seleccionada no es válida.'],
    QUIZ_QUESTIONS_REQUIRED: [422, 'No hay preguntas válidas para iniciar la sesión.'],
    INVALID_QUIZ_QUESTION: [422, 'El banco devolvió una pregunta inválida.'],
    QUIZ_SESSION_FORBIDDEN: [403, 'La sesión no pertenece al usuario actual.'],
    QUIZ_SESSION_NOT_FOUND: [404, 'La sesión del simulador no existe.'],
    QUIZ_QUESTION_NOT_FOUND: [404, 'La pregunta no pertenece a esta sesión.'],
    QUIZ_SESSION_EXPIRED: [410, 'La sesión del simulador expiró. Inicia un nuevo intento.'],
    QUIZ_SESSION_CLOSED: [409, 'La sesión del simulador ya fue cerrada.']
};

function secureQuizSessionsEnabled() {
    return String(process.env.SECURE_QUIZ_SESSIONS_ENABLED || '').toLowerCase() === 'true';
}

function sendQuizSessionError(res, error) {
    const mapped = ERROR_RESPONSES[error?.code || error?.message];
    if (!mapped) return false;
    res.status(mapped[0]).json({ success: false, error: mapped[1], code: error.code || error.message });
    return true;
}

/**
 * Resuelve el nivel de acceso del usuario (Free, Basic/Advanced activo o Admin)
 * y su consumo diario de simulacros de forma homogénea para todos los controladores.
 */
function resolveUserPlanAccess(user = {}) {
    const role = String(user?.role || 'student').toLowerCase();
    const rawTier = String(user?.subscriptionTier || user?.subscription_tier || 'free').toLowerCase();
    const status = String(user?.subscriptionStatus || user?.subscription_status || 'pending').toLowerCase();
    const isAdmin = role === 'admin' || rawTier === 'admin';
    const isActivePaid = ['basic', 'advanced'].includes(rawTier) && status === 'active';
    const isPremium = isActivePaid || isAdmin;
    const dailySimulatorUsage = Number(
        user?.dailySimulatorUsage !== undefined
            ? user.dailySimulatorUsage
            : (user?.daily_simulator_usage || 0)
    );

    return {
        role,
        tier: isAdmin ? 'admin' : rawTier,
        status,
        isAdmin,
        isActivePaid,
        isPremium,
        dailySimulatorUsage: Number.isFinite(dailySimulatorUsage) ? dailySimulatorUsage : 0
    };
}

const PREMIUM_ONLY_MODE_PAYLOAD = Object.freeze({
    error: 'Modo Estudio (20 preguntas) y Simulacro Real están disponibles con un pase activo.',
    reason: 'PREMIUM_ONLY_MODE',
    code: 'PREMIUM_ONLY_MODE',
    premiumLock: true,
    paywall: true
});

function buildPremiumOnlyModePayload() {
    return { ...PREMIUM_ONLY_MODE_PAYLOAD };
}

function validateNextBatchAccess(user) {
    const access = resolveUserPlanAccess(user);
    if (!access.isPremium) {
        return {
            allowed: false,
            status: 403,
            payload: buildPremiumOnlyModePayload(),
            access
        };
    }
    return { allowed: true, access };
}

/**
 * Valida las reglas de acceso al iniciar un simulador (modos, límite de preguntas y tope diario).
 */
function validateSimulatorStartAccess({ user, limit = 5, mode = '', round = 1 }) {
    const access = resolveUserPlanAccess(user);
    const normalizedMode = String(mode || '').trim().toLowerCase();
    const numericLimit = Number(limit);
    const numericRound = Number(round || 1);
    const maxQuickQuestions = Number(FREE_PLAN_CONFIG.MAX_QUICK_QUESTIONS) || 10;
    const freeSimulatorLimit = Number(LIMITS.free.simulator) || Number(FREE_PLAN_CONFIG.DAILY_QUICK_SIMULATORS) || 5;

    if (!access.isPremium) {
        const isLockedMode = normalizedMode === 'study'
            || normalizedMode === 'real'
            || (Number.isFinite(numericLimit) && numericLimit > maxQuickQuestions)
            || numericRound > 2;

        if (isLockedMode) {
            return {
                allowed: false,
                status: 403,
                payload: buildPremiumOnlyModePayload(),
                access
            };
        }

        if (numericRound === 1 && access.dailySimulatorUsage >= freeSimulatorLimit) {
            return {
                allowed: false,
                status: 403,
                payload: {
                    error: 'Has alcanzado el límite de 5 simulacros rápidos por hoy. Vuelve mañana o activa un pase para practicar más y guardar tu historial.',
                    reason: 'DAILY_SIMULATOR_LIMIT_REACHED',
                    code: 'DAILY_SIMULATOR_LIMIT_REACHED',
                    limit: freeSimulatorLimit,
                    limitReached: true,
                    paywall: true
                },
                access
            };
        }

        return {
            allowed: true,
            access,
            shouldIncrementFreeSimulatorUsage: numericRound === 1,
            dailySimulatorLimit: freeSimulatorLimit
        };
    }

    if (!access.isAdmin && numericRound === 1) {
        const userLimits = LIMITS[access.tier] || LIMITS.basic;
        const simCap = Number(userLimits.simulator) || 15;
        if (access.dailySimulatorUsage >= simCap) {
            return {
                allowed: false,
                status: 403,
                payload: {
                    error: `Has alcanzado tu límite diario de simulacros (${simCap}/día). Vuelve mañana o mejora tu plan para continuar practicando.`,
                    limitReached: true,
                    paywall: access.tier === 'basic'
                },
                access
            };
        }
    }

    return {
        allowed: true,
        access,
        shouldIncrementFreeSimulatorUsage: false,
        dailySimulatorLimit: access.isAdmin ? null : Number((LIMITS[access.tier] || LIMITS.basic).simulator)
    };
}

/**
 * Califica el lote enviado por el cliente (usando sesión segura si existe o el payload cliente).
 */
async function resolveSubmissionGrade({
    quizSessionService,
    quizSessionId,
    userId,
    domain,
    score,
    totalQuestions,
    questions
}) {
    const grading = quizSessionId
        ? await quizSessionService.gradeForSubmission({
            sessionId: quizSessionId,
            userId,
            domain,
            clientAnswers: questions
        })
        : null;

    const finalQuestions = (grading && Array.isArray(grading.questions) && grading.questions.length > 0)
        ? grading.questions
        : (Array.isArray(questions) ? questions : []);

    const computedScore = finalQuestions.filter(
        q => q.isCorrect === true
            || (q.userAnswer !== undefined && q.userAnswer !== null && q.correct_option_index !== undefined && Number(q.userAnswer) === Number(q.correct_option_index))
    ).length;

    const finalScore = grading?.score !== undefined
        ? grading.score
        : (score !== undefined ? Number(score) : computedScore);

    const finalTotal = grading?.totalQuestions || totalQuestions || finalQuestions.length || 10;

    return {
        grading,
        finalQuestions,
        finalScore,
        finalTotal
    };
}

/**
 * Construye respuesta vacía segura para cuentas Free con historial bloqueado (0 consultas a quiz_history).
 */
function buildLockedFreeStats({ isDocente = false, scaleCutoff = null } = {}) {
    const baseStats = {
        historyLocked: true,
        isPremium: false,
        avg_score: '0.0',
        accuracy: 0,
        total_correct: 0,
        total_incorrect: 0,
        total_questions: 0,
        mastered_cards: 0,
        strongest_topic: 'N/A',
        weakest_topic: 'N/A',
        radar_data: [],
        system_deck_id: null
    };

    if (isDocente) {
        return {
            ...baseStats,
            minedu_avg_score_90: '0.0',
            mineduEvaluation: null,
            scaleEvaluation: null,
            targetScale: scaleCutoff?.scale ?? 2,
            targetScaleName: scaleCutoff?.name ?? '2.ª Escala'
        };
    }

    return baseStats;
}

/**
 * Construye respuesta vacía de evolución para cuentas Free con historial bloqueado (0 consultas a quiz_history).
 */
function buildLockedFreeEvolution({ isDocente = false, scaleInfo = null } = {}) {
    const baseChart = {
        historyLocked: true,
        isPremium: false,
        labels: [],
        scores: [],
        scores10: [],
        scores20: [],
        scoresReal: []
    };

    if (isDocente && scaleInfo) {
        return {
            ...baseChart,
            scoresMinedu: [],
            mineduEvaluation: null,
            approvalThreshold20: scaleInfo.vigesimalEquivalent,
            approvalThreshold90: scaleInfo.minPoints,
            targetScale: scaleInfo.scale,
            targetScaleName: scaleInfo.name,
            approvalLabel: `Aprobatorio ${scaleInfo.name} ≥ ${scaleInfo.vigesimalEquivalent.toFixed(1)} (${scaleInfo.minPoints} pts)`
        };
    }

    return baseChart;
}

/**
 * Construye series clasificadas por modalidad (rápido, estudio, simulacro real) para evolución de puntajes.
 */
function buildQuizEvolutionChartData(data = []) {
    const safeData = Array.isArray(data) ? data : [];
    return {
        labels: safeData.map(d => d.date_label),
        scores10: safeData.map(d => (d.total_questions <= 15) ? parseFloat(d.score_20).toFixed(1) : null),
        scores20: safeData.map(d => (d.total_questions > 15 && d.total_questions < 50) ? parseFloat(d.score_20).toFixed(1) : null),
        scoresReal: safeData.map(d => (d.total_questions >= 50) ? parseFloat(d.score_20).toFixed(1) : null),
        scores: safeData.map(d => parseFloat(d.score_20).toFixed(1))
    };
}

/**
 * Construye un filtro temporal SQL seguro y acotado a enteros positivos [1..3650].
 */
function buildSafeTimeFilter(days) {
    if (days === undefined || days === null || days === '') return '';
    const parsed = Number.parseInt(days, 10);
    if (!Number.isFinite(parsed) || parsed < 1) return '';
    const safeDays = Math.min(parsed, 3650);
    return ` AND created_at >= NOW() - INTERVAL '${safeDays} days'`;
}

function extractSeenIds(body = {}) {
    if (Array.isArray(body?.seenIds)) return body.seenIds;
    if (Array.isArray(body?.excludeIds)) return body.excludeIds;
    return [];
}

function parseDemoExcludeIds(rawExcludeIds) {
    if (typeof rawExcludeIds !== 'string' || !rawExcludeIds.trim()) return [];
    return rawExcludeIds.split(',').filter(id => id && id.length > 30);
}

function handleStartQuizError(res, error, domainLabel = 'Simulador') {
    console.error(`❌ [Error] startQuiz (${domainLabel}):`, error);
    if (sendQuizSessionError(res, error)) return;
    if (error?.cause) {
        console.error('🔍 [Causa Original]:', error.cause);
    }

    return res.status(500).json({ success: false, error: 'Error interno al iniciar el simulador.' });
}

module.exports = {
    secureQuizSessionsEnabled,
    sendQuizSessionError,
    resolveUserPlanAccess,
    buildPremiumOnlyModePayload,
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
};
