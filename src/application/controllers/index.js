// Centraliza la creación de instancias singleton de todos los controladores activos.

const AuthService = require('../../domain/services/authService');
const UserRepository = require('../../domain/repositories/userRepository');
const { PlatformSupportService } = require('../../domain/services/platformSupportService');
const asistenteGuiaKnowledge = require('../../domain/services/asistenteGuiaKnowledge');
const { generatePlatformSupportText } = require('../../infrastructure/services/platformSupportGateway');
const DiagnosticService = require('../../domain/services/diagnosticService');
const UsageService = require('../../domain/services/usageService');
const BookRepository = require('../../domain/repositories/bookRepository');

const AuthController = require('./authController');
const ChatController = require('./chatController');
const BulletinController = require('./bulletinController');
const DiagnosticController = require('./diagnosticController');

const userRepository = new UserRepository();
const diagnosticService = new DiagnosticService();
const platformSupportService = new PlatformSupportService({
    generateText: generatePlatformSupportText,
    knowledge: asistenteGuiaKnowledge
});
const usageService = new UsageService(userRepository);
const authService = new AuthService(userRepository, usageService);

module.exports = {
    bulletinController: new BulletinController(new BookRepository()),
    authController: new AuthController(authService),
    chatController: new ChatController(usageService, platformSupportService),
    diagnosticController: new DiagnosticController(diagnosticService, userRepository, usageService),
    adminController: require('./adminController'),
    medicoController: require('./medicoController'),
    docenteController: require('./docenteController'),
    flashcardController: require('./flashcardController'),
    userPreferencesController: require('./userPreferencesController'),
    mediaController: require('./mediaController')
};
