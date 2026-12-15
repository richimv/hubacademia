# Hub Academia

![Hub Academia](https://www.hubacademia.com/assets/logo.png)

**Inteligencia Artificial aplicada al conocimiento profesional en el Perú.**  
Plataforma web enfocada en simuladores de exámenes oficiales (MINEDU y SERUMS/MINSA), repaso espaciado con algoritmo SuperMemo-2 (SM-2), libreta unificada de notas con Tutor IA y divulgación curada en el Boletín IA.

- **Producción:** [www.hubacademia.com](https://www.hubacademia.com)
- **Educación Inicial (ecosistema complementario):** [docentes.hubacademia.com](https://docentes.hubacademia.com)

---

## Módulos Principales

### 1. Simuladores de Exámenes (`/simulator-dashboard`, `/quiz`)
- **Educación (MINEDU):** Nombramiento Docente, Ascenso de Escala Magisterial y casuísticas pedagógicas alineadas al CNEB y MBDD.
- **Salud (MINSA):** Simulacros SERUMS, ENAM y casos clínicos.
- **Modos de práctica:** Simulacro Rápido (10 preguntas), Modo Estudio (20 preguntas con acompañamiento del Tutor IA) y Simulacro Real (60 preguntas con cronómetro oficial).
- **Diagnóstico IA (`POST /api/analytics/diagnostic`):** Evaluación personalizada del desempeño y brechas por área.
- **Tutor IA contextual con RAG:** Powered by `@google/genai` (Vertex AI) + Pinecone RAG exclusivo para usuarios `Advanced` y `Admin` en el tutor de simuladores.

### 2. Centro de Repaso Espaciado SM-2 (`/repaso`, `/flashcards`)
- Mazos jerárquicos propios y de la comunidad organizados en **Educación**, **Medicina** y **General**.
- Importación masiva desde Excel (`.xlsx`), clonado de mazos comunitarios y programación adaptativa de repasos con algoritmo **SuperMemo-2 (SM-2)**.
- Tutor IA contextual por tarjeta sin sobrecarga de RAG.

### 3. Mis Notas (`/notas`, `/api/library/notes`)
- Libreta personal unificada para guardar, editar (Markdown + fórmulas LaTeX con KaTeX) y organizar explicaciones provenientes de los Simuladores y Flashcards.

### 4. Boletín IA (`/library`, `/api/bulletin`)
- Publicación editorial pública de **noticias** y **papers** seleccionados sobre inteligencia artificial, con enlaces directos a sus fuentes originales y miniaturas firmadas en GCS (V4).

### 5. Panel Administrativo Minimalista (`/admin`)
- Protegido por sesión JWT de Supabase, rol `admin` y escudo Zero-Flicker (`X-Robots-Tag: noindex, nofollow, noarchive`).
- Gestiona 3 dominios operativos en 4 pestañas: **Preguntas**, **Casuísticas**, **Boletín IA** (`noticia` / `paper`) y **Usuarios y Planes**.

---

## Stack Tecnológico

Arquitectura limpia de **4 capas** (`presentation/`, `application/`, `domain/`, `infrastructure/`):

- **Frontend (`src/presentation/public/`):** HTML5 semántico, CSS modular (dark/light), Vanilla JS (ES6+), KaTeX, Marked, GSAP + ScrollTrigger, Three.js (landing WebGL) y caché determinista SHA-256 (`npm run build`).
- **Backend (`src/application/`, `src/domain/`, `src/infrastructure/`):** Node.js + Express 5 desplegado como Serverless Function unificada en **Vercel** (`api/index.js` + `vercel.json`).
- **Inteligencia Artificial:** `@google/genai` (`>= 3.9.0`) sobre **Vertex AI Interactions API `v1`** (`store: false`, modelos `gemini-3.5-flash-lite` → `gemini-3.6-flash`, `thinking_level` sin parámetros de muestreo depreciados) + **Pinecone** (RAG exclusivo para simuladores `Advanced`/`Admin`). Hubi usa Gemini Interactions API `v1` (`store: false`).
- **Base de Datos y Autenticación:** **Supabase** (PostgreSQL con 13 tablas activas, RLS + grants explícitos, procedimiento `sp_register_user` de 5 argumentos y OAuth con Google).
- **Almacenamiento Multimedia:** **Google Cloud Storage (GCS)** con firmado local RSA V4 (`resolveStorageAuthOptions`) para portadas y recursos del editor.
- **Pagos:** **Mercado Pago** (pases de estudio de pago único sin renovación automática: Básico 2 meses y Avanzado 4 meses, con activación por webhook verificado).

---

## Instalación y Desarrollo Local

### Requisitos
- **Node.js 20 a 24** (Node 22 recomendado)
- Proyecto en **Supabase** (Auth + PostgreSQL)
- Credenciales de **Google Cloud** (Vertex AI + GCS)
- Cuenta de **Pinecone** (opcional en local si no se prueba RAG avanzado) y **Mercado Pago** (para checkout/webhooks)

### Pasos

1. **Clonar e instalar dependencias**
   ```bash
   git clone https://github.com/richimv/hubacademia.git
   cd hubacademia
   npm ci
   ```

2. **Configurar variables de entorno**
   Copia [.env.example](.env.example) a `.env` y completa tus credenciales reales (`NODE_DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION`, `GCS_BUCKET_NAME`, `PINECONE_API_KEY`, `MP_ACCESS_TOKEN`, etc.).  
   Tanto `.env` como `service-account-key.json` están ignorados por Git.

3. **Sincronizar hashes de assets estáticos**
   ```bash
   npm run build
   ```

4. **Ejecutar en desarrollo**
   ```bash
   npm run dev
   ```
   Disponible en `http://localhost:3000` (healthcheck en `GET /health`).

---

## Scripts y Validación CI

| Comando | Descripción |
| :--- | :--- |
| `npm run dev` | Inicia el servidor Express con `nodemon` en modo desarrollo. |
| `npm start` | Inicia el servidor en modo producción (`node src/infrastructure/config/server.js`). |
| `npm run build` | Actualiza el hash determinista `?v=<sha256>` en los 13 HTML activos y módulos de landing. |
| `npm test` | Ejecuta la suite unitaria en Jest (`69` suites, `579+` tests). |
| `npm run audit:deps` | Audita dependencias de producción (`--omit=dev --audit-level=high`). |

---

## Estructura del Proyecto

```text
hubacademia/
├── api/
│   └── index.js                # Entrypoint serverless para Vercel
├── documentation/              # Especificaciones técnicas vivas (arquitectura, SEO, auth, pagos, admin)
├── scripts/                    # Utilidades puntuales (render-particle-stills.js, ingest_rag.py, extract_context.js)
├── src/
│   ├── application/            # Controladores Express y middlewares de negocio
│   ├── domain/                 # Servicios IA/RAG/Simuladores/Repaso, repositorios, políticas y modelos
│   ├── infrastructure/         # Express server, rutas, auth/CSRF, credenciales GCP/GCS, esquema y migraciones SQL
│   └── presentation/           # Frontend estático (public/) y generador determinista de cache-bust (update-cache.js)
├── tests/
│   └── unit/                   # Pruebas unitarias Jest (backend, seguridad, SEO, frontend y config Vercel)
├── vercel.json                 # Routing, rewrites, cabeceras de seguridad/SEO y redirecciones 301
└── package.json
```

---

## Documentación Técnica

La verdad técnica detallada del sistema vive en [`documentation/`](documentation/), incluyendo:
- [`documentation/INFORME_TECNICO.md`](documentation/INFORME_TECNICO.md) — Visión general de arquitectura y estado del sistema.
- [`documentation/SEO_ARCHITECTURE_AND_SPECS.md`](documentation/SEO_ARCHITECTURE_AND_SPECS.md) — Indexación, Sitelinks, `sitemap.xml`, `robots.txt` y JSON-LD.
- [`documentation/MANAGEMENT_PANEL_GUIDE.md`](documentation/MANAGEMENT_PANEL_GUIDE.md) — Guía del panel `/admin` minimalista.
- [`documentation/SISTEMA_AUTENTICACION.md`](documentation/SISTEMA_AUTENTICACION.md) — Supabase Auth, RLS y `sp_register_user`.
- [`documentation/SISTEMA_MONETIZACION_LIMITES_Y_SUSCRIPCIONES.md`](documentation/SISTEMA_MONETIZACION_LIMITES_Y_SUSCRIPCIONES.md) — Pases de estudio, cuotas y webhooks de Mercado Pago.
- [`documentation/GUIDE_GOOGLE_SERVICE_ACCOUNT.md`](documentation/GUIDE_GOOGLE_SERVICE_ACCOUNT.md) — Configuración `@google/genai` y firmado V4 en GCS.

---

## Soporte

- **Email:** soporte@hubacademia.com
- **Web:** [www.hubacademia.com](https://www.hubacademia.com)

© 2026 **Hub Academia**. Todos los derechos reservados.
