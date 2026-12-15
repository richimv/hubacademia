# 📊 SISTEMA DE MONETIZACIÓN, LÍMITES Y SUSCRIPCIONES (Documento Consolidado)

Este documento centraliza toda la arquitectura de monetización, el modelo de suscripciones, las cuotas de control de consumo de IA y las interfaces visuales (UI/UX) integradas en HubAcademia. Sirve como la única fuente de verdad técnica para los desarrollos en estas áreas.

---

## 🏗️ 1. Estructura Matemática de Suscripciones (Planes y Tokens)

| Característica | **Plan Básico (Basic)** | **Plan Avanzado (Advanced)** | **Prueba Gratuita (Free)** |
| :--- | :--- | :--- | :--- |
| **Costo / Duración** | S/ 9.90 (2 Meses) | S/ 24.90 (4 Meses) | Gratuito |
| **Tutor IA (Chat)** | Estándar (50 msg/día, Sin RAG) | Inteligente con RAG / Razonamiento (100 msg/día) | Estándar (Sin RAG; consume de los **10 créditos mensuales**) |
| **Consultas RAG** | No Incluido (0 msg/día) | Incluido (Hasta 25 msg RAG/Día, degradable a estándar) | No Incluido (Bloqueado) |
| **Flashcards (Manuales)** | Ilimitadas (Texto puro hasta 1,000 caracteres por cara) | Personalizadas con Imágenes (1,000 chars texto por cara) | Estudio de mazos y repaso básico (consume de los **10 créditos mensuales**) |
| **Carga Masiva Excel** | 3 archivos/día (Hasta 100 tarjetas/archivo, texto puro) | 10 archivos/día (Hasta 100 tarjetas/archivo) | Bloqueado con Paywall (`403 PREMIUM_ONLY_FEATURE`) |
| **Imágenes en Flashcards**| No Incluido (Paywall) | Exclusivo (Subida y visualización de imágenes en GCS) | No Incluido (Paywall) |
| **Generación IA y Audio TTS** | Retirado definitivamente | Retirado definitivamente | Retirado definitivamente |
| **Clonación de Mazos** | Máx **5 clones/día** (`America/Lima`), sin consumo de créditos, anti-duplicado por mazo origen | Máx **5 clones/día** (`America/Lima`), sin consumo de créditos, anti-duplicado por mazo origen | **Consume 1 crédito mensual** por clon + Máx **5 clones/día** (`America/Lima`), anti-duplicado por mazo origen |
| **Simulador de Exámenes** | **CAP 15/Día** (Rápido 10q, Estudio 20q y Real 60q/100q + historial en nube) | **CAP 50/Día** (Rápido 10q, Estudio 20q y Real 60q/100q + historial en nube) | **Hasta 5 simulacros rápidos/día (10 preg.)** vía `daily_simulator_usage` (**NO consume los 10 créditos mensuales**); resultados solo de la sesión actual (**0 escrituras en historial BD**). Modos Estudio (20q) y Real bloqueados (`403 PREMIUM_ONLY_MODE`). |
| **Diagnóstico Cognitivo** | Heurístico estadístico (0 tokens IA, con historial guardado) | Diagnóstico IA avanzado con Vertex AI (1 cuota diaria) | **Bloqueado (`403 PREMIUM_ONLY_FEATURE`)** — requiere pase activo con historial guardado (no consume créditos mensuales) |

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

### Fase 2.2: Modelo Freemium Dual (5 Simulacros Rápidos/Día + 10 Créditos Mensuales)
*   El usuario gratuito registrado (`free` / `pending` / `expired` con correo confirmado) dispone de **dos cuotas separadas**:
    1. **Simulacros Rápidos (10 preguntas):** Hasta **5 por día** (`daily_simulator_usage`, reseteo diario `America/Lima`). **Nunca** descuenta `usage_count`. El resultado se califica y muestra solo para la sesión actual (`persisted: false`, `historyLocked: true`), con **0 escrituras** en `quiz_history` y `user_question_history` (el resumen de última sesión y anti-repetición de hasta 120 IDs se mantienen localmente en `localStorage`). Al llegar a 5/5 responde `403 DAILY_SIMULATOR_LIMIT_REACHED`.
    2. **Créditos Mensuales de Prueba (`usage_count` / `max_free_limit = 10`, renovados cada 30 días):** Exclusivos para probar **Tutor IA** (`quiz_tutor` / `flashcard_tutor`, sin RAG) y **Flashcards / clonación** (máx. 5 clones/día, 0 importaciones Excel). Al agotarse, el modal paywall centralizado (`uiManager.showPaywallModal(null, 'free_lives')`) bloquea nuevas acciones de IA/Flashcards sin impedir los simulacros rápidos gratuitos.
*   **Modos y Analítica Bloqueados para Free:** Modo Estudio (20 preguntas), Simulacro Real (60q docente / 100q salud), persistencia de historial/evolución (`historyLocked: true`) y Diagnóstico Cognitivo (`403 PREMIUM_ONLY_FEATURE`) requieren un pase activo (`basic` o `advanced`).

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

### 3.1 Módulo: El Simulador (Training Service — `docenteController.js`, `medicoController.js`, `quizSessionControllerSupport.js`)
*   **Usuarios Premium (`basic` / `advanced` activos):** Acceso completo a Rápido (10q), Estudio (20q) y Simulacro Real (60q/100q). Las cuotas diarias (15/día Básico, 50/día Avanzado) se descuentan únicamente al **culminar y enviar** el examen (`submitScore`, retornando `persisted: true`), persistiendo historial en `quiz_history` y anti-repetición en `user_question_history`.
*   **Usuarios Free Registrados (`!isPremium`):**
    *   `POST /start`: Solo permite simulacro rápido (`limit <= 10`, `mode` distinto de `'study'`/`'real'`, `round <= 2`). Intentos de Modo Estudio, Simulacro Real, `limit > 10` o `round > 2` retornan `403` `{ reason: 'PREMIUM_ONLY_MODE', code: 'PREMIUM_ONLY_MODE', premiumLock: true, paywall: true }`.
    *   Cuota diaria independiente: `checkLimitsMiddleware` y `validateSimulatorStartAccess` validan `daily_simulator_usage < 5` (nunca consumen `usage_count`). Al iniciar ronda 1 se incrementa `daily_simulator_usage` (+1) y se retorna `{ isPremium: false, ephemeral: true, dailySimulatorLimit: 5 }`. Al llegar al tope responde `403 DAILY_SIMULATOR_LIMIT_REACHED` (`limit: 5`, `paywall: true`).
    *   `POST /submit`: Califica el lote (incluyendo cierre de sesión segura `markSubmitted(sessionId, null)` si está activa), **NO** invoca `submitQuizResult` (0 escrituras en BD) y retorna `{ success: true, persisted: false, historyLocked: true, message: 'Resultado calculado para esta sesión.', attemptId: null, flashcardsCreated: 0, score, totalQuestions }`.
    *   `GET /stats` y `GET /evolution`: Para Free autenticado omiten consultas sobre `quiz_history` y retornan `200 OK` con `{ historyLocked: true, isPremium: false, ... }` (KPIs en cero, series vacías y `mineduEvaluation: null` en docente). Las vistas previas de visitantes anónimos (`!req.user`) se conservan intactas.
*   **Banco 100% Oficial:** Todas las preguntas provienen de bancos oficiales reales auditados en base de datos. Se eliminó la generación sintética de preguntas por RAG y sus ramas de error muertas (`AI_REPLENISHMENT_FAILED`, `AI_GENERATION_EMPTY`, `BANK_EXHAUSTED_AND_IA_FAILED`).

### 3.2 Módulo: Tutor IA (Quiz Tutor & Repaso Tutor)
*   **Control Unificado de Consumos (`checkLimitsMiddleware`)**:
    *   **Usuarios Basic Activos**: Tienen asignado un límite de **50 mensajes/día** (`daily_ai_usage`). No utilizan RAG (`useRag = false`) en ninguna circunstancia.
    *   **Usuarios Advanced Activos**: Tienen asignado un límite de **100 mensajes/día** (`daily_ai_usage`) con **hasta 25 consultas RAG/día** (`daily_rag_usage`). Si agotan las 25 consultas RAG, el sistema realiza automáticamente un fallback a IA Estándar (generativo experto sin RAG) consumiendo de la cuota diaria estándar hasta los 100 mensajes.
    *   **Usuarios Free / Pending**: Consumen **1 crédito mensual** (`usage_count`) por cada consulta enviada al Quiz Tutor o Repaso Tutor, hasta agotar su pool de 10 créditos (`max_free_limit`, renovable cada 30 días). NUNCA utilizan RAG (`useRag = false`).
    *   **Asistente Guía (Hubi / Chat General)**: 0 consumo de créditos ni de cuotas diarias para todos los planes.

### 3.3 Módulo: Diagnóstico Cognitivo (`POST /api/analytics/diagnostic`)
*   **Usuarios Free / Pending / Expired**: Bloqueado en `checkLimitsMiddleware` con `403` `{ reason: 'PREMIUM_ONLY_FEATURE', code: 'PREMIUM_ONLY_FEATURE', paywall: true }` sin consumir créditos mensuales ni ejecutar heurísticas sin historial.
*   **Plan Básico Activo**: Diagnóstico heurístico estadístico (`fallbackToStatic = true`, 0 costo de `daily_ai_usage`).
*   **Plan Avanzado / Admin Activo**: Diagnóstico IA profundo con Vertex AI (consume 1 cuota de `daily_ai_usage`; Admin exento; fallback automático a heurístico al agotar cuota diaria).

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
| `daily_simulator_usage` | `INTEGER` | Simulacros consumidos en el día calendario actual (`America/Lima`): al iniciar ronda 1 en Free (tope 5/día, sin persistencia) y al culminar en Básico (15/día) / Avanzado (50/día). |
| `daily_clone_usage` | `INTEGER` | Clonaciones de mazos comunitarios realizadas en el día calendario actual (`America/Lima`, tope 5/día para no-admin). |
| `monthly_flashcards_usage`| `INTEGER` | Intentos mensuales de generación de flashcards. |
| `last_usage_reset` | `TIMESTAMP` | Última fecha en que se reiniciaron los contadores diarios. |

---

## 🏗️ 5. Unificación Arquitectónica de Límites (limits.js)

Para evitar duplicar constantes en el frontend y backend:
1.  **limits.js (Fuente Única de Verdad):** Centraliza las cuotas en [limits.js](file:///c:/Users/ricar/Downloads/PROYECTOS/hubacademia/src/infrastructure/config/limits.js).
2.  **Inyección en Perfil (`getMe`):** El endpoint `/api/auth/me` inyecta dinámicamente la configuración `limits` del plan.
3.  **Cliente Sync:** El validador en el cliente `validateFreemiumAction()` de [uiManager.js](file:///c:/Users/ricar/Downloads/PROYECTOS/hubacademia/src/presentation/public/js/ui/uiManager.js) resuelve el límite dinámicamente, garantizando un mantenimiento centralizado.

### 5.1 Renovación Mensual de Créditos Free y Tope Diario de Simulacros (Fuente Única de Verdad)
La configuración del plan gratuito está centralizada en:
*   **`FREE_PLAN_CONFIG`** en [limits.js](file:///c:/Users/ricar/Downloads/PROYECTOS/hubacademia/src/infrastructure/config/limits.js) (`RENEWAL_INTERVAL_DAYS: 30`, `MAX_LIVES: 10`, `DAILY_QUICK_SIMULATORS: 5`, `MAX_QUICK_QUESTIONS: 10`) y `LIMITS.free.simulator = 5`.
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
*   **Cuadrícula de Consumos y Cuotas**: Dibuja barras de progreso del consumo diario/mensual real frente al límite inyectado por el backend. En **Plan Gratuito** muestra exactamente dos tarjetas concisas: **Simulacros rápidos hoy (`X / 5`, sin historial guardado)** y **Créditos IA y Flashcards (`X / 10` mensuales)**; en Básico/Avanzado muestra las cuotas diarias de Tutor IA, Simulacros y (en Avanzado) RAG y Flashcards.
*   **Flujo de Eliminación de Cuenta ("Account Deletion")**: Requisito obligatorio de Google Play Store implementado tanto en la web como en las aplicaciones móviles (`DELETE /api/auth/delete-account`), con confirmación textual estricta ("ELIMINAR") y purga en cascada en base de datos.

### 6.2 Pantalla de Pricing e Upgrades (`pricing.html` / `pricing.tsx`)
*   **Selector de Planes**:
    *   **Gratuito (S/ 0)**: Hasta 5 simulacros rápidos (10 preg.) al día sin historial, 10 créditos/mes para probar Tutor IA y Flashcards, acceso al Boletín IA y resultados visibles al terminar cada sesión.
    *   **Pase Básico (S/ 9.90 · 2 meses, pago único)**: Modo Estudio (20q) y Simulacro Real (hasta 15/día), historial y evolución guardados en la nube, 50 consultas diarias al Tutor IA estándar, flashcards, notas y 3 importaciones Excel/día.
    *   **Pase Avanzado (S/ 24.90 · 4 meses, pago único)**: Modo Estudio (20q) y Simulacro Real (hasta 50/día), historial, evolución y Diagnóstico IA incluidos, 100 consultas diarias al Tutor IA (25 con RAG), flashcards con imágenes y 10 importaciones Excel/día.
*   **Pasarela de Pago Exclusiva**: Pago único en soles (PEN) mediante **Mercado Pago** (`paymentController.js`, sin renovación automática ni flujos manuales por WhatsApp).
*   **Flujo de Upgrades Activos**: Resalta el plan actual, desactiva planes inferiores y permite mejoras inmediatas a tiers superiores.

---

## 📱 7. Requisitos de Cumplimiento para Google Play Store y App Store

Las aplicaciones móviles (`HubDocenteApp` y `HubSaludApp`) integran todas las directivas de seguridad y privacidad exigidas para despliegue en tiendas oficiales:
1.  **Políticas de Privacidad (`/privacy-policy`)**: Detalla el tratamiento de datos mediante Google OAuth SSO, almacenamiento de tokens JWT, cifrado TLS 1.3, RLS en PostgreSQL, no comercialización de información personal y uso confidencial de Vertex AI sin re-entrenamiento público.
2.  **Términos y Condiciones (`/terms-and-conditions`)**: Define claramente el alcance pedagógico y clínico de los simuladores, las duraciones de los planes a plazo fijo (sin renovaciones sorpresa automáticas) y los canales de soporte autorizados.
3.  **Mecanismo de Eliminación de Cuenta en la App**: Accesible directamente desde `profile.tsx` para permitir que cualquier usuario ejerza su derecho de supresión de datos en cualquier momento.

---

## 🛡️ 8. Arquitectura Unificada de Paywall y Control por Tier (`uiManager.js`)

Se consolidó el control de accesos y modales Paywall en una única fuente de verdad (`uiManager._resolvePaywallConfig(reason, effectiveTier, customMsg)` y `uiManager.showPaywallModal(customMsg, reason)`), eliminando modales inline duplicados y copias redundantes en `simulator-dash.js` y `quiz.js`:

* **Claves de Motivo Centralizadas (`reason`)**:
  * `simulator_daily`: Tope diario de simulacros alcanzado (5/día en Free, 15/día en Básico con CTA a Avanzado, 50/día en Avanzado con cierre informativo sin upsell).
  * `simulator_mode`: Modo Estudio (20q) y Simulacro Real (60q/100q) exclusivos de pase activo.
  * `history_locked`: Guardado de puntajes, historial y curvas de evolución en la nube (invocado desde `#free-history-locked-panel`).
  * `diagnostic_locked`: Diagnóstico cognitivo IA requiere pase activo con historial guardado (o mejora a Avanzado para usuarios Básico).
  * `free_lives` / `credits`: 10 créditos mensuales de Tutor IA y Flashcards agotados (renovables cada 30 días).
  * `chat_standard`, `chat_rag`, `flashcards_image`, `batch_import`, `daily_limit`: Manejo diferenciado y no redundante por tier efectivo (`free`, `basic`, `advanced`, `admin`). Cuentas `pending`/`expired` resuelven siempre al copy de `free`.

* **Validación Cliente (`validateFreemiumAction`) y Barra Superior (`injectFreemiumStatusBar`)**:
  * Para Free, `validateFreemiumAction('simulator')` valida `daily_simulator_usage < 5` (independiente de `usage_count`), `diagnostic` bloquea con `'diagnostic_locked'`, y `chat_standard` / `flashcards` / `clone` validan `usage_count < 10` (`'free_lives'`).
  * `networkService.js` no descuenta optimistamente `usage_count` en llamadas a `/start` ni `/diagnostic` (solo en Tutor IA y Flashcards).
  * La barra superior de cuentas Free muestra ambos contadores en una sola línea: `Simulacros rápidos: X/5 hoy` (`#free-sim-usage-count`) y `IA y Flashcards X/10` (`#free-usage-count`) junto al enlace `/pricing`.
  * **Cierre Seguro y Accesible de Modales (`closeWelcomeModal`, `closePaywallModal`, `hideAuthPromptModal`)**: Todos los modales inyectados por `uiManager.js` (incluida la modal de renovación mensual `#welcome-freemium-modal`) disponen de botón `×`, cierre por fondo (backdrop) y tecla `Escape` (con limpieza de listener `_unbindModalEscape`), y remueven explícitamente las clases `.active`/`.visible`/`.open` (más `modal.remove()` en el modal de renovación) para evitar cualquier bloqueo con las reglas `display: flex !important` de `modal.css`.
  * **Regla de la Última Vida (Crédito 10 de 10)**: Al consumir el último crédito de Tutor IA o Flashcards, el usuario termina de leer la respuesta sin interrupciones (`showLifeDecrementToast` nunca abre el paywall con `setTimeout`); el paywall se muestra únicamente al intentar una **nueva** acción con 0 créditos. Todas las comparaciones usan coerción estricta `Number()`.

---
*Última actualización de la documentación consolidada: 14 de diciembre de 2026 (Modelo Freemium Dual: 5 simulacros rápidos 10q/día sin persistencia BD + 10 créditos mensuales exclusivos para Tutor IA y Flashcards + bloqueo de Estudio/Real/Diagnóstico en Free + modales paywall centralizados en `uiManager.js`).*
