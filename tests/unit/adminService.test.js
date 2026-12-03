const adminService = require('../../src/domain/services/adminService');
const { normalizeResourceData } = require('../../src/domain/utils/resourcePolicy');

jest.mock('../../src/domain/repositories/adminRepository');
jest.mock('../../src/infrastructure/database/db');

describe('AdminService - Boletín IA CRUD & Policy Enforcement', () => {
    let mockBulletinRepo;

    beforeEach(() => {
        jest.clearAllMocks();
        mockBulletinRepo = {
            findAll: jest.fn(),
            findById: jest.fn(),
            create: jest.fn(),
            update: jest.fn(),
            delete: jest.fn()
        };
        adminService.repositories.bulletin = mockBulletinRepo;
    });

    it('delegates bulletin CRUD operations through adminService', async () => {
        mockBulletinRepo.findAll.mockResolvedValue([{ id: 1, title: 'Noticia IA', resource_type: 'noticia' }]);
        mockBulletinRepo.create.mockResolvedValue({ id: 2, title: 'Paper IA', resource_type: 'paper', publish_in_bulletin: true });

        const list = await adminService.getAll('bulletin', { includeHidden: true });
        expect(mockBulletinRepo.findAll).toHaveBeenCalledWith({ includeHidden: true });
        expect(list).toHaveLength(1);

        const created = await adminService.create('bulletin', {
            title: 'Paper IA',
            url: 'https://arxiv.org/abs/2601.00001',
            resource_type: 'paper'
        });
        expect(created.publish_in_bulletin).toBe(true);
    });

    it('rejects retired legacy entity types (course, career, topic, book) in _getRepository', () => {
        for (const retired of ['course', 'career', 'topic', 'book']) {
            expect(() => adminService._getRepository(retired)).toThrow(/desconocido/i);
        }
    });

    it('resourcePolicy restricts bulletin resources strictly to noticia and paper and forces public bulletin flags', () => {
        const paper = normalizeResourceData({
            title: 'Paper',
            url: 'https://arxiv.org/abs/2601.00002',
            resource_type: 'paper',
            publish_in_bulletin: false,
            is_premium: true
        });
        expect(paper.resource_type).toBe('paper');
        expect(paper.publish_in_bulletin).toBe(true);
        expect(paper.is_premium).toBe(false);
        expect(paper.open_directly).toBe(true);

        expect(() => normalizeResourceData({
            title: 'Libro',
            url: 'https://example.com/book.pdf',
            resource_type: 'book'
        })).toThrow(/noticia.*paper/i);
    });
});

describe('AdminService - update subscription consistency', () => {
    let mockUserRepo;

    beforeEach(() => {
        mockUserRepo = {
            findById: jest.fn(),
            update: jest.fn()
        };
        adminService.repositories.user = mockUserRepo;
    });

    it('should force free tier to pending status when active is requested', async () => {
        mockUserRepo.findById.mockResolvedValue({ id: 'u1', subscriptionTier: 'free', subscriptionStatus: 'inactive' });
        mockUserRepo.update.mockResolvedValue({ id: 'u1', subscriptionTier: 'free', subscriptionStatus: 'pending' });

        await adminService.update('student', 'u1', {
            subscriptionTier: 'free',
            subscriptionStatus: 'active'
        });

        expect(mockUserRepo.update).toHaveBeenCalledWith('u1', expect.objectContaining({
            subscriptionTier: 'free',
            subscriptionStatus: 'pending',
            subscriptionExpiresAt: null
        }));
    });

    it('should force basic tier to active and calculate 2 months expiration if not provided', async () => {
        mockUserRepo.findById.mockResolvedValue({ id: 'u1', subscriptionTier: 'free', subscriptionStatus: 'pending' });
        mockUserRepo.update.mockResolvedValue({ id: 'u1', subscriptionTier: 'basic', subscriptionStatus: 'active' });

        await adminService.update('student', 'u1', {
            subscriptionTier: 'basic'
        });

        expect(mockUserRepo.update).toHaveBeenCalledWith('u1', expect.objectContaining({
            subscriptionTier: 'basic',
            subscriptionStatus: 'active'
        }));

        const updateArg = mockUserRepo.update.mock.calls[0][1];
        expect(updateArg.subscriptionExpiresAt).toBeInstanceOf(Date);
        const diffMonths = (updateArg.subscriptionExpiresAt - new Date()) / (1000 * 60 * 60 * 24 * 30);
        expect(diffMonths).toBeCloseTo(2, 0);
    });

    it('should force advanced tier to active and calculate 4 months expiration if not provided', async () => {
        mockUserRepo.findById.mockResolvedValue({ id: 'u1', subscriptionTier: 'free', subscriptionStatus: 'pending' });
        mockUserRepo.update.mockResolvedValue({ id: 'u1', subscriptionTier: 'advanced', subscriptionStatus: 'active' });

        await adminService.update('student', 'u1', {
            subscriptionTier: 'advanced'
        });

        expect(mockUserRepo.update).toHaveBeenCalledWith('u1', expect.objectContaining({
            subscriptionTier: 'advanced',
            subscriptionStatus: 'active'
        }));

        const updateArg = mockUserRepo.update.mock.calls[0][1];
        expect(updateArg.subscriptionExpiresAt).toBeInstanceOf(Date);
        const diffMonths = (updateArg.subscriptionExpiresAt - new Date()) / (1000 * 60 * 60 * 24 * 30);
        expect(diffMonths).toBeCloseTo(4, 0);
    });

    it('should force tier to free and expires_at to null when expired status is set', async () => {
        mockUserRepo.findById.mockResolvedValue({ id: 'u1', subscriptionTier: 'basic', subscriptionStatus: 'active', subscriptionExpiresAt: new Date() });
        mockUserRepo.update.mockResolvedValue({ id: 'u1', subscriptionTier: 'free', subscriptionStatus: 'expired' });

        await adminService.update('student', 'u1', {
            subscriptionStatus: 'expired'
        });

        expect(mockUserRepo.update).toHaveBeenCalledWith('u1', expect.objectContaining({
            subscriptionTier: 'free',
            subscriptionStatus: 'expired',
            subscriptionExpiresAt: null
        }));
    });
});
