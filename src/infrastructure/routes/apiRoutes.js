const express = require('express');
const router = express.Router();

// --- Importar Controladores ---
const {
    bulletinController,
    diagnosticController,
    authController,
    chatController,
    adminController,
    medicoController,
    docenteController,
    flashcardController,
    userPreferencesController,
    mediaController
} = require('../../application/controllers');

// --- Importar Middleware ---
const { auth, optionalAuth, adminOnly, authIdentity } = require('../middleware/authMiddleware');
const checkAILimits = require('../../application/middlewares/checkLimitsMiddleware');
const { authLimiter, platformSupportLimiter } = require('../config/rateLimiters');

// ======================
// 🔗 CONFIGURACIÓN DE CARGA (Multer)
// ======================
const multer = require('multer');
const path = require('path');
const storage = multer.memoryStorage();
const upload = multer({
    storage: storage,
    limits: {
        fileSize: 4 * 1024 * 1024, // <= 4 MB para respetar el límite Serverless de Vercel (4.5 MB)
        files: 2,
        fields: 50,
        parts: 52
    },
    fileFilter: (req, file, cb) => {
        const allowedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
        const allowedExtensions = new Set(['.jpeg', '.jpg', '.png', '.webp']);
        if (allowedMimeTypes.has(file.mimetype) && allowedExtensions.has(path.extname(file.originalname).toLowerCase())) {
            return cb(null, true);
        }
        cb(new Error('Solo se permiten imágenes (JPG, PNG, WebP)'));
    }
});

// ======================
// 🔗 RUTAS ADMIN (Minimalista: Preguntas, Casos, Boletín IA, Usuarios/Planes)
// ======================

// Preguntas
router.post('/admin/questions/bulk', auth, adminOnly, adminController.bulkInjectQuestions);
router.get('/admin/questions', auth, adminOnly, adminController.getAllQuestions);
router.post('/admin/question', auth, adminOnly, upload.fields([{ name: 'questionImage', maxCount: 1 }, { name: 'explanationImage', maxCount: 1 }]), adminController.addSingleQuestion);
router.put('/admin/question/:id', auth, adminOnly, upload.fields([{ name: 'questionImage', maxCount: 1 }, { name: 'explanationImage', maxCount: 1 }]), adminController.updateSingleQuestion);
router.delete('/admin/question/:id', auth, adminOnly, adminController.deleteSingleQuestion);

// Casuísticas Agrupadas (Case Scenarios)
router.get('/admin/cases', auth, adminOnly, adminController.getAllCases);
router.get('/admin/cases/:id', auth, adminOnly, adminController.getCaseById);
router.post('/admin/cases', auth, adminOnly, upload.single('coverImage'), adminController.createCase);
router.post('/admin/cases/bulk', auth, adminOnly, adminController.bulkInjectCases);
router.put('/admin/cases/:id', auth, adminOnly, upload.single('coverImage'), adminController.updateCase);
router.delete('/admin/cases/:id', auth, adminOnly, adminController.deleteCase);

// Boletín IA (Admin CRUD - estrictamente noticia y paper)
router.get('/admin/bulletin', auth, adminOnly, adminController.getBulletinItems);
router.get('/admin/bulletin/:id', auth, adminOnly, adminController.getBulletinItemById);
router.post('/admin/bulletin', auth, adminOnly, upload.single('coverImage'), adminController.createBulletinItem);
router.put('/admin/bulletin/:id', auth, adminOnly, upload.single('coverImage'), adminController.updateBulletinItem);
router.delete('/admin/bulletin/:id', auth, adminOnly, adminController.deleteBulletinItem);

// Editor TinyMCE y Borrado Masivo
router.post('/admin/upload-editor', auth, adminOnly, upload.single('file'), adminController.uploadEditorImage);
router.delete('/admin/bulk-delete', auth, adminOnly, adminController.bulkDelete);

// Usuarios y Planes (Admin CRUD)
router.get('/students', auth, adminOnly, (req, res) => adminController.getUsers(req, res, 'student'));
router.post('/students', auth, adminOnly, (req, res) => adminController.createUser(req, res, 'student'));
router.put('/students/:id', auth, adminOnly, (req, res) => adminController.updateUser(req, res, 'student'));
router.delete('/students/:id', auth, adminOnly, (req, res) => adminController.deleteUser(req, res, 'student'));

router.get('/admins', auth, adminOnly, (req, res) => adminController.getUsers(req, res, 'admin'));
router.post('/admins', auth, adminOnly, (req, res) => adminController.createUser(req, res, 'admin'));
router.put('/admins/:id', auth, adminOnly, (req, res) => adminController.updateUser(req, res, 'admin'));
router.delete('/admins/:id', auth, adminOnly, (req, res) => adminController.deleteUser(req, res, 'admin'));

// ======================
// 💳 PAGOS (Mercado Pago)
// ======================
const paymentRoutes = require('./paymentRoutes');
router.use('/payment', paymentRoutes);

// ======================
// 🖼️ PROXY DE MEDIOS (GCS)
// ======================
router.get('/media/preview', auth, adminOnly, (req, res) => mediaController.serveGCSPreview(req, res));
router.get('/media/gcs', optionalAuth, (req, res) => mediaController.serveGCSGeneral(req, res));

// ======================
// 📝 NOTAS DEL USUARIO (Biblioteca Slim)
// ======================
const libraryRoutes = require('./libraryRoutes');
router.use('/library', libraryRoutes);

// ======================
// ⚙️ PREFERENCIAS DE USUARIO (Multi-Simulador)
// ======================
router.get('/users/preferences', auth, (req, res) => userPreferencesController.getPreferences(req, res));
router.post('/users/preferences', auth, (req, res) => userPreferencesController.savePreferences(req, res));

// ======================
// 🔐 AUTENTICACIÓN (Exclusivo Google OAuth)
// ======================
router.get('/auth/me', auth, authController.getMe);
router.post('/auth/sync', authLimiter, authIdentity, authController.syncUser);
router.put('/auth/profile', auth, authController.updateProfile);
router.delete('/auth/delete-account', auth, authController.deleteAccount);

// ======================
// 💬 CHAT IA (Tutor de Simulador, Flashcards y Soporte Guía)
// ======================
const studyChatLimits = checkAILimits('chat_standard');
router.post('/chat', optionalAuth, platformSupportLimiter, (req, res, next) => {
    const isStudyTutor = ['quiz_tutor', 'flashcard_tutor'].includes(req.body?.context?.type);
    if (isStudyTutor) return studyChatLimits(req, res, next);
    // Customer support never queries or decrements academic credit balances.
    req.useRag = false;
    req.usageType = null;
    req.cost = 0;
    return next();
}, chatController.processMessage);

// ======================
// 📰 BOLETÍN IA (Feed Público)
// ======================
router.get('/bulletin', bulletinController.getFeed);

// ======================
// 🧠 DIAGNÓSTICO COGNITIVO IA
// ======================
router.post('/analytics/diagnostic', auth, checkAILimits('chat_standard'), diagnosticController.getAIDiagnostic);

// ======================
// 🩺 SIMULADOR MÉDICO
// ======================
router.post('/medico/start', auth, checkAILimits('simulator'), medicoController.startQuiz);
router.post('/medico/next-batch', auth, medicoController.getNextBatch);
router.get('/medico/demo', optionalAuth, medicoController.getDemoQuestions);
router.post('/medico/answer', optionalAuth, medicoController.answerQuestion);
router.post('/medico/submit', auth, medicoController.submitScore);
router.get('/medico/stats', optionalAuth, medicoController.getStats);
router.get('/medico/evolution', optionalAuth, medicoController.getEvolution);

// ======================
// 🎓 SIMULADOR DOCENTE
// ======================
router.post('/docente/start', auth, checkAILimits('simulator'), docenteController.startQuiz);
router.post('/docente/next-batch', auth, docenteController.getNextBatch);
router.get('/docente/demo', optionalAuth, docenteController.getDemoQuestions);
router.post('/docente/answer', optionalAuth, docenteController.answerQuestion);
router.post('/docente/submit', auth, docenteController.submitScore);
router.get('/docente/stats', optionalAuth, docenteController.getStats);
router.get('/docente/evolution', optionalAuth, docenteController.getEvolution);

// ======================
// 🗂️ DECKS & FLASHCARDS (Repaso Espaciado)
// ======================
const DeckController = require('../../application/controllers/deckController');

router.get('/decks/public', optionalAuth, DeckController.getPublicDecks);
router.get('/decks/tree', optionalAuth, DeckController.getDeckTree);
router.get('/decks', optionalAuth, DeckController.listDecks);
router.get('/decks/:deckId', optionalAuth, DeckController.getDeckById);
router.put('/decks/:deckId/visibility', auth, adminOnly, DeckController.toggleVisibility);
router.post('/decks/:deckId/clone', auth, checkAILimits('monthly_flashcards'), DeckController.cloneDeck);
router.post('/decks', auth, checkAILimits('monthly_flashcards'), DeckController.createDeck);
router.get('/decks/:deckId/cards/due', auth, checkAILimits('monthly_flashcards'), DeckController.getDueCards);
router.get('/decks/:deckId/cards/:cardId/study', auth, checkAILimits('monthly_flashcards'), DeckController.getStudyCard);
router.get('/decks/:deckId/cards', optionalAuth, DeckController.listCards);
router.post('/decks/:deckId/cards', auth, checkAILimits('monthly_flashcards'), DeckController.addCard);
router.post('/decks/:deckId/cards/batch', auth, checkAILimits('monthly_flashcards'), DeckController.addBulkCards);
router.put('/decks/:deckId', auth, DeckController.updateDeck);
router.delete('/decks/:deckId', auth, DeckController.deleteDeck);
router.put('/decks/:deckId/cards/reorder', auth, DeckController.reorderCards);
router.delete('/cards/batch', auth, DeckController.deleteBulkCards);
router.post('/cards/upload-image', auth, upload.single('file'), DeckController.uploadCardImage);
router.put('/cards/:cardId', auth, DeckController.updateCard);
router.delete('/cards/:cardId', auth, DeckController.deleteCard);

// Repaso de Flashcards (SM-2)
router.get('/flashcard/due', auth, flashcardController.getDueFlashcards);
router.post('/flashcard/review', auth, flashcardController.reviewFlashcard);

module.exports = router;
