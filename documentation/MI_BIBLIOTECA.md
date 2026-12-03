# 📰 Boletín IA (`/library`) y Libreta de Notas (`/notas`)

> **Última Actualización:** 3 de diciembre de 2026

## 1. Separación de Responsabilidades

Hub Academia mantiene separadas de forma estricta dos superficies que históricamente convivieron bajo el concepto de biblioteca:

1. **Boletín IA Público (`/library`):**
   - Página editorial pública dedicada exclusivamente a **noticias (`noticia`)** y **papers (`paper`)** sobre inteligencia artificial.
   - Cada tarjeta muestra fuente/autor, tipo, miniatura (GCS o fallback limpio), fecha de incorporación y apertura directa a su enlace original.
   - No contiene catálogo de cursos, carreras, temas ni libros generales (las tablas `courses`, `careers`, `topics`, `course_books`, `topic_resources`, `user_course_library` y `user_book_library` fueron eliminadas del esquema).
2. **Mis Notas Personales (`/notas`):**
   - Libreta privada autenticada por usuario (respaldada por `user_notes` y políticas RLS en Supabase).
   - Recibe apuntes manuales y guardados directos desde el Tutor IA de Simuladores (`sourceType: 'quiz'`) y Flashcards (`sourceType: 'flashcard'`).

---

## 2. Esquema de `public.resources` (Exclusivo Boletín IA)

Tras la migración `20261203_absolute_legacy_cleanup.sql`, la tabla `public.resources` opera exclusivamente para el Boletín IA:

| Campo | Función |
| :--- | :--- |
| `resource_type` | Restringido mediante `CHECK` exclusivamente a `'noticia'` o `'paper'`. |
| `url` | Enlace HTTP/HTTPS al artículo o paper original (`TEXT`). |
| `image_url` | Portada/miniatura opcional optimizada en WebP en Google Cloud Storage (`TEXT`). |
| `publish_in_bulletin` | `BOOLEAN NOT NULL DEFAULT true` (con restricción editorial de publicación en Boletín). |
| `visible` | Control de visibilidad pública del registro (`BOOLEAN DEFAULT true`). |
| `open_directly` | Apertura directa del enlace fuente (`BOOLEAN DEFAULT true`). |
| `content_html` | Resumen editorial sanitizado (TinyMCE 6). |

---

## 3. Contrato Técnico

### 3.1 Boletín IA (`/library`)
- **Presentación:** `library.html`, `css/bulletin.css`, `js/bulletin.js`.
- **Aplicación:**
  - Público: `BulletinController.getFeed` → `GET /api/bulletin?type=noticia|paper&q=texto` (retorna arreglo JSON, aplica incondicionalmente `visible = true AND publish_in_bulletin = true`, ignora `includeHidden`, `Cache-Control: no-store`).
  - Administración (`auth` + `adminOnly`): `GET/POST/PUT/DELETE /api/admin/bulletin` en `adminController.js` (`Cache-Control: private, no-cache, no-store, must-revalidate`).
- **Dominio:** `BookRepository` (adelgazado exclusivamente a consultas y CRUD de Boletín IA) y `resourcePolicy.js` (acepta únicamente `'noticia'` y `'paper'`).
- **Infraestructura:** Consultas parametrizadas sobre `public.resources` en PostgreSQL/Supabase; permisos de escritura revocados para `anon` y `authenticated` (escritura exclusiva mediante `service_role` vía backend autenticado).

### 3.2 Notas Personales (`/notas` y `/api/library/notes`)
- **Presentación:** `notas.html`, `css/notas.css`, `js/notas.js`, `js/ui/repasoNotesUI.js` y `js/services/libraryService.js` (simplificado exclusivamente a Notas; se eliminaron `libraryUI.js`, favoritos y catálogo legacy).
- **Aplicación:** `libraryRoutes.js` y `libraryController.js` exponen únicamente:
  - `GET /api/library/notes` → arreglo JSON `[ { id, title, content, source_type, color, created_at, updated_at } ]`.
  - `POST /api/library/notes` → `{ title, content, sourceType, color }` → `201 { success: true, note }`.
  - `PUT /api/library/notes/:id` → `{ title, content, color }` → `200 { success: true, note }`.
  - `DELETE /api/library/notes/:id` → `204 No Content`.
- **Dominio:** `libraryRepository.js` opera exclusivamente sobre `public.user_notes` (columna obsoleta `source_conversation_id` eliminada).

---

## 4. Notas Operativas y SEO

- Las rutas antiguas `/course` y `/resource` fueron retiradas junto con `course.html` y `resource.html`.
- `/notes` redirige `301` permanentemente a `/notas`; `/library` es pública e indexable (`CollectionPage` JSON-LD en `sitemap.xml`).
- El Boletín no genera noticias con IA; toda publicación es curada manualmente por un administrador desde `/admin` (pestaña **Boletín IA**).
