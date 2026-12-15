const fs = require('fs');
const path = require('path');
const vm = require('vm');

jest.mock('../../src/infrastructure/database/db', () => ({
    query: jest.fn()
}));

jest.mock('../../src/domain/repositories/libraryRepository', () => {
    const updateNote = jest.fn();
    const deleteNote = jest.fn();
    return jest.fn().mockImplementation(() => ({
        updateNote,
        deleteNote
    }));
});

jest.mock('../../src/application/controllers/mediaController', () => ({
    uploadFile: jest.fn(),
    deleteFile: jest.fn()
}));

jest.mock('../../src/domain/services/docenteService', () => ({
    generateQuiz: jest.fn(),
    incrementUserSimulatorUsage: jest.fn()
}));
jest.mock('../../src/domain/services/medicoService', () => ({
    generateQuiz: jest.fn(),
    incrementUserSimulatorUsage: jest.fn()
}));
jest.mock('../../src/domain/services/quizSessionService', () => ({
    createSession: jest.fn(),
    submitAnswer: jest.fn()
}));
jest.mock('../../src/domain/services/usageService', () => {
    const checkAndIncrementUsage = jest.fn();
    return jest.fn().mockImplementation(() => ({
        checkAndIncrementUsage
    }));
});

const libraryController = require('../../src/application/controllers/libraryController');
const adminController = require('../../src/application/controllers/adminController');
const BulletinController = require('../../src/application/controllers/bulletinController');
const docenteController = require('../../src/application/controllers/docenteController');
const medicoController = require('../../src/application/controllers/medicoController');
const docenteService = require('../../src/domain/services/docenteService');
const medicoService = require('../../src/domain/services/medicoService');

function createMockRes() {
    const res = {
        statusCode: 200,
        body: null,
        headers: {},
        status: jest.fn(code => {
            res.statusCode = code;
            return res;
        }),
        json: jest.fn(payload => {
            res.body = payload;
            return res;
        }),
        send: jest.fn(payload => {
            res.body = payload;
            return res;
        }),
        set: jest.fn((key, val) => {
            res.headers[key] = val;
            return res;
        })
    };
    return res;
}

describe('Security Hardening & Cleanup Verification', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('Controller Strict Integer ID Validation & Generic 500 Responses', () => {
        it('rejects non-positive integer note IDs with 400 in libraryController and removes legacy library methods', async () => {
            expect(libraryController.toggleItem).toBeUndefined();
            expect(libraryController.getMyLibrary).toBeUndefined();
            expect(libraryController.checkStatus).toBeUndefined();

            for (const badId of ['abc', '0', '-3', '12abc']) {
                const resUpdate = createMockRes();
                await libraryController.updateNote(
                    { user: { id: 'user-1' }, params: { id: badId }, body: { title: 't' } },
                    resUpdate
                );
                expect(resUpdate.statusCode).toBe(400);

                const resDelete = createMockRes();
                await libraryController.deleteNote(
                    { user: { id: 'user-1' }, params: { id: badId } },
                    resDelete
                );
                expect(resDelete.statusCode).toBe(400);
            }
        });

        it('sanitizes days in buildSafeTimeFilter to prevent SQL interval NaN errors', () => {
            const { buildSafeTimeFilter } = require('../../src/application/controllers/quizSessionControllerSupport');
            expect(buildSafeTimeFilter('')).toBe('');
            expect(buildSafeTimeFilter('abc')).toBe('');
            expect(buildSafeTimeFilter('-5')).toBe('');
            expect(buildSafeTimeFilter(0)).toBe('');
            expect(buildSafeTimeFilter('30')).toBe(" AND created_at >= NOW() - INTERVAL '30 days'");
            expect(buildSafeTimeFilter(99999)).toBe(" AND created_at >= NOW() - INTERVAL '3650 days'");
        });

        it('rejects invalid numeric bulletin IDs with 400 and rejects legacy bulkDelete entity types in adminController', async () => {
            for (const method of ['getBulletinItemById', 'updateBulletinItem', 'deleteBulletinItem']) {
                const res = createMockRes();
                await adminController[method]({ params: { id: 'not-an-id' }, body: {} }, res);
                expect(res.statusCode).toBe(400);
            }

            for (const legacyType of ['course', 'career', 'topic', 'book']) {
                const resBulk = createMockRes();
                await adminController.bulkDelete({ body: { type: legacyType, ids: [1] } }, resBulk);
                expect(resBulk.statusCode).toBe(400);
            }
        });

        it('BulletinController hides raw DB errors and always ignores includeHidden query params', async () => {
            const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
            try {
                const mockRepo = {
                    findBulletin: jest.fn().mockRejectedValueOnce(new Error('postgres://secret-internal-host'))
                };
                const controller = new BulletinController(mockRepo);
                const res500 = createMockRes();
                await controller.getFeed({ query: { type: 'noticia', includeHidden: 'true' } }, res500);

                expect(mockRepo.findBulletin).toHaveBeenCalledWith({ type: 'noticia', query: '' });
                expect(res500.statusCode).toBe(500);
                expect(res500.body.error).not.toContain('secret-internal-host');
            } finally {
                consoleSpy.mockRestore();
            }
        });

        it('does not leak raw error.message in docenteController and medicoController startQuiz 500 fallback', async () => {
            const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
            try {
                docenteService.generateQuiz.mockRejectedValueOnce(new Error('SECRET_INTERNAL_STACK_TRACE'));
                medicoService.generateQuiz.mockRejectedValueOnce(new Error('SECRET_INTERNAL_STACK_TRACE'));

                const req = {
                    user: { id: 'user-1', role: 'student', subscriptionTier: 'free', dailySimulatorUsage: 0 },
                    body: { target: 'SERUMS', areas: ['Salud Pública'], round: 1, limit: 10 }
                };

                const resDoc = createMockRes();
                await docenteController.startQuiz(req, resDoc);
                expect(resDoc.statusCode).toBe(500);
                expect(resDoc.body.error).toBe('Error interno al iniciar el simulador.');

                const resMed = createMockRes();
                await medicoController.startQuiz(req, resMed);
                expect(resMed.statusCode).toBe(500);
                expect(resMed.body.error).toBe('Error interno al iniciar el simulador.');
            } finally {
                consoleSpy.mockRestore();
            }
        });
    });

    describe('Frontend Config XSS Escaping & Image Fallback Safety', () => {
        it('escapes HTML payloads safely and avoids obsolete fallback .webp paths in config.js', () => {
            const configCode = fs.readFileSync(
                path.join(__dirname, '../../src/presentation/public/js/config.js'),
                'utf8'
            );
            const sandboxConsole = {
                log: jest.fn(),
                info: jest.fn(),
                debug: jest.fn(),
                warn: jest.fn(),
                error: jest.fn()
            };
            const configSandbox = {
                console: sandboxConsole,
                URL,
                location: { origin: 'https://hubacademia.com', hostname: 'hubacademia.com' }
            };
            configSandbox.window = configSandbox;
            vm.runInNewContext(configCode, configSandbox);

            expect(configSandbox.getDefaultResourceImage('paper')).toBe('');
            expect(configSandbox.resolveImageUrl('', 'paper')).toBe('');
            expect(configSandbox.escapeHtml('<img src=x onerror=alert(1)>')).toBe('&lt;img src=x onerror=alert(1)&gt;');
            expect(configSandbox.escapeHtml('<script>alert(2)</script>')).not.toContain('<script>');
        });
    });
});
