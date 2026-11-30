# 🧠 Especificación Maestra de Arquitectura y Mapeo: Módulo Repaso / Flashcards (Web ↔ App Móvil)

> **Documento de Verdad y Coherencia de Negocio (Single Source of Truth)**  
> **Ámbito:** Plataforma Web (`hubacademia`) ↔ Aplicación Celular (`HubRepasoApp`)  
> **Fecha de Sincronización:** Agosto 2026  
> **Regla de Oro:** Cero invención. Todo componente, endpoint, entidad y flujo móvil debe ser un reflejo exacto y adaptado de las capacidades reales existentes en el sistema web.

---

## 1. 🏛️ Estructura de las 4 Capas (Clean Architecture)

```
========================================================================================================
CAPA                   WEB (hubacademia)                                  APP (HubRepasoApp)
========================================================================================================
1. PRESENTATION        • repaso.html / repaso.js (Dashboard & Decks)      • app/(tabs)/home.tsx (Mis Mazos / Mazos Oficiales)
                       • deck-explorer.js (Jerarquía y Árbol de Mazos)    • app/(tabs)/community.tsx (Comunidad & Filtro Áreas)
                       • flashcards.html / flashcards.js (Modo Estudio)   • app/deck/[id].tsx (Detalle, Submazos y Tarjetas)
                       • tutor-chat.js (Tutor IA Contextual Multitema)    • app/study/session.tsx (Sesión de Repaso SM-2 3D)
                       • repaso.css / flashcards.css                      • components/Flashcard3D.tsx, RatingButtons, etc.

2. APPLICATION         • deckController.js                                • application/context/AuthContext.tsx
                       • flashcardController.js                           • application/hooks/useDecks.ts
                       • checkAILimitsMiddleware.js                       • application/hooks/useStudySession.ts

3. DOMAIN              • deckService.js / flashcardService.js             • domain/types/repaso.ts
                       • flashcardRepository.js                           • domain/services/repasoService.ts
                       • Algoritmo SuperMemo-2 (SM-2 SRS)                 • domain/algorithms/sm2.ts
                       • Tutor Contextual Flashcards

4. INFRASTRUCTURE      • apiRoutes.js (/api/decks/*, /api/flashcard/*)    • infrastructure/network/NetworkService.ts
                       • Supabase Client (Tablas decks & user_flashcards) • infrastructure/storage/SecureStore.ts
                       • Google Cloud Storage (Imágenes de estudio)       • infrastructure/api/repasoApi.ts
========================================================================================================
```

---

## 2. 🗄️ Esquema de Base de Datos Real (Supabase / PostgreSQL)

### 2.1 Tabla `decks` (Gestión Jerárquica y Temática de Mazos)
```sql
CREATE TABLE public.decks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id),
    name VARCHAR(100) NOT NULL,
    category VARCHAR(50) DEFAULT 'General',    -- 'General', 'Medicina', 'Educación', 'Idiomas'
    type VARCHAR(20) DEFAULT 'USER',           -- 'SYSTEM' (Mazos Oficiales), 'USER' (Mazos Creados)
    source_module VARCHAR(50) DEFAULT 'MANUAL',-- 'MANUAL', 'AI_GENERATED', 'QUIZ_FAILURE'
    icon VARCHAR(50) DEFAULT '📚',             -- Emoji o identificador de icono
    is_public BOOLEAN DEFAULT false,           -- Visibilidad en Comunidad (solo modificable por role === 'admin')
    cloned_from_id UUID REFERENCES public.decks(id) ON DELETE SET NULL, -- Origen del mazo clonado (UNIQUE parcial por user_id)
    parent_id UUID REFERENCES public.decks(id),-- Soporte de carpetas y submazos multinivel
    saves_count INTEGER DEFAULT 0,
    likes_count INTEGER DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);
```
*(Nota: La columna legacy `description` —antes Guía de Estudio por mazo— dejó de leerse y escribirse desde el 29 de noviembre de 2026).*

### 2.2 Tabla `user_flashcards` (Tarjetas de Repaso Espaciado SM-2)
```sql
CREATE TABLE public.user_flashcards (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES public.users(id),
    deck_id UUID REFERENCES public.decks(id) ON DELETE CASCADE,
    front_content TEXT NOT NULL,              -- Pregunta / Disparador Mental (máx. 1,000 chars)
    back_content TEXT NOT NULL,               -- Respuesta / Concepto Atómico (máx. 1,000 chars)
    topic VARCHAR(100),                       -- Subtema o etiqueta clínica/pedagógica
    repetition_number INTEGER DEFAULT 0,      -- Veces repasada con éxito
    easiness_factor REAL DEFAULT 2.5,         -- Factor de facilidad SM-2 (mínimo 1.3)
    interval_days INTEGER DEFAULT 0,          -- Intervalo en días hasta el próximo repaso
    last_reviewed_at TIMESTAMP WITH TIME ZONE,
    next_review_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    image_url TEXT,                           -- Imagen en Anverso (GCS / Web)
    explanation_image_url TEXT,               -- Imagen en Reverso
    audio_url_frente TEXT,                    -- Audio TTS Neural para Anverso
    audio_url_dorso TEXT,                     -- Audio TTS Neural para Reverso
    tts_lang_frente VARCHAR(10),              -- 'es-ES', 'en-US', 'fr-FR', 'it-IT', 'de-DE'
    tts_lang_dorso VARCHAR(10),
    hide_text_frente BOOLEAN DEFAULT false,   -- Modo Listening (oculta texto hasta presionar play)
    hide_text_dorso BOOLEAN DEFAULT false,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);
```

---

## 3. 🎯 Entidades Reales y Modelos de Negocio

### 3.1 Categorías Temáticas Oficiales (`categories`) [Septiembre 2026]
Tras el desacoplamiento de la app móvil MeduCat, el módulo web Hub Academia limita sus áreas a cuatro dominios oficiales:
1. **General** (Conocimientos generales y comodín para mazos multidisciplinarios)
2. **Medicina** (Casos clínicos, diagnóstico, farmacología, salud humana)
3. **Educación** (Pedagogía CNEB, teorías de aprendizaje, didáctica docente)
4. **Idiomas** (Vocabulario, estructuras y aprendizaje lingüístico: inglés, italiano, etc.)

*(Nota: Categorías históricas como Derecho, Tecnología, Matemáticas, Historia o Ciencia se normalizan a `General` en la plataforma web).*

---

### 3.2 Clasificación de Mazos
- **Mazos Oficiales (`type === 'SYSTEM'`):** Mazos curados por la plataforma. Solo lectura para el usuario común.
- **Mis Mazos Creados (`type === 'USER'`):** Mazos personales organizables en submazos (carpetas), editables y exportables.
- **Comunidad (`is_public === true`):** Mazos compartidos por otros usuarios, clonables y filtrables por categoría.

---

### 3.3 Motor de Repetición Espaciada (Algoritmo SM-2 Adaptado)
Durante la sesión de estudio, el usuario voltea la tarjeta (Giro 3D / Flip) y califica su grado de recuerdo:

| Calificación Visual | Botón | Quality Algorítmico | Comportamiento del Algoritmo | Intervalo Inicial |
| :--- | :--- | :--- | :--- | :--- |
| 🔴 **Otra vez** | Rating 1 | `quality = 0` | Reset de repeticiones (`reps = 0`). Se recalcula dentro de 1 min. | `< 1 min` |
| 🟠 **Difícil** | Rating 2 | `quality = 3` | Acierto con esfuerzo. Se reduce ligeramente el Factor EF. | `1 día` |
| 🔵 **Bien** | Rating 3 | `quality = 4` | Acierto estándar. Multiplica intervalo por EF. | `3 días` |
| 🟢 **Fácil** | Rating 4 | `quality = 5` | Acierto instantáneo. Aumenta el Factor EF. | `7 días` |

---

## 4. 🔌 Endpoints de la API Backend (`/api/decks/*` y `/api/flashcard/*`)

### Mazos:
- `GET /api/decks/public`: Mazos públicos para la pestaña Comunidad (soporta `?category=Medicina`; incluye `already_cloned: boolean` para usuarios autenticados; no expone `author_name` ni `description`).
- `GET /api/decks/tree`: Árbol jerárquico completo de carpetas y submazos.
- `GET /api/decks`: Lista de mazos del usuario (o submazos mediante `?parentId=uuid`).
- `GET /api/decks/:deckId`: Detalle de un mazo con conteo de tarjetas (`total_cards`), pendientes (`due_cards`), submazos (`children_count`) y dominio (`mastery_percentage`).
- *(Retirado en Web - Noviembre 2026)* `GET /api/decks/:deckId/guide` y `GET /api/analytics/heatmap`: Guía de estudio por mazo y estadísticas/heatmap por mazo erradicados de la plataforma.
- `POST /api/decks`: Crear nuevo mazo o submazo (cobra 1 vida en usuarios Free; bloquea con `403 ADMIN_ONLY_PUBLISH` si un usuario no-admin intenta pasar `is_public: true`).
- `PUT /api/decks/:deckId`: Actualizar nombre, icono o categoría (bloquea con `403 ADMIN_ONLY_PUBLISH` si un usuario no-admin intenta alterar `is_public`).
- `PUT /api/decks/:deckId/visibility`: Publicar o privatizar un mazo en Comunidad. **Restringido estrictamente a `role === 'admin'`** (`auth` + `adminOnly` + validación en controlador y servicio; retorna `403 ADMIN_ONLY_PUBLISH` para cualquier usuario no-admin y `404 DECK_NOT_FOUND` si no existe).
- `POST /api/decks/:deckId/clone`: Clonar un mazo público de la comunidad a "Mis Mazos" de forma atómica (`FOR UPDATE`):
  - Bloquea duplicados del mismo mazo origen (`409 Conflict`, `code: 'ALREADY_CLONED'`) mediante `cloned_from_id` UUID + índice único parcial.
  - Aplica tope estricto de **5 clonaciones/día** (`America/Lima`) a todo usuario no-admin (`429 Too Many Requests`, `code: 'DAILY_CLONE_LIMIT_REACHED'`, `limit: 5`).
  - Consume **1 crédito/vida** para usuarios Free (`403 Forbidden`, `code: 'FREE_LIVES_EXHAUSTED'`, `paywall: true` si sin saldo).
- `DELETE /api/decks/:deckId`: Eliminación de mazo con cascada sobre imágenes de tarjetas y submazos.

### Tarjetas:
- `GET /api/decks/:deckId/cards`: Listado de tarjetas de un mazo.
- `POST /api/decks/:deckId/cards`: Crear nueva tarjeta individual con soporte de imagen.
- `PUT /api/cards/:cardId`: Actualizar contenido de anverso/reverso.
- `DELETE /api/cards/:cardId`: Eliminar tarjeta individual.
- `GET /api/decks/:deckId/cards/due`: Cola de tarjetas listas para repasar hoy en el mazo.
- `GET /api/flashcard/due`: Cola de tarjetas listas para repasar hoy de todos los mazos del usuario.
- `POST /api/flashcard/review`: Registrar calificación SM-2 (`cardId`, `quality`, `currentInterval`, `currentEf`, `currentReps`).
- *(Retirado en Web)* `POST /api/decks/:deckId/generate`: Generación automática de flashcards con IA (exclusiva de la app móvil MeduCat).
- `POST /api/chat`: Tutor IA contextual de la flashcard (`context: 'flashcard_tutor'`, inyectando `deckCategory`, `front`, `back`). Activo y multidisciplinario en vivo.

---

## 5. ⚡ Optimización de Rendimiento SQL y Persistencia Atómica (Agosto 2026)
- **Reordenamiento Atómico en Lote (`updateFlashcardsOrder`):** Implementación de consulta atómica `UPDATE user_flashcards AS uf SET sort_order = v.ord FROM (VALUES ...) AS v(id, ord) WHERE uf.id = v.id AND uf.deck_id = $1 AND uf.user_id = $2`, reduciendo $N$ viajes de red a **1 sola transacción atómica**.
- **Inserción Atómica de Tarjeta (`createFlashcard`):** Inlining de búsqueda de nombre del mazo con `COALESCE((SELECT name FROM decks WHERE id = $2), 'GENERAL')` directamente en la sentencia `INSERT`, eliminando viajes de red innecesarios.
- **Índices de Alto Rendimiento:** Indexación en `decks(user_id, parent_id, type)`, `decks(is_public, category, saves_count DESC)`, `user_flashcards(deck_id, sort_order ASC, created_at ASC)` y `user_flashcards(user_id, deck_id, next_review_at)`.
