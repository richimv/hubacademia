const DeckService = require('../../src/domain/services/deckService');
const trainingRepository = require('../../src/domain/repositories/flashcardRepository');
const db = require('../../src/infrastructure/database/db');
const fs = require('fs');
const path = require('path');

jest.mock('../../src/domain/repositories/flashcardRepository');
jest.mock('../../src/infrastructure/database/db');

describe('Deck Clone Reactive Sync & Code Health Auditing', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('Backend: DeckService.cloneDeck Clean Architecture', () => {
        it('clones deck cleanly delegating to flashcardRepository without direct db queries (Clean Code)', async () => {
            trainingRepository.runInTransaction.mockImplementation(async (work) => work(null));
            trainingRepository.lockUserForClone.mockResolvedValue({
                id: 'user-test-uuid',
                role: 'student',
                subscription_tier: 'advanced',
                subscription_status: 'active',
                usage_count: 0,
                max_free_limit: 10,
                daily_clone_usage: 0,
                last_usage_reset: new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Lima' })
            });
            trainingRepository.recordCloneQuotaUsage.mockResolvedValue({
                updated: true,
                row: { usage_count: 0, max_free_limit: 10, daily_clone_usage: 1 }
            });
            trainingRepository.getPublicDeckForClone.mockResolvedValue({
                id: 'public-deck-1',
                name: 'Neuroanatomía Clínica',
                icon: 'fas fa-brain',
                color: '#f472b6',
                category: 'Medicina'
            });
            trainingRepository.hasUserClonedDeck.mockResolvedValue(false);

            trainingRepository.createDeck.mockResolvedValue({
                id: 'cloned-deck-uuid',
                name: 'Neuroanatomía Clínica (Clon)',
                category: 'Medicina',
                is_public: false,
                cloned_from_id: 'public-deck-1'
            });
            trainingRepository.getDeckCards.mockResolvedValue([
                { front_content: '¿Función del cerebelo?', back_content: 'Coordinación motora', sort_order: 0 }
            ]);
            trainingRepository.createFlashcardsManualBatch.mockResolvedValue({ inserted: 1 });
            trainingRepository.incrementDeckSaves.mockResolvedValue();

            const result = await DeckService.cloneDeck('user-test-uuid', 'public-deck-1');

            expect(result.deck.id).toBe('cloned-deck-uuid');
            expect(result.deck.name).toBe('Neuroanatomía Clínica (Clon)');
            expect(result.deck.is_public).toBe(false);
            expect(result.deck.cloned_from_id).toBe('public-deck-1');
            expect(result.dailyClonesUsed).toBe(1);
            expect(result.dailyCloneLimit).toBe(5);
            expect(result.creditConsumed).toBe(false);
            expect(db.query).not.toHaveBeenCalled();
            expect(trainingRepository.getPublicDeckForClone).toHaveBeenCalledWith('public-deck-1', null);
            expect(trainingRepository.hasUserClonedDeck).toHaveBeenCalledWith('user-test-uuid', 'public-deck-1', 'Neuroanatomía Clínica (Clon)', null);

            // Verificación de Clean Code (@code-health-rules):
            // No debe llamarse a getDeckById con 'GUEST' (código muerto eliminado)
            expect(trainingRepository.getDeckById).not.toHaveBeenCalledWith('GUEST', 'public-deck-1');

            // Debe llamarse a createDeck con la categoría original, privado y con clonedFromId (sin guía/description)
            expect(trainingRepository.createDeck).toHaveBeenCalledWith(
                'user-test-uuid',
                'Neuroanatomía Clínica (Clon)',
                'USER',
                'MANUAL',
                'fas fa-brain',
                null,
                '#f472b6',
                'Medicina',
                { isPublic: false, clonedFromId: 'public-deck-1', client: null }
            );
        });
    });

    describe('Frontend: repaso.js Cache Invalidation & In-flight Cleanup', () => {
        const repasoJsPath = path.join(__dirname, '../../src/presentation/public/js/repaso.js');
        const code = fs.readFileSync(repasoJsPath, 'utf8');

        it('cloneDeck must immediately invoke invalidateCache to prevent stale lists', () => {
            const cloneDeckMatch = code.match(/async cloneDeck\([^\)]*\)\s*\{[\s\S]*?\n    \}/);
            expect(cloneDeckMatch).not.toBeNull();
            const cloneDeckBody = cloneDeckMatch[0];

            expect(cloneDeckBody).toContain('this.invalidateCache();');
            expect(cloneDeckBody).toContain('await this.explorer.loadTree();');
        });

        it('fetchDecksShared must not use an artificial 5000ms delay to retain stale promises', () => {
            const fetchSharedMatch = code.match(/async fetchDecksShared\([^\)]*\)\s*\{[\s\S]*?\n    \}/);
            expect(fetchSharedMatch).not.toBeNull();
            const fetchSharedBody = fetchSharedMatch[0];

            // Debe eliminar la promesa inmediatamente en finally
            expect(fetchSharedBody).toMatch(/finally\s*\{[\s\S]*?delete\s+this\._sharedRequests\.decks\[key\];/);
            // No debe tener setTimeout de 5000ms
            expect(fetchSharedBody).not.toMatch(/setTimeout\(\s*\(\)\s*=>\s*delete\s+this\._sharedRequests\.decks\[key\],\s*5000\)/);
        });

        it('handleCreateDeck must synchronize the sidebar tree with await loadTree', () => {
            const handleCreateMatch = code.match(/async handleCreateDeck\([^\)]*\)\s*\{[\s\S]*?\n    \}/);
            expect(handleCreateMatch).not.toBeNull();
            const handleCreateBody = handleCreateMatch[0];

            expect(handleCreateBody).toContain('await this.explorer.loadTree();');
        });
    });
});
