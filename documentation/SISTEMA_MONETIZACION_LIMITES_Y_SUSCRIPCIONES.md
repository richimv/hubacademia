# 📊 SISTEMA DE MONETIZACIÓN, LÍMITES Y SUSCRIPCIONES (Documento Consolidado)

Este documento centraliza toda la arquitectura de monetización, el modelo de suscripciones, las cuotas de control de consumo de IA y las interfaces visuales (UI/UX) integradas en HubAcademia. Sirve como la única fuente de verdad técnica para los desarrollos en estas áreas.

---

## 🏗️ 1. Estructura Matemática de Suscripciones (Planes y Tokens)

| Característica | **Plan Básico (Basic)** | **Plan Avanzado (Advanced)** | **Prueba Gratuita (Free)** |
| :--- | :--- | :--- | :--- |
| **Costo / Duración** | S/ 9.90 (2 Meses) | S/ 24.90 (4 Meses) | Gratuito |
| **Tutor IA (Chat)** | Estándar (50 msg/día, Sin RAG) | Inteligente con RAG / Razonamiento (100 msg/día) | Estándar (Sin RAG, Descuenta vidas) |
| **Consultas RAG** | No Incluido (0 msg/día) | Incluido (Hasta 25 msg RAG/Día, degradable a estándar) | No Incluido (Bloqueado) |
| **Flashcards (Manuales)** | Ilimitadas (Texto puro hasta 1,000 caracteres por cara) | Personalizadas con Imágenes (1,000 chars texto por cara) | Estudio de mazos y repaso básico |
| **Carga Masiva Excel** | 3 archivos/día (Hasta 100 tarjetas/archivo, texto puro) | 10 archivos/día (Hasta 100 tarjetas/archivo) | Bloqueado con Paywall |
| **Imágenes en Flashcards**| No Incluido (Paywall) | Exclusivo (Subida y visualización de imágenes en GCS) | No Incluido (Paywall) |
| **Generación IA y Audio TTS** | Retirado definitivamente | Retirado definitivamente | Retirado definitivamente |
| **Clonación de Mazos** | Máx **5 clones/día** (`America/Lima`), sin consumo de vidas, anti-duplicado por mazo origen | Máx **5 clones/día** (`America/Lima`), sin consumo de vidas, anti-duplicado por mazo origen | **Consume 1 vida/crédito** por clon + Máx **5 clones/día** (`America/Lima`), anti-duplicado por mazo origen |
| **Simulador de Exámenes** | **CAP 15/Día** | **CAP 50/Día** | Descuenta vidas (10 de prueba mensual) |

---

## 🔄 2. Ciclo de Vida del Estudiante (Conversión y Acceso)

El viaje de un usuario dentro de la plataforma se gestiona de forma secuencial:

### Fase 2.1: Registro e Inicialización (Visitante)
*   Cuando un nuevo usuario se registra a través de `authController.js`, PostgreSQL le asigna por defecto:
    *   `role`: `'student'`
    *   `subscription_tier`: `'free'`
    *   `subscription_status`: `'pending'`
    *   `subscription_expires_at`: `NULL`
*   Para evitar fricciones iniciales, `AuthService.js` aprovisiona automáticamente preferencias base en el simulador: target `SERUMS`, carrera `Medicina Humana`, dificultad `Básico` y 5 áreas del temario oficial MINSA.

### Fase 2.2: El Modelo de Vidas (Freemium de Entrada)
*   El usuario gratuito opera con un pool de **vidas** o créditos de prueba (columna `usage_count` inicializada en `10`, renovada cada 30 días / mensual).
*   Cada acción core (empezar simulacro, estudiar mazos, mensaje a tutores IA) descuenta créditos (las consultas de chat descuentan exactamente 1 vida y se ejecutan sin RAG). Cuando se agotan, la UI despliega de forma segura el modal paywall bloqueante impidiendo el abuso del servicio.

### Fase 2.3: Compra y Webhook de Mercado Pago
*   El usuario adquiere un plan premium redireccionándose a Mercado Pago (`paymentController.js`). El servidor inyecta una variable oculta en la pasarela: `external_reference: "USER_ID_UUID|advanced"`.
*   La confirmación se gestiona de forma asíncrona mediante el Webhook de Mercado Pago (`handleWebhook`).
*   Al validarse un pago aprobado (`approved`) y verificar la seguridad de la tarifa, el servidor ejecuta la actualización en PostgreSQL:
    *   Establece `subscription_tier` a `'advanced'` o `'basic'`.
    *   Fija `subscription_status` a `'active'`.
    *   Resetea todos los consumos a cero (`0`).
    *   Actualiza la fecha de caducidad en formato UTC: `subscription_expires_at = NOW() + INTERVAL '4 months'` (ó 2 meses).

### Fase 2.3.1: Exclusividad Transaccional de Mercado Pago (Cero Canales Manuales de WhatsApp)
*   **Automatización Total y Cero WhatsApp:** Se erradicó al 100% cualquier flujo de pago manual por WhatsApp, transferencias a cuentas personales o comprobantes por chat. Toda transacción se canaliza exclusivamente mediante la pasarela segura de Mercado Pago Perú con confirmación asíncrona por webhook.
*   **Transparencia de Tarifas:** Precios fijos en Soles (PEN) sin cobros recurrentes sorpresivos ni renovaciones automáticas (modalidad pago único por 60 o 120 días).
*   **Activación y Consistencia Interactiva en el Panel de Gestión (`admin.js`)**: El administrador puede auditar el registro de cualquier estudiante desde el Panel de Gestión. El sistema automatiza y restringe los valores en el cliente en tiempo real:
*   Si selecciona `basic`, el estado cambia a `active` y se calcula la fecha actual + 2 meses.
*   Si selecciona `advanced`, el estado cambia a `active` y se calcula la fecha actual + 4 meses.
*   Si selecciona `free`, el estado cambia a `pending`/`expired` y se limpia la fecha.
*   Si el estado se cambia manualmente a `pending` o `expired`, el tier se degrada automáticamente a `free` y la fecha de expiración se borra.
*   **Reglas de Validación y Fidelización en Backend (`adminService.js`)**: El backend actúa como una red de seguridad atómica para garantizar que no existan combinaciones inconsistentes en base de datos. Cuando se activa el estado a `'active'` de manera manual en el panel, el backend automáticamente:
    *   Fuerza los tiers y estados a ser consistentes (no permite planes premium en estado `pending`).
    *   Autocalcula la expiración del plan si no fue provista (+2 meses para basic, +4 meses para advanced).
    *   Resetea todos los contadores de consumo diario y mensual a cero (`usageCount = 0`, `dailyAiUsage = 0`, etc.) simulando exactamente el webhook de Mercado Pago para inicializar el pool limpio.

### Fase 2.4: Retorno al Cliente y Sincronización
*   El usuario es redirigido de regreso a la aplicación a la URL `/?payment=success`.
*   El frontend intercepta este parámetro, refresca el token JWT del usuario (`sessionManager.refreshUser()`) y dispara una confirmación visual (SweetAlert) actualizando los límites de inmediato sin requerir re-autenticación.

### Fase 2.5: Control de Expiración
*   Si la fecha actual supera el valor de `subscription_expires_at`, el middleware reduce de inmediato el nivel a `subscription_tier: 'free'` y actualiza el status a `'expired'`.
*   Como beneficio por haber sido cliente, se le otorgan **10 nuevas vidas** de prueba y se resetea la fecha de renovación gratuita.

---

## 🛠️ 3. Módulos y APIs del Backend

### 3.1 Módulo: El Simulador (Training Service)
*   **Usuarios Premium:** Las cuotas diarias de exámenes se descuentan únicamente al **culminar y enviar** el examen (`submitScore`).
*   **Usuarios Free:** Consumen vidas de prueba al **iniciar** la Ronda 1.
*   **Banco 100% Oficial:** Todas las preguntas provienen de bancos oficiales reales auditados en base de datos. Se eliminó la generación sintética de preguntas por RAG.

### 3.2 Módulo: Tutor IA (Quiz Tutor & Repaso Tutor)
*   **Control Unificado de Consumos (`checkLimitsMiddleware`)**:
    *   **Usuarios Basic Activos**: Tienen asignado un límite de **50 mensajes/día** (`daily_ai_usage`). No utilizan RAG (`useRag = false`) en ninguna circunstancia.
    *   **Usuarios Advanced Activos**: Tienen asignado un límite de **100 mensajes/día** (`daily_ai_usage`) con **hasta 25 consultas RAG/día** (`daily_rag_usage`). Si agotan las 25 consultas RAG, el sistema realiza automáticamente un fallback a IA Estándar (generativo experto sin RAG) consumiendo de la cuota diaria estándar hasta los 100 mensajes.
    *   **Usuarios Free / Pending**: Consumen **1 vida de prueba** (`usage_count`) por cada consulta enviada al Quiz Tutor o Repaso Tutor, hasta agotar su pool de 10 vidas (`max_free_limit`). NUNCA utilizan RAG (`useRag = false`).
    *   **Asistente Guía (Chat General)**: Es 100% estático y efímero para todos los usuarios. Latencia de 0ms, 0 consumo de vidas o cuotas diarias.

### 3.3 Módulo: Diagnóstico Clínico (Analytics)
*   Permite a los usuarios Advanced realizar una correlación estadística de sus fallas mediante `POST /api/analytics/diagnostic`. Consume de la cuota diaria del chat.

### 3.4 Módulo: Tarjetas de Repaso y Flashcards (deckController.js / deckService.js)
*   **Creación Manual y Longitudes de Texto**:
    *   **Texto Puro (Basic y Advanced)**: Permite hasta **1,000 caracteres** por cara (frente y dorso), ofreciendo amplitud para fórmulas, listas y explicaciones pedagógicas o médicas.
*   **Políticas de Imágenes en Flashcards**:
    *   **Carga de Imágenes (`/api/cards/upload-image`)**: Exclusivo de planes `advanced` y `admin`. Usuarios `free` o `basic` que intenten subir imágenes reciben respuesta `403 Forbidden` (`paywall: true`) e intercepción visual inmediata con la modal Paywall.
*   **Carga Masiva vía Excel (`batch_import`)**:
    *   **Free**: 0 archivos/día (bloqueado para mitigar abusos de bots/scripts).
    *   **Basic**: Hasta 3 archivos Excel por día (hasta 100 tarjetas por archivo, texto puro de hasta 1,000 caracteres por cara).
    *   **Advanced**: Hasta 10 archivos Excel por día (hasta 100 tarjetas por archivo).
*   **Generación Automatizada de Flashcards con IA y Audio TTS (Retirados)**:
    *   La generación masiva automatizada con IA en la web y la síntesis neural de audio TTS fueron erradicadas para optimizar el rendimiento y centrarse en el entrenamiento riguroso de Educación y Salud.
*   **Clonación y Mazos de Comunidad (Actualizado 29 Nov 2026)**:
    *   **Publicación Exclusiva Admin (`role === 'admin'`)**: Solo los administradores pueden publicar o privatizar mazos en Comunidad (`PUT /api/decks/:deckId/visibility` protegido con `adminOnly` + validación en controlador y servicio; intentos no-admin en creación/edición/publicación reciben `403 ADMIN_ONLY_PUBLISH`).
    *   **Anti-Duplicados Estricto (`409 ALREADY_CLONED`)**: Ningún usuario puede clonar el mismo mazo origen más de una vez (rastreado por `decks.cloned_from_id` UUID con índice único parcial `idx_decks_user_cloned_from_unique`, inmune a renombrado y concurrencia).
    *   **Tope Diario Universal de 5 Clonaciones/Día (`429 DAILY_CLONE_LIMIT_REACHED`, `limit: 5`)**: Todos los usuarios no-admin (`free`, `basic`, `advanced`) tienen un límite de **5 clonaciones por día calendario (`America/Lima`)**, controlado atómicamente mediante `users.daily_clone_usage` y bloqueo de fila `SELECT ... FOR UPDATE` (exento únicamente `role === 'admin'`; inmune a eliminación de mazos).
    *   **Consumo de Crédito en Plan Free (`403 FREE_LIVES_EXHAUSTED`, `paywall: true`)**: Los usuarios en plan Free consumen exactamente **1 vida/crédito** (`usage_count`) al clonar exitosamente un mazo comunitario. Si tienen 0 vidas disponibles, el sistema responde `403` con `paywall: true` sin crear el mazo. Errores `404`/`409`/`429` nunca descuentan créditos.
    *   Reutilización atómica de referencias de imágenes en GCS sin duplicación de almacenamiento.

---

## 🗄️ 4. Estructura de Base de Datos y Metadata

| Campo DB (`users`) | Tipo de Datos | Propósito Técnico |
| :--- | :--- | :--- |
| `subscription_tier` | `VARCHAR` | Nivel de plan activo (`'free'`, `'basic'`, `'advanced'`). |
| `subscription_status` | `VARCHAR` | Estado de la suscripción (`'pending'`, `'active'`, `'expired'`). |
| `subscription_expires_at`| `TIMESTAMP` | Fecha de expiración en tiempo UTC. |
| `daily_ai_usage` | `INTEGER` | Mensajes diarios estándar sin RAG (normal, flashcard_tutor). |
| `daily_rag_usage` | `INTEGER` | Consultas RAG especializadas (salud, educación, quiz_tutor). Límite de 25/día para Advanced, fallback a daily_ai_usage si se agota. |
| `daily_simulator_usage` | `INTEGER` | Simulacros finalizados en el día actual. |
| `daily_clone_usage` | `INTEGER` | Clonaciones de mazos comunitarios realizadas en el día calendario actual (`America/Lima`, tope 5/día para no-admin). |
| `monthly_flashcards_usage`| `INTEGER` | Intentos mensuales de generación de flashcards. |
| `last_usage_reset` | `TIMESTAMP` | Última fecha en que se reiniciaron los contadores diarios. |

---

## 🏗️ 5. Unificación Arquitectónica de Límites (limits.js)

Para evitar duplicar constantes en el frontend y backend:
1.  **limits.js (Fuente Única de Verdad):** Centraliza las cuotas en [limits.js](file:///c:/Users/ricar/Downloads/PROYECTOS/hubacademia/src/infrastructure/config/limits.js).
2.  **Inyección en Perfil (`getMe`):** El endpoint `/api/auth/me` inyecta dinámicamente la configuración `limits` del plan.
3.  **Cliente Sync:** El validador en el cliente `validateFreemiumAction()` de [uiManager.js](file:///c:/Users/ricar/Downloads/PROYECTOS/hubacademia/src/presentation/public/js/ui/uiManager.js) resuelve el límite dinámicamente, garantizando un mantenimiento centralizado.

### 5.1 Renovación Mensual de Vidas Free (Fuente Única de Verdad)
La lógica de renovación de vidas para usuarios Free/Pending está centralizada en:
*   **`FREE_PLAN_CONFIG`** en [limits.js](file:///c:/Users/ricar/Downloads/PROYECTOS/hubacademia/src/infrastructure/config/limits.js) (`RENEWAL_INTERVAL_DAYS: 30`, `MAX_LIVES: 10`).
*   **`UsageService.renewFreeLivesIfNeeded(userId)`** en [usageService.js](file:///c:/Users/ricar/Downloads/PROYECTOS/hubacademia/src/domain/services/usageService.js) (Capa de Dominio), con alias retrocompatible `renewWeeklyLivesIfNeeded(userId)`.
*   Este método delega el acceso SQL a `UserRepository.renewFreeLivesIfNeeded()`, que ejecuta un `UPDATE` atómico en PostgreSQL: resetea `usage_count = 0`, estandariza `max_free_limit = 10` y actualiza `last_free_renewal = CURRENT_TIMESTAMP` si han pasado 30+ días calendario (`INTERVAL '30 days'`).
*   Es invocado por:
    *   `authService.getUserWithStatus()` — cuando el frontend solicita datos del usuario vía `GET /api/auth/me`.
    *   `checkLimitsMiddleware.js` — cuando el usuario accede a cualquier endpoint protegido de IA.
*   Garantiza coherencia total y elimina la duplicación previa de código SQL entre controladores y middlewares.

### 5.2 Repositorios de Pagos, Cuotas y Preferencias (Desacoplamiento Fase 2 - Noviembre 2026)
*   **`PaymentRepository`** (`src/domain/repositories/paymentRepository.js`): Centraliza el ledger idempotente de `payment_events` (`recordEventIfNew`, `markEventProcessed`, `markEventFailed`), la activación/upgrade de suscripciones (`upgradeUserPlanByWebhook`) y el flujo transaccional completo (`processApprovedWebhook`). `paymentController.js` delega completamente el procesamiento del webhook aprobado a `paymentRepository.processApprovedWebhook` sin importar `db`.
*   **`UserRepository` / `UsageService`**: Incorporan `findLimitsProfileById(userId)`, `expireSubscription(userId)`, `resetDailyUsage(userId, fields)`, `resetMonthlyFlashcards(userId, currentMonth)` e `incrementUsageColumn(userId, columnName, amount)` para erradicar el SQL crudo de `src/application/` (`checkLimitsMiddleware.js`, `diagnosticController.js`, `chatController.js` y `deckController.js`).
*   **`UserPreferencesRepository`** (`src/domain/repositories/userPreferencesRepository.js`): Encapsula las lecturas (`findByUserAndDomain`) y escrituras (`upsert`) sobre `user_simulator_preferences` consumidas por `UserPreferencesService`.

---

## 🖥️ 6. UI/UX del Sistema de Suscripciones y Precios (Web y Móvil)

### 6.1 Página y Pantalla de Perfil (`profile.html` / `profile.tsx`)
*   **Badge Dinámico**: Muestra el nivel oficial del usuario (*Plan Gratuito*, *Plan Basic*, *Plan Advanced* o *Administrador Global*).
*   **Gestión de Usuario y Edición de Nombre**: Modal interactivo para actualizar el nombre de perfil con validación de longitud mínima (vía `PUT /api/auth/profile`).
*   **Cuadrícula de Consumos y Cuotas**: Dibuja barras de progreso del consumo diario/mensual real frente al límite inyectado por el backend (`daily_simulator_usage`, `daily_ai_usage`, `daily_rag_usage` y `lives_remaining`).
*   **Flujo de Eliminación de Cuenta ("Account Deletion")**: Requisito obligatorio de Google Play Store implementado tanto en la web como en las aplicaciones móviles (`DELETE /api/auth/account`), con confirmación textual estricta ("ELIMINAR") y purga en cascada en base de datos.

### 6.2 Pantalla de Pricing e Upgrades (`pricing.html` / `pricing.tsx`)
*   **Diseño Glassmorphic Cyber-Minimalist**: Tarjetas translúcidas oscuras con desenfoque de fondo, degradados dorados/esmeralda y tipografía de alto contraste.
*   **Selector de Planes**:
    *   **Plan Básico (S/ 9.90 por 2 Meses)**: 15 simulacros diarios, 50 consultas diarias de IA estándar, flashcards manuales ilimitadas.
    *   **Plan Avanzado (S/ 24.90 por 4 Meses)**: 50 simulacros diarios, 100 consultas diarias de IA con 25 RAG semánticos, flashcards ilustradas con imágenes y carga masiva extendida (10 archivos/día).
*   **Pasarelas de Pago Multi-Método**:
    *   **Yape / Plin QR**: Datos oficiales de cuenta (Ricardo M. / +51 980844817) y botón con mensaje pre-llenado para WhatsApp con correo registrado.
    *   **Mercado Pago (Tarjeta de Crédito / Débito)**: Integración segura mediante `paymentService.createOrder()` y navegación web in-app (`WebBrowser.openBrowserAsync`).
*   **Flujo de Upgrades Activos**: Resalta el plan actual, desactiva planes inferiores y permite mejoras inmediatas a tiers superiores.

---

## 📱 7. Requisitos de Cumplimiento para Google Play Store y App Store

Las aplicaciones móviles (`HubDocenteApp` y `HubSaludApp`) integran todas las directivas de seguridad y privacidad exigidas para despliegue en tiendas oficiales:
1.  **Políticas de Privacidad (`/privacy-policy`)**: Detalla el tratamiento de datos mediante Google OAuth SSO, almacenamiento de tokens JWT, cifrado TLS 1.3, RLS en PostgreSQL, no comercialización de información personal y uso confidencial de Vertex AI sin re-entrenamiento público.
2.  **Términos y Condiciones (`/terms-and-conditions`)**: Define claramente el alcance pedagógico y clínico de los simuladores, las duraciones de los planes a plazo fijo (sin renovaciones sorpresa automáticas) y los canales de soporte autorizados.
3.  **Mecanismo de Eliminación de Cuenta en la App**: Accesible directamente desde `profile.tsx` para permitir que cualquier usuario ejerza su derecho de supresión de datos en cualquier momento.

---

## 🛡️ 8. Arquitectura Unificada de Paywall y Control por Tier (`uiManager.js`)

Se ha consolidado el control de accesos y modales Paywall mediante `uiManager.js` para evitar duplicación de código y garantizar mensajes dinámicos acordes al plan activo del usuario:

* **Usuarios con Plan Básico (`subscription_tier === 'basic'`)**:
  * **Tutor IA (Chat)**: No utilizan el sistema de vidas. Disponen de **50 mensajes/día** (`daily_ai_usage`).
  * **Al Alcanzar Límite**: `uiManager.showPaywallModal(null, 'chat_standard')` despliega el modal interactivo proponiendo la mejora al **Plan Avanzado** (*"Mejorar a Avanzado"*), destacando el acceso a 100 mensajes diarios y RAG semántico.
  * **Flashcards Multimedia**: Intentos de subir imágenes a tarjetas despliegan el Paywall proponiendo upgrade a Avanzado sin interrumpir la sesión activa.

* **Usuarios con Plan Avanzado (`subscription_tier === 'advanced'`)**:
  * **Tutor IA (Chat)**: Disponen de **100 mensajes/día** con hasta **25 consultas RAG/día** (con fallback generativo experto automático tras 25 RAGs).
  * **Al Alcanzar Límite (100/100)**: Se muestra el modal de reconocimiento (*"¡Meta Diaria Alcanzada! 🏆"*), invitando a continuar al día siguiente sin mensajes confusos de renovar suscripción.

* **Usuarios Plan Gratuito / Pending (`subscription_tier === 'free'` o estado `pending` / `expired`)**:
  * **Pool de Vidas**: Operan con **10 vidas de prueba** (`usage_count`) que se descuentan al iniciar repasos, simulacros o enviar mensajes al Tutor IA.
  * **Regla de la Última Vida (Vida 10 de 10)**:
    * **Uso Ininterrumpido**: Cuando el usuario tiene 1 vida restante (`usageCount === 9`, `maxFreeLimit === 10`), el sistema le permite iniciar su sesión de estudio de flashcards o consultar al Tutor IA sin ninguna interrupción.
    * **Prevención de Popups Prematuros en Toast**: `showLifeDecrementToast` emite una notificación de advertencia informativa (*"Has consumido tu última vida de prueba mensual. Te quedan 0 vidas."*) y **nunca** programa `showPaywallModal()` en temporizadores asíncronos (`setTimeout`).
    * **Experiencia en Tutores IA (Quiz Tutor y Repaso Flashcard Tutor)**: Al recibir la respuesta del modelo de la última vida, el mensaje se añade al chat y el usuario puede leerlo con total tranquilidad. El modal Paywall **no** cubre la pantalla tras responder.
    * **Bloqueo Proactivo y Justo**: El modal Paywall solo se dispara cuando el usuario se encuentra **realmente en 0 vidas** e intenta iniciar una **nueva** acción que requiera vidas (abrir un nuevo mazo de repaso, iniciar otro simulacro o enviar un nuevo mensaje en el chat del tutor).
    * **Coerción Numérica Estricta**: Todas las comparaciones (`usage >= limit`) se ejecutan obligatoriamente mediante `Number()`, evitando trampas de coerción en JavaScript (donde el string `'9' >= '10'` evalúa a `true`).

---
*Última actualización de la documentación consolidada: 3 de diciembre de 2026 (Actualización de controladores activos tras extracción de `diagnosticController.js`, eliminación de `/api/usage/verify`, retiro de `dailyArenaUsage` y consolidación del esquema de 13 tablas).*
