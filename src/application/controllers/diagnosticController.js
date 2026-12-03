const securityUtils = require('../../domain/utils/securityUtils');
const UsageService = require('../../domain/services/usageService');

class DiagnosticController {
    constructor(diagnosticService, userRepository = null, usageService = null) {
        this.diagnosticService = diagnosticService;
        this.userRepository = userRepository;
        this.usageService = usageService || (userRepository ? new UsageService(userRepository) : new UsageService());

        this.getAIDiagnostic = this.getAIDiagnostic.bind(this);
    }

    async getAIDiagnostic(req, res) {
        try {
            const userId = req.user.id;
            const tier = req.userTier || 'free';
            const { stats: rawStats, context: rawContext = 'MEDICINA' } = req.body || {};

            const context = typeof rawContext === 'string'
                ? (rawContext.toUpperCase().replace(/[^A-Z]/g, '').substring(0, 20) || 'MEDICINA')
                : 'MEDICINA';

            if (!rawStats || (context !== 'EDUCACION' && !rawStats.radar_data)) {
                return res.status(400).json({ error: 'Faltan datos estadísticos para analizar.' });
            }

            let stats;
            try {
                stats = securityUtils.validateDiagnosticStats(rawStats);
            } catch (err) {
                return res.status(400).json({ error: 'Datos estadísticos inválidos o corruptos.' });
            }

            const targetScale = req.body.targetScale || rawStats.targetScale || stats.targetScale || 2;
            stats.targetScale = targetScale;
            if (context === 'EDUCACION') stats.radar_data = [];
            if (req.body.target && !stats.target) stats.target = req.body.target;

            const diagnostic = await this.diagnosticService.generateDiagnosticInsight({
                user: req.user,
                userTier: tier,
                stats,
                context,
                targetScale,
                target: req.body.target,
                fallbackToStatic: Boolean(req.fallbackToStatic)
            });

            if (diagnostic && context === 'EDUCACION' && diagnostic.hasHistory === false) {
                return res.json({ success: true, ...diagnostic });
            }

            if (req.usageType && tier !== 'admin') {
                try {
                    if (securityUtils.isValidUsageColumn(req.usageType)) {
                        await this.usageService.incrementUsageColumn(userId, req.usageType);
                    }
                } catch (limitErr) {
                    console.error('⚠️ No se pudo actualizar el límite en base de datos. Continuando...', limitErr);
                }
            }

            return res.json({ success: true, ...diagnostic });
        } catch (error) {
            console.error('❌ Error en getAIDiagnostic:', error);
            try {
                const fallbackStats = {
                    ...(req.body?.stats || {}),
                    targetScale: req.body?.targetScale || req.body?.stats?.targetScale || 2
                };
                const fallback = this.diagnosticService.generateHeuristicDiagnostic(fallbackStats, req.body?.context || 'MEDICINA');
                return res.json({ success: true, ...fallback });
            } catch (fallbackErr) {
                return res.status(500).json({ error: 'Hubo un problema generando tu diagnóstico con IA.' });
            }
        }
    }
}

module.exports = DiagnosticController;
