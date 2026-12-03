const express = require('express');
const router = express.Router();
const libraryController = require('../../application/controllers/libraryController');
const { auth } = require('../middleware/authMiddleware');

// Todas las rutas de notas requieren autenticación
router.use(auth);

// Notas del usuario (CRUD)
router.post('/notes', libraryController.saveNote);
router.get('/notes', libraryController.getNotes);
router.put('/notes/:id', libraryController.updateNote);
router.delete('/notes/:id', libraryController.deleteNote);

module.exports = router;
