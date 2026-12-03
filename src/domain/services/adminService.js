const adminRepository = require('../repositories/adminRepository');
const crypto = require('crypto');

const BookRepository = require('../repositories/bookRepository');
const UserRepository = require('../repositories/userRepository');

function resolveSubscriptionConsistency(tier, status, expiresAt) {
    let finalTier = tier;
    let finalStatus = status;
    let finalExpiresAt = expiresAt;

    if (finalStatus === 'pending' || finalStatus === 'expired') {
        finalTier = 'free';
        finalExpiresAt = null;
    } else if (finalTier === 'free') {
        if (finalStatus === 'active') {
            finalStatus = 'pending';
        }
        finalExpiresAt = null;
    } else if (finalTier === 'basic' || finalTier === 'advanced') {
        finalStatus = 'active';
        if (!finalExpiresAt) {
            const d = new Date();
            const months = finalTier === 'basic' ? 2 : 4;
            d.setMonth(d.getMonth() + months);
            finalExpiresAt = d;
        }
    }

    return {
        subscriptionTier: finalTier,
        subscriptionStatus: finalStatus,
        subscriptionExpiresAt: finalExpiresAt
    };
}

class AdminService {
    constructor() {
        this.repositories = {
            bulletin: new BookRepository(),
            user: new UserRepository()
        };
    }

    _getRepository(entityType) {
        if (['student', 'admin'].includes(entityType)) {
            return this.repositories.user;
        }
        const repo = this.repositories[entityType];
        if (!repo) {
            throw new Error(`Tipo de entidad desconocido: ${entityType}`);
        }
        return repo;
    }

    async getAll(entityType, options = {}) {
        if (['student', 'admin'].includes(entityType)) {
            return this.repositories.user.findByRole(entityType);
        }
        const repo = this._getRepository(entityType);
        return repo.findAll(options);
    }

    async getById(entityType, id) {
        if (['student', 'admin'].includes(entityType)) {
            return this.repositories.user.findById(id);
        }
        const repo = this._getRepository(entityType);
        return repo.findById(id);
    }

    async create(entityType, newData) {
        if (['student', 'admin'].includes(entityType)) {
            const { name, email, subscriptionTier, subscriptionStatus, subscriptionExpiresAt } = newData;

            let newUser = await this.repositories.user.create({
                id: null,
                email: email.toLowerCase(),
                name,
                role: entityType
            });

            if (newUser && newUser.id && (subscriptionTier || subscriptionStatus || subscriptionExpiresAt)) {
                newUser = await this.update(entityType, newUser.id, {
                    name,
                    email,
                    subscriptionTier,
                    subscriptionStatus,
                    subscriptionExpiresAt
                });
            }

            return newUser;
        }
        const repo = this._getRepository(entityType);
        return repo.create(newData);
    }

    async update(entityType, id, updatedData) {
        if (['student', 'admin'].includes(entityType)) {
            const { name, email, subscriptionTier, subscriptionStatus, subscriptionExpiresAt } = updatedData;

            const updatePayload = {
                name,
                email,
                role: entityType
            };

            let tier = subscriptionTier;
            let status = subscriptionStatus;
            let expiresAt = subscriptionExpiresAt;

            if (tier !== undefined || status !== undefined) {
                const currentUser = await this.repositories.user.findById(id);
                if (currentUser) {
                    if (tier === 'basic' || tier === 'advanced') {
                        if (status === undefined || status === 'pending' || status === 'expired' || status === 'inactive') {
                            status = 'active';
                        }
                    }
                    if (status === 'pending' || status === 'expired' || status === 'inactive') {
                        if (tier === undefined || tier === 'basic' || tier === 'advanced') {
                            tier = 'free';
                        }
                    }

                    if (tier === undefined) tier = currentUser.subscriptionTier || currentUser.subscription_tier || 'free';
                    if (status === undefined) status = currentUser.subscriptionStatus || currentUser.subscription_status || 'inactive';
                    if (expiresAt === undefined) {
                        expiresAt = currentUser.subscriptionExpiresAt || currentUser.subscription_expires_at || null;
                    } else {
                        expiresAt = (expiresAt === '' || expiresAt === 'null') ? null : expiresAt;
                    }
                }

                const resolved = resolveSubscriptionConsistency(tier, status, expiresAt);
                updatePayload.subscriptionTier = resolved.subscriptionTier;
                updatePayload.subscriptionStatus = resolved.subscriptionStatus;
                updatePayload.subscriptionExpiresAt = resolved.subscriptionExpiresAt;
            } else if (expiresAt !== undefined) {
                updatePayload.subscriptionExpiresAt = (expiresAt === '' || expiresAt === 'null') ? null : expiresAt;
            }

            if (updatePayload.subscriptionStatus === 'active') {
                updatePayload.usageCount = 0;
                updatePayload.dailyAiUsage = 0;
                updatePayload.dailyRagUsage = 0;
                updatePayload.dailySimulatorUsage = 0;
                updatePayload.monthlyFlashcardsUsage = 0;
            }

            return this.repositories.user.update(id, updatePayload);
        }
        const repo = this._getRepository(entityType);
        return repo.update(id, updatedData);
    }

    async delete(entityType, id) {
        if (['student', 'admin'].includes(entityType)) {
            return this.repositories.user.delete(id);
        }
        const repo = this._getRepository(entityType);
        await repo.delete(id);
        return { success: true };
    }

    // ==========================================
    // PREGUNTAS Y CASUÍSTICAS
    // ==========================================

    async getAllQuestions(domain, search, page = 1, limit = 100, caseFilter = 'all') {
        return await adminRepository.getAllQuestions(domain, search, page, limit, caseFilter);
    }

    async addSingleQuestion(data) {
        let expectedOptions = 4;
        if (data.target === 'RESIDENTADO') {
            expectedOptions = 5;
        } else if (['ASCENSO', 'NOMBRAMIENTO', 'ACCESO_CARGOS'].includes(data.target)) {
            expectedOptions = 3;
        }

        data.question_text = adminRepository.decodeHtmlEntities(data.question_text || '');
        data.explanation = adminRepository.decodeHtmlEntities(data.explanation || '');

        if (!Array.isArray(data.options) || data.options.length !== expectedOptions) {
            throw new Error(`El target ${data.target} requiere exactamente ${expectedOptions} opciones.`);
        }

        const rawString = `${data.topic}-${data.question_text}-${JSON.stringify(data.options)}`;
        data.hash = crypto.createHash('md5').update(rawString).digest('hex');
        return await adminRepository.addQuestion(data);
    }

    async getQuestionImages(id) {
        return await adminRepository.getQuestionImages(id);
    }

    async updateSingleQuestion(id, data) {
        let expectedOptions = 4;
        if (data.target === 'RESIDENTADO') {
            expectedOptions = 5;
        } else if (['ASCENSO', 'NOMBRAMIENTO', 'ACCESO_CARGOS'].includes(data.target)) {
            expectedOptions = 3;
        }

        data.question_text = adminRepository.decodeHtmlEntities(data.question_text || '');
        data.explanation = adminRepository.decodeHtmlEntities(data.explanation || '');

        if (!Array.isArray(data.options) || data.options.length !== expectedOptions) {
            console.warn(`⚠️ Mismatch de opciones en update: Expected ${expectedOptions}, got ${data.options.length}`);
        }

        const rawString = `${data.topic}-${data.question_text}-${JSON.stringify(data.options)}`;
        data.hash = crypto.createHash('md5').update(rawString).digest('hex');
        return await adminRepository.updateQuestion(id, data);
    }

    async deleteSingleQuestion(id) {
        return await adminRepository.deleteQuestion(id);
    }

    async saveBulkQuestionBankAdmin(questionsArray) {
        return await adminRepository.saveBulkQuestionBankAdmin(questionsArray);
    }

    async saveBulkCasesAdmin(casesArray) {
        return await adminRepository.saveBulkCasesAdmin(casesArray);
    }

    async getAllCases(domain, search, page, limit) {
        return await adminRepository.getAllCases(domain, search, page, limit);
    }

    async getCaseById(id) {
        return await adminRepository.getCaseById(id);
    }

    async createCase(data) {
        return await adminRepository.createCase(data);
    }

    async updateCase(id, data) {
        return await adminRepository.updateCase(id, data);
    }

    async deleteCase(id) {
        return await adminRepository.deleteCase(id);
    }
}

module.exports = new AdminService();
