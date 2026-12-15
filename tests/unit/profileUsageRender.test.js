/**
 * @file profileUsageRender.test.js
 * Pruebas unitarias para el renderizado de cuotas de uso en el perfil (Basic, Advanced, Free, Admin).
 */

describe('Profile Usage Rendering', () => {
    let mockContainer;
    let mockCard;
    let mockPlanTag;
    let mockTitle;
    let mockSubtitle;
    let profileModule;

    beforeEach(() => {
        mockContainer = { innerHTML: '' };
        mockCard = { style: {} };
        mockPlanTag = { textContent: '' };
        mockTitle = { textContent: '' };
        mockSubtitle = { textContent: '' };

        global.document = {
            getElementById: jest.fn((id) => {
                switch (id) {
                    case 'premium-usage-container':
                        return mockContainer;
                    case 'premium-usage-card':
                        return mockCard;
                    case 'usage-plan-tag':
                        return mockPlanTag;
                    case 'usage-section-title':
                        return mockTitle;
                    case 'usage-section-subtitle':
                        return mockSubtitle;
                    default:
                        return { addEventListener: jest.fn(), style: {}, replaceChildren: jest.fn() };
                }
            }),
            addEventListener: jest.fn(),
            createElement: jest.fn(() => ({
                setAttribute: jest.fn(),
                addEventListener: jest.fn(),
                style: {}
            }))
        };

        global.window = {
            // Browser dependency supplied by config.js.
            escapeHtml: jest.fn(value => String(value ?? '')),
            sessionManager: {
                initialize: jest.fn(),
                getUser: jest.fn()
            },
            location: { href: '' }
        };

        jest.isolateModules(() => {
            profileModule = require('../../src/presentation/public/js/profile');
        });
    });

    test('createUsageCardHTML debe retornar un string HTML valido con titulo, valores y porcentaje', () => {
        const html = profileModule.createUsageCardHTML({
            title: 'Tutor de IA Est\u00e1ndar',
            colorHex: '#3b82f6',
            badge: 'Diario',
            countVal: '15 / 50',
            percentage: 30,
            labelLeft: 'Interacciones con Tutor IA',
            labelRight: 'Disponibles: 35'
        });

        expect(typeof html).toBe('string');
        expect(html).toContain('Tutor de IA');
        expect(html).toContain('15 / 50');
        expect(html).toContain('--usage-progress:30%');
        expect(html).toContain('Disponibles: 35');
    });

    test('renderUsageDetails debe renderizar metricas para usuario con Plan Basic sin lanzar ReferenceError', () => {
        const userBasic = {
            subscriptionTier: 'basic',
            subscriptionStatus: 'active',
            dailyAiUsage: 12,
            dailySimulatorUsage: 3,
            limits: {
                chat_standard: 50,
                simulator: 15
            }
        };

        expect(() => profileModule.renderUsageDetails(userBasic)).not.toThrow();
        expect(mockTitle.textContent).toBe('Consumo de Servicios IA');
        expect(mockPlanTag.textContent).toBe('PLAN BASIC');
        expect(mockContainer.innerHTML).toContain('Tutor de IA');
        expect(mockContainer.innerHTML).toContain('Simulacros');
        expect(mockContainer.innerHTML).not.toContain('Consultas RAG Especializadas');
        expect(mockContainer.innerHTML).not.toContain('Generador de Flashcards');
    });

    test('renderUsageDetails debe renderizar metricas completas para usuario con Plan Advanced', () => {
        const userAdvanced = {
            subscriptionTier: 'advanced',
            subscriptionStatus: 'active',
            dailyAiUsage: 25,
            dailyRagUsage: 5,
            dailySimulatorUsage: 10,
            monthlyFlashcardsUsage: 8,
            limits: {
                chat_standard: 100,
                daily_rag_limit: 25,
                simulator: 50,
                monthly_flashcards: 30
            }
        };

        expect(() => profileModule.renderUsageDetails(userAdvanced)).not.toThrow();
        expect(mockTitle.textContent).toBe('Consumo de Servicios IA');
        expect(mockPlanTag.textContent).toBe('PLAN ADVANCED');
        expect(mockContainer.innerHTML).toContain('Tutor de IA');
        expect(mockContainer.innerHTML).toContain('Consultas RAG Especializadas');
        expect(mockContainer.innerHTML).toContain('Simulacros');
        expect(mockContainer.innerHTML).toContain('Generador de Flashcards');
        expect(mockContainer.innerHTML).toContain('5 / 25');
    });

    test('renderUsageDetails debe renderizar acceso ilimitado para Administrador', () => {
        const userAdmin = {
            role: 'admin',
            subscriptionTier: 'free',
            subscriptionStatus: 'pending'
        };

        profileModule.renderUsageDetails(userAdmin);
        expect(mockTitle.textContent).toBe('Acceso de Administrador');
        expect(mockContainer.innerHTML).toContain('Acceso Ilimitado de Administrador');
    });

    test('renderUsageDetails debe renderizar simulacros diarios (X/5) y creditos IA y Flashcards (X/10) para Plan Gratuito', () => {
        const userFree = {
            subscriptionTier: 'free',
            subscriptionStatus: 'pending',
            dailySimulatorUsage: 2,
            usageCount: 4,
            maxFreeLimit: 10
        };

        profileModule.renderUsageDetails(userFree);
        expect(mockTitle.textContent).toBe('Cuotas del Plan Gratuito');
        expect(mockPlanTag.textContent).toBe('PLAN GRATUITO');
        expect(mockContainer.innerHTML).toContain('Simulacros rápidos hoy');
        expect(mockContainer.innerHTML).toContain('2 / 5');
        expect(mockContainer.innerHTML).toContain('Disponibles: 3');
        expect(mockContainer.innerHTML).toContain('Créditos IA y Flashcards');
        expect(mockContainer.innerHTML).toContain('6 / 10');
        expect(mockContainer.innerHTML).toContain('Mensual (30 días)');
        expect(mockContainer.innerHTML).toContain('Consumidos: 4');
        expect(mockContainer.innerHTML).toContain('Disponibles: 6');
    });

    test('renderSubscriptionDetails muestra resumen conciso del nuevo modelo para Plan Gratuito', () => {
        const subContainer = { innerHTML: '' };
        global.document.getElementById.mockImplementation((id) => (
            id === 'subscription-status-container' ? subContainer : null
        ));

        profileModule.renderSubscriptionDetails({
            subscriptionTier: 'free',
            subscriptionStatus: 'pending'
        });

        expect(subContainer.innerHTML).toContain('Hasta 5 simulacros rápidos (10 preg.) al día sin historial');
        expect(subContainer.innerHTML).toContain('10 créditos/mes para Tutor IA y Flashcards');
        expect(subContainer.innerHTML).toContain('/pricing');
    });

    test('getNextFreeRenewalInfo debe calcular fecha de renovacion cada 30 dias', () => {
        const fakeDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
        const userWithRenewal = {
            lastFreeRenewal: fakeDate.toISOString()
        };

        const info = profileModule.getNextFreeRenewalInfo(userWithRenewal);
        expect(info).toBeDefined();
        expect(typeof info.formattedDate).toBe('string');
        expect(info.daysLeft).toBeGreaterThan(0);
        expect(info.daysLeft).toBeLessThanOrEqual(30);

        const defaultInfo = profileModule.getNextFreeRenewalInfo({});
        expect(defaultInfo.formattedDate).toBe('Cada 30 días');
        expect(defaultInfo.daysLeft).toBe(30);
    });

    test('renderUsageDetails debe reflejar cuotas bloqueadas (0 / 5 y 0 / 10) si la cuenta no esta verificada', () => {
        const userUnverified = {
            subscriptionTier: 'free',
            subscriptionStatus: 'pending',
            dailySimulatorUsage: 0,
            usageCount: 0,
            maxFreeLimit: 10,
            emailVerified: false
        };

        profileModule.renderUsageDetails(userUnverified);
        expect(mockContainer.innerHTML).toContain('0 / 5');
        expect(mockContainer.innerHTML).toContain('0 / 10');
        expect(mockContainer.innerHTML).toContain('Confirma tu correo');
        expect(mockContainer.innerHTML).toContain('data-tone="warning"');
        expect(mockContainer.innerHTML).toContain('Bloqueados: Confirma tu correo');
    });

    test('maskEmailForDisplay debe enmascarar correos manteniendo privacidad', () => {
        expect(profileModule.maskEmailForDisplay('carlos@gmail.com')).toBe('ca***@gmail.com');
        expect(profileModule.maskEmailForDisplay('al@hotmail.com')).toBe('al***@hotmail.com');
        expect(profileModule.maskEmailForDisplay('x@test.com')).toBe('x***@test.com');
        expect(profileModule.maskEmailForDisplay('')).toBe('');
    });

    test('updateEmailVerificationUI debe conmutar banner y badges segun isVerified', () => {
        const mockBanner = { style: {} };
        const mockBadgeContainer = { innerHTML: '' };
        const mockIdentity = { className: '', style: {}, innerHTML: '' };

        global.document.getElementById = jest.fn((id) => {
            if (id === 'unverified-email-banner') return mockBanner;
            if (id === 'email-verification-badge-container') return mockBadgeContainer;
            if (id === 'user-identity-status-val') return mockIdentity;
            return null;
        });

        // Caso 1: Correo No Verificado
        profileModule.updateEmailVerificationUI(false, 'test@ejemplo.com');
        expect(mockBanner.style.display).toBe('flex');
        expect(mockBadgeContainer.innerHTML).toContain('badge-status-unverified');
        expect(mockBadgeContainer.innerHTML).toContain('Correo No Verificado');
        expect(mockIdentity.className).toContain('text-warning');
        expect(mockIdentity.innerHTML).toContain('Pendiente de Verificación');

        // Caso 2: Correo Verificado
        profileModule.updateEmailVerificationUI(true, 'test@ejemplo.com');
        expect(mockBanner.style.display).toBe('none');
        expect(mockBadgeContainer.innerHTML).toContain('badge-status-active');
        expect(mockBadgeContainer.innerHTML).toContain('Cuenta Verificada');
        expect(mockIdentity.className).toContain('text-success');
        expect(mockIdentity.innerHTML).toContain('Activa y Verificada');
    });
});

