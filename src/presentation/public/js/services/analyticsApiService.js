(() => {
    const API_URL = window.AppConfig.API_URL;

    class AnalyticsApiService {
        /**
         * Solicita el diagnóstico inteligente con IA (patrones de error y recomendaciones).
         * @param {object} stats - Estadísticas de rendimiento (radar_data, avg_score, accuracy, etc.)
         * @param {string} context - 'MEDICINA' o 'EDUCACION'
         * @returns {Promise<object>}
         */
        static async getAIDiagnostic(stats, context = 'MEDICINA') {
            const response = await window.NetworkService.fetch(`${API_URL}/api/analytics/diagnostic`, {
                method: 'POST',
                body: JSON.stringify({ stats, context })
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                const err = new Error(errorData.error || 'Error al procesar el diagnóstico con IA');
                err.status = response.status;
                err.paywall = Boolean(errorData.paywall || response.status === 403);
                err.reason = errorData.reason;
                throw err;
            }
            return response.json();
        }
    }

    window.AnalyticsApiService = AnalyticsApiService;
})();
