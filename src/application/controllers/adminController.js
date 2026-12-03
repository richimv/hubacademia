const adminService = require('../../domain/services/adminService');
const mediaController = require('./mediaController');
const { resolvePublicBaseUrl } = require('../../infrastructure/config/publicUrl');

const ALLOWED_BULK_DELETE_TYPES = new Set(['question', 'case', 'bulletin', 'student', 'admin']);

function parsePositiveIntId(rawId) {
    const normalized = String(rawId ?? '').trim();
    if (!/^\d+$/.test(normalized)) return null;
    const parsed = Number.parseInt(normalized, 10);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

class AdminController {
    async bulkInjectQuestions(req, res) {
        try {
            const questions = req.body;
            if (!Array.isArray(questions)) {
                return res.status(400).json({ error: 'El cuerpo debe ser un array JSON.' });
            }

            console.log(`📥 Administrador subiendo lote de ${questions.length} preguntas masivas...`);

            for (let i = 0; i < questions.length; i++) {
                if (questions[i].question_text) {
                    questions[i].question_text = await this._sanitizeHtmlImages(questions[i].question_text, 'questions');
                }
                if (questions[i].explanation) {
                    questions[i].explanation = await this._sanitizeHtmlImages(questions[i].explanation, 'explanations');
                }
            }

            const result = await adminService.saveBulkQuestionBankAdmin(questions);

            if (result.success) {
                return res.json({ success: true, message: `Lote inyectado con éxito: ${result.inserted} preguntas`, count: result.inserted });
            }
            return res.status(500).json({ error: 'Fallo al inyectar el lote.' });
        } catch (error) {
            console.error('❌ Error en inyección masiva:', error);
            return res.status(500).json({ error: 'Error del servidor procesando el lote.' });
        }
    }

    async bulkInjectCases(req, res) {
        try {
            const cases = req.body;
            if (!Array.isArray(cases)) {
                return res.status(400).json({ error: 'El cuerpo debe ser un array JSON.' });
            }

            console.log(`📥 Administrador subiendo lote de ${cases.length} casuísticas masivas...`);

            for (let i = 0; i < cases.length; i++) {
                if (cases[i].description_text) {
                    cases[i].description_text = await this._sanitizeHtmlImages(cases[i].description_text, 'cases');
                } else if (cases[i].enunciado_caso) {
                    cases[i].enunciado_caso = await this._sanitizeHtmlImages(cases[i].enunciado_caso, 'cases');
                }
            }

            const result = await adminService.saveBulkCasesAdmin(cases);

            if (result.success) {
                return res.json({ success: true, message: `Lote de casuísticas inyectado con éxito: ${result.inserted} casos`, count: result.inserted });
            }
            return res.status(500).json({ error: 'Fallo al inyectar el lote de casuísticas.' });
        } catch (error) {
            console.error('❌ Error en inyección masiva de casuísticas:', error);
            return res.status(500).json({ error: 'Error del servidor procesando el lote de casuísticas.' });
        }
    }

    async getAllQuestions(req, res) {
        try {
            const { domain, search, page, limit, caseFilter } = req.query;
            const rows = await adminService.getAllQuestions(domain, search, page, limit, caseFilter);
            return res.json(rows);
        } catch (error) {
            console.error('Error fetching questions:', error);
            return res.status(500).json({ error: 'Error interno obteniendo preguntas.' });
        }
    }

    async getAllCases(req, res) {
        try {
            const { domain, search, page, limit } = req.query;
            const rows = await adminService.getAllCases(domain, search, page, limit);
            return res.json(rows);
        } catch (error) {
            console.error('Error fetching cases:', error);
            return res.status(500).json({ error: 'Error interno obteniendo casuísticas.' });
        }
    }

    async getCaseById(req, res) {
        try {
            const { id } = req.params;
            const caseData = await adminService.getCaseById(id);
            if (!caseData) {
                return res.status(404).json({ error: 'Casuística no encontrada.' });
            }
            return res.json(caseData);
        } catch (error) {
            console.error('Error fetching case by ID:', error);
            return res.status(500).json({ error: 'Error interno obteniendo la casuística.' });
        }
    }

    async createCase(req, res) {
        try {
            const body = req.body || {};
            const rawDescription = body.description_text || body.enunciado || body.situacion || body.text || '';
            const description_text = typeof rawDescription === 'string' ? rawDescription.trim() : '';

            const rawCode = body.code && body.code.trim() !== '' ? body.code.trim() : `CASO-${Date.now().toString().slice(-4)}`;
            const rawTitle = body.title && body.title.trim() !== '' ? body.title.trim() : rawCode;

            let image_url = body.image_url && body.image_url.trim() !== '' ? body.image_url.trim() : null;
            if (req.file) {
                image_url = await mediaController.uploadFile(req.file, 'thumbnails');
            }

            const domain = body.domain || 'education';
            const target = body.target || 'N/A';
            const topic = body.topic || 'General';

            const sanitizedDescription = await this._sanitizeHtmlImages(description_text, 'editor-content');

            const created = await adminService.createCase({
                code: rawCode,
                title: rawTitle,
                description_text: sanitizedDescription,
                image_url,
                domain,
                target,
                topic
            });
            return res.json({ success: true, case: created });
        } catch (error) {
            console.error('Error creating case:', error);
            return res.status(500).json({ error: error.message || 'Error interno creando casuística.' });
        }
    }

    async updateCase(req, res) {
        try {
            const { id } = req.params;
            const body = req.body || {};
            const oldCase = await adminService.getCaseById(id);
            if (!oldCase) return res.status(404).json({ error: 'Casuística no encontrada.' });

            let image_url = body.image_url !== undefined ? (body.image_url.trim() || null) : undefined;
            if (req.file) {
                image_url = await mediaController.uploadFile(req.file, 'thumbnails');
            } else if (body.deleteImage === 'true') {
                image_url = null;
            }

            const rawDescription = body.description_text !== undefined ? body.description_text.trim() : undefined;
            const sanitizedDescription = rawDescription ? await this._sanitizeHtmlImages(rawDescription, 'editor-content') : rawDescription;

            const payload = {
                code: body.code !== undefined ? body.code.trim() : undefined,
                title: body.title !== undefined ? body.title.trim() : undefined,
                description_text: sanitizedDescription,
                image_url: image_url,
                domain: body.domain || undefined,
                target: body.target || undefined,
                topic: body.topic || undefined
            };

            const updated = await adminService.updateCase(id, payload);
            if (!updated) return res.status(404).json({ error: 'Casuística no encontrada.' });
            return res.json({ success: true, case: updated });
        } catch (error) {
            console.error('Error updating case:', error);
            return res.status(500).json({ error: error.message || 'Error interno actualizando casuística.' });
        }
    }

    async _cleanupCaseMedia(oldCase) {
        if (!oldCase) return;
        if (oldCase.image_url) {
            try { await mediaController.deleteFile(oldCase.image_url); } catch (e) { console.error('Error deleting case image:', e); }
        }
        const embeddedPaths = this._extractGcsPaths(oldCase.description_text);
        for (const gcsPath of embeddedPaths) {
            try { await mediaController.deleteFile(gcsPath); } catch (e) { console.error('Error deleting case embedded image:', e); }
        }
    }

    async _cleanupQuestionMedia(qData) {
        if (!qData) return;
        const { image_url, explanation_image_url, question_text, explanation } = qData;
        if (image_url) await mediaController.deleteFile(image_url);
        if (explanation_image_url) await mediaController.deleteFile(explanation_image_url);

        const embeddedPaths = [
            ...this._extractGcsPaths(question_text),
            ...this._extractGcsPaths(explanation)
        ];
        for (const gcsPath of embeddedPaths) {
            try { await mediaController.deleteFile(gcsPath); } catch (e) { console.error('Error deleting question embedded image:', e); }
        }
    }

    async _cleanupEntityMedia(oldItem) {
        if (!oldItem) return;
        if (oldItem.image_url) {
            try { await mediaController.deleteFile(oldItem.image_url); }
            catch (err) { console.error('Error deleting cover image:', err); }
        }
        if (oldItem.content_html) {
            try {
                const contentPaths = this._extractGcsPaths(oldItem.content_html);
                for (const gcsPath of contentPaths) {
                    await mediaController.deleteFile(gcsPath);
                }
            } catch (err) { console.error('Error deleting editor images:', err); }
        }
    }

    async deleteCase(req, res) {
        try {
            const { id } = req.params;
            const oldCase = await adminService.getCaseById(id);
            await this._cleanupCaseMedia(oldCase);

            const success = await adminService.deleteCase(id);
            return res.json({ success });
        } catch (error) {
            console.error('Error deleting case:', error);
            return res.status(500).json({ error: 'Error interno eliminando casuística.' });
        }
    }

    async addSingleQuestion(req, res) {
        try {
            const sanitize = (val) => (val === 'null' || val === 'undefined' || val === '' || val === 'N/A') ? null : val;

            const q = {
                ...req.body,
                career: sanitize(req.body.career),
                subtopic: sanitize(req.body.subtopic),
                target: sanitize(req.body.target),
                topic: sanitize(req.body.topic) || (req.body.domain === 'education' ? '' : 'General'),
                explanation: sanitize(req.body.explanation) || '',
                case_id: sanitize(req.body.case_id),
                case_order: parseInt(req.body.case_order, 10) || 1
            };

            if (typeof q.options === 'string') {
                try { q.options = JSON.parse(q.options); } catch (e) { console.error('Error parsing options:', e); }
            }

            if (!q.question_text || !q.options || q.correct_answer === undefined || !q.domain) {
                return res.status(400).json({ error: 'Faltan campos obligatorios' });
            }

            q.question_text = await this._sanitizeHtmlImages(q.question_text, 'questions');
            if (q.explanation) {
                q.explanation = await this._sanitizeHtmlImages(q.explanation, 'explanations');
            }

            if (req.files) {
                if (req.files['questionImage'] && req.files['questionImage'][0]) {
                    q.image_url = await mediaController.uploadFile(req.files['questionImage'][0], 'questions');
                }
                if (req.files['explanationImage'] && req.files['explanationImage'][0]) {
                    q.explanation_image_url = await mediaController.uploadFile(req.files['explanationImage'][0], 'explanations');
                }
            }

            const rowId = await adminService.addSingleQuestion(q);
            return res.json({ success: true, message: 'Pregunta añadida existosamente', id: rowId });
        } catch (error) {
            console.error('Error adding single question:', error);
            return res.status(500).json({ error: error.message || 'Error del servidor al añadir pregunta.' });
        }
    }

    async updateSingleQuestion(req, res) {
        try {
            const { id } = req.params;
            const sanitize = (val) => (val === 'null' || val === 'undefined' || val === '' || val === 'N/A') ? null : val;

            const q = {
                ...req.body,
                career: sanitize(req.body.career),
                subtopic: sanitize(req.body.subtopic),
                target: sanitize(req.body.target),
                topic: sanitize(req.body.topic) || (req.body.domain === 'education' ? '' : 'General'),
                difficulty: sanitize(req.body.difficulty) || 'Senior',
                explanation: sanitize(req.body.explanation) || '',
                case_id: sanitize(req.body.case_id),
                case_order: parseInt(req.body.case_order, 10) || 1
            };

            if (typeof q.options === 'string') {
                try { q.options = JSON.parse(q.options); } catch (e) { console.error('Error parsing options:', e); }
            }

            if (!q.question_text || !q.options || q.correct_answer === undefined || !q.domain) {
                return res.status(400).json({ error: 'Faltan campos obligatorios para actualizar' });
            }

            q.question_text = await this._sanitizeHtmlImages(q.question_text, 'questions');
            if (q.explanation) {
                q.explanation = await this._sanitizeHtmlImages(q.explanation, 'explanations');
            }

            const shouldDeleteQ = q.deleteQuestionImage === 'true' || q.image_url === '';
            const shouldDeleteE = q.deleteExplanationImage === 'true' || q.explanation_image_url === '';

            const oldData = await adminService.getQuestionImages(id);
            const currentQuestionImg = oldData?.image_url;
            const currentExplanationImg = oldData?.explanation_image_url;

            if (!oldData) return res.status(404).json({ error: 'Pregunta no encontrada.' });
            if (q.image_url === undefined) q.image_url = currentQuestionImg || null;
            if (q.explanation_image_url === undefined) q.explanation_image_url = currentExplanationImg || null;

            if (req.files?.questionImage?.[0]) {
                q.image_url = await mediaController.uploadFile(req.files.questionImage[0], 'questions');
            } else if (shouldDeleteQ) {
                q.image_url = null;
            }

            if (req.files?.explanationImage?.[0]) {
                q.explanation_image_url = await mediaController.uploadFile(req.files.explanationImage[0], 'explanations');
            } else if (shouldDeleteE) {
                q.explanation_image_url = null;
            }

            const isUpdated = await adminService.updateSingleQuestion(id, q);
            if (!isUpdated) return res.status(404).json({ error: 'Pregunta no encontrada.' });

            return res.json({ success: true, message: 'Pregunta actualizada exitosamente.' });
        } catch (error) {
            console.error('Error updating single question:', error);
            return res.status(500).json({ error: 'Error del servidor al actualizar pregunta.' });
        }
    }

    async deleteSingleQuestion(req, res) {
        try {
            const { id } = req.params;

            const qData = await adminService.getQuestionImages(id);
            await this._cleanupQuestionMedia(qData);

            const isDeleted = await adminService.deleteSingleQuestion(id);
            if (!isDeleted) return res.status(404).json({ error: 'Pregunta no encontrada.' });

            return res.json({ success: true, message: 'Pregunta eliminada exitosamente.' });
        } catch (error) {
            console.error('Error deleting single question:', error);
            return res.status(500).json({ error: 'Error del servidor al eliminar pregunta.' });
        }
    }

    // ==========================================
    // 📰 BOLETÍN IA (ADMIN CRUD — noticia & paper)
    // ==========================================

    async getBulletinItems(req, res) {
        try {
            const { type } = req.query || {};
            const items = await adminService.getAll('bulletin', { type, includeHidden: true });
            res.set('Cache-Control', 'private, no-cache, no-store, must-revalidate');
            return res.json(items);
        } catch (error) {
            console.error('Error fetching admin bulletin items:', error);
            return res.status(500).json({ error: 'Error al obtener las publicaciones del Boletín IA.' });
        }
    }

    async getBulletinItemById(req, res) {
        try {
            const id = parsePositiveIntId(req.params.id);
            if (!id) return res.status(400).json({ error: 'ID de publicación inválido.' });

            const item = await adminService.getById('bulletin', id);
            if (!item) return res.status(404).json({ error: 'Publicación no encontrada.' });
            res.set('Cache-Control', 'private, no-cache, no-store, must-revalidate');
            return res.json(item);
        } catch (error) {
            console.error('Error fetching bulletin item by ID:', error);
            return res.status(500).json({ error: 'Error al obtener la publicación.' });
        }
    }

    async createBulletinItem(req, res) {
        try {
            const body = { ...(req.body || {}) };
            if (req.file) {
                body.image_url = await mediaController.uploadFile(req.file, 'recursos');
            }
            if (body.visible !== undefined && typeof body.visible !== 'boolean') {
                body.visible = body.visible === 'true' || body.visible === '1' || body.visible === 1;
            }
            if (body.content_html) {
                body.content_html = await this._sanitizeHtmlImages(body.content_html, 'recursos');
            }

            const created = await adminService.create('bulletin', body);
            return res.status(201).json(created);
        } catch (error) {
            return res.status(error.statusCode || 400).json({ error: error.message });
        }
    }

    async updateBulletinItem(req, res) {
        try {
            const id = parsePositiveIntId(req.params.id);
            if (!id) return res.status(400).json({ error: 'ID de publicación inválido.' });

            const body = { ...(req.body || {}) };
            const shouldDeleteImage = body.deleteImage === 'true' || body.image_url === '';
            if (req.file) {
                body.image_url = await mediaController.uploadFile(req.file, 'recursos');
            } else if (shouldDeleteImage) {
                body.image_url = null;
            }
            if (body.visible !== undefined && typeof body.visible !== 'boolean') {
                body.visible = body.visible === 'true' || body.visible === '1' || body.visible === 1;
            }
            if (body.content_html) {
                body.content_html = await this._sanitizeHtmlImages(body.content_html, 'recursos');
            }

            const updated = await adminService.update('bulletin', id, body);
            return res.json(updated);
        } catch (error) {
            return res.status(error.statusCode || 400).json({ error: error.message });
        }
    }

    async deleteBulletinItem(req, res) {
        try {
            const id = parsePositiveIntId(req.params.id);
            if (!id) return res.status(400).json({ error: 'ID de publicación inválido.' });

            const oldItem = await adminService.getById('bulletin', id);
            await this._cleanupEntityMedia(oldItem);
            await adminService.delete('bulletin', id);
            return res.status(204).send();
        } catch (error) {
            return res.status(error.statusCode || 400).json({ error: error.message });
        }
    }

    // ==========================================
    // 👥 USUARIOS Y PLANES (ADMIN CRUD)
    // ==========================================

    async getUsers(req, res, role = 'student') {
        try {
            const users = await adminService.getAll(role);
            res.set('Cache-Control', 'private, no-cache, no-store, must-revalidate');
            return res.json(users);
        } catch (error) {
            console.error(`Error fetching ${role}s:`, error);
            return res.status(500).json({ error: 'Error al obtener los usuarios.' });
        }
    }

    async createUser(req, res, role = 'student') {
        try {
            const newUser = await adminService.create(role, req.body || {});
            return res.status(201).json(newUser);
        } catch (error) {
            return res.status(400).json({ error: error.message });
        }
    }

    async updateUser(req, res, role = 'student') {
        try {
            const userId = String(req.params.id || '').trim();
            if (!userId) return res.status(400).json({ error: 'ID de usuario inválido.' });

            const updatedUser = await adminService.update(role, userId, req.body || {});
            return res.json(updatedUser);
        } catch (error) {
            return res.status(400).json({ error: error.message });
        }
    }

    async deleteUser(req, res, role = 'student') {
        try {
            const userId = String(req.params.id || '').trim();
            if (!userId) return res.status(400).json({ error: 'ID de usuario inválido.' });

            await adminService.delete(role, userId);
            return res.status(204).send();
        } catch (error) {
            return res.status(400).json({ error: error.message });
        }
    }

    // ==========================================
    // 🖼️ EDITOR TINYMCE Y SANITIZACIÓN DE IMÁGENES
    // ==========================================

    async uploadEditorImage(req, res) {
        try {
            if (!req.file) {
                return res.status(400).json({ error: 'No se recibió ninguna imagen.' });
            }

            const gcsPath = await mediaController.uploadFile(req.file, 'editor-content');
            const backendDomain = resolvePublicBaseUrl();
            const location = `${backendDomain}/api/media/gcs?file=${encodeURIComponent(gcsPath)}`;

            return res.json({ location });
        } catch (error) {
            console.error('❌ Error en uploadEditorImage:', error);
            return res.status(500).json({ error: 'Error al procesar la imagen del editor.' });
        }
    }

    async _sanitizeHtmlImages(html, folder = 'editor-content') {
        if (!html || typeof html !== 'string' || !html.includes('data:image/')) {
            return html;
        }

        const backendDomain = resolvePublicBaseUrl();
        let sanitized = html;

        sanitized = sanitized.replace(/<!--\s*\[if\s+gte\s+vml\s+1\][\s\S]*?<!\[endif\]-->/gi, '');
        sanitized = sanitized.replace(/<!--\s*\[if\s+!vml\]\s*-->/gi, '');
        sanitized = sanitized.replace(/<!--\s*\[endif\]\s*-->/gi, '');

        const base64Regex = /src=["'](data:image\/([a-zA-Z0-9+]+);base64,([^"']+))["']/g;
        let match;
        const matches = [];
        while ((match = base64Regex.exec(sanitized)) !== null) {
            if (matches.some(item => item.dataUri === match[1])) continue;
            matches.push({
                fullMatch: match[0],
                dataUri: match[1],
                format: match[2],
                base64Data: match[3]
            });
        }

        for (let i = 0; i < matches.length; i++) {
            const item = matches[i];
            try {
                const buffer = Buffer.from(item.base64Data, 'base64');
                const ext = item.format === 'jpeg' ? 'jpg' : item.format;
                const originalname = `editor_img_${Date.now()}_${i}.${ext}`;
                const mimetype = `image/${item.format === 'jpg' ? 'jpeg' : item.format}`;

                const gcsPath = await mediaController.uploadFile({ buffer, originalname, mimetype }, folder);
                const location = `${backendDomain}/api/media/gcs?file=${encodeURIComponent(gcsPath)}`;

                sanitized = sanitized.split(item.dataUri).join(location);
            } catch (err) {
                console.error('[EDITOR_IMAGE_UPLOAD_FAILED]', { code: err.code || 'UNKNOWN' });
                throw new Error('No se pudo guardar la imagen en Google Cloud. La pregunta no se guardó; vuelve a intentarlo.');
            }
        }

        return sanitized;
    }

    _extractGcsPaths(html) {
        if (!html || typeof html !== 'string') return [];
        const paths = [];
        const regex = /(?:file|path)=([^"&>\s]+)/g;
        let match;
        while ((match = regex.exec(html)) !== null) {
            paths.push(decodeURIComponent(match[1]));
        }
        return [...new Set(paths)];
    }

    async bulkDelete(req, res) {
        try {
            const { type, ids } = req.body || {};
            if (!type || !Array.isArray(ids) || ids.length === 0) {
                return res.status(400).json({ error: 'Faltan parámetros: type e ids (Array) son requeridos.' });
            }

            if (!ALLOWED_BULK_DELETE_TYPES.has(type)) {
                return res.status(400).json({ error: `Tipo de entidad no soportado para borrado masivo: ${type}` });
            }

            let successCount = 0;
            const errors = [];

            for (const id of ids) {
                try {
                    if (type === 'question') {
                        const qData = await adminService.getQuestionImages(id);
                        await this._cleanupQuestionMedia(qData);
                        const isDeleted = await adminService.deleteSingleQuestion(id);
                        if (isDeleted) successCount++;
                    } else if (type === 'case') {
                        const oldCase = await adminService.getCaseById(id);
                        await this._cleanupCaseMedia(oldCase);
                        const isDeleted = await adminService.deleteCase(id);
                        if (isDeleted) successCount++;
                    } else if (type === 'bulletin') {
                        const entityId = parsePositiveIntId(id);
                        if (!entityId) throw new Error('ID de publicación inválido');
                        const oldItem = await adminService.getById('bulletin', entityId);
                        await this._cleanupEntityMedia(oldItem);
                        await adminService.delete('bulletin', entityId);
                        successCount++;
                    } else {
                        const entityId = String(id).trim();
                        await adminService.delete(type, entityId);
                        successCount++;
                    }
                } catch (err) {
                    console.error(`Error al eliminar ID ${id} de tipo ${type}:`, err);
                    errors.push({ id, error: err.message });
                }
            }

            return res.json({
                success: true,
                message: `Se eliminaron ${successCount} de ${ids.length} elementos de tipo ${type}.`,
                deleted: successCount,
                failed: errors.length,
                errors
            });
        } catch (error) {
            console.error('❌ Error en borrado masivo:', error);
            return res.status(500).json({ error: 'Error del servidor al realizar el borrado masivo.' });
        }
    }
}

const controller = new AdminController();

module.exports = {
    bulkInjectQuestions: controller.bulkInjectQuestions.bind(controller),
    getAllQuestions: controller.getAllQuestions.bind(controller),
    addSingleQuestion: controller.addSingleQuestion.bind(controller),
    updateSingleQuestion: controller.updateSingleQuestion.bind(controller),
    deleteSingleQuestion: controller.deleteSingleQuestion.bind(controller),
    uploadEditorImage: controller.uploadEditorImage.bind(controller),
    bulkDelete: controller.bulkDelete.bind(controller),
    getAllCases: controller.getAllCases.bind(controller),
    getCaseById: controller.getCaseById.bind(controller),
    createCase: controller.createCase.bind(controller),
    bulkInjectCases: controller.bulkInjectCases.bind(controller),
    updateCase: controller.updateCase.bind(controller),
    deleteCase: controller.deleteCase.bind(controller),
    getBulletinItems: controller.getBulletinItems.bind(controller),
    getBulletinItemById: controller.getBulletinItemById.bind(controller),
    createBulletinItem: controller.createBulletinItem.bind(controller),
    updateBulletinItem: controller.updateBulletinItem.bind(controller),
    deleteBulletinItem: controller.deleteBulletinItem.bind(controller),
    getUsers: controller.getUsers.bind(controller),
    createUser: controller.createUser.bind(controller),
    updateUser: controller.updateUser.bind(controller),
    deleteUser: controller.deleteUser.bind(controller),
    _sanitizeHtmlImages: controller._sanitizeHtmlImages.bind(controller)
};
