# 🛠️ Guía Técnica: Panel de Gestión Minimalista (`/admin`) — Hub Academia

> **Última Actualización:** 3 de diciembre de 2026  
> **Alcance:** Panel de Administración Minimalista (Opción A) en `src/presentation/public/admin.html`, `js/admin.js`, `css/admin.css`.

Este documento detalla la arquitectura real, los endpoints protegidos y las reglas de negocio del Panel de Administración de Hub Academia.

---

## 1. 🎯 Dominios Operativos Activos (3 Dominios / 4 Pestañas)

Tras la limpieza arquitectónica de diciembre de 2026, `/admin` fue depurado para operar exclusivamente sobre los **3 dominios core** del producto (eliminando por completo `/dashboard`, Carreras, Cursos, Temas, catálogo general de libros, sincronización con Google Drive y microservicio `ml_service`):

1. **Preguntas (`tab-questions`, pestaña activa por defecto):**
   - Banco de preguntas multidominio (`education` / `medicine`) con filtros por dominio, vinculación a casos y búsqueda instantánea.
   - Creación/edición individual con **TinyMCE 6** (soporte de tablas e imágenes subidas en diferido vía `POST /api/admin/upload-editor` a GCS).
   - Importación masiva por lotes (Excel/CSV → `POST /api/admin/questions/bulk`, bloques de 50 filas por consulta SQL).
   - Selección masiva y borrado seguro (`DELETE /api/admin/bulk-delete` con `type: 'question'`).
2. **Casuísticas (`tab-cases`):**
   - Gestión de `case_scenarios` agrupados para Educación (MINEDU) y Salud (MINSA/ENAM/SERUMS).
   - Código único autogenerado con fallback a `title = code` y `topic = 'General'` si se omite.
   - Editor **TinyMCE 6** para situaciones clínicas/pedagógicas con imágenes en GCS.
   - Importación masiva (`POST /api/admin/cases/bulk`) y borrado masivo (`type: 'case'`).
3. **Boletín IA (`tab-bulletin`):**
   - Curaduría editorial pública para `/library` restringida estrictamente a los tipos **`noticia`** y **`paper`** con `publish_in_bulletin = true` forzado.
   - Endpoints exclusivos de administración (`auth` + `adminOnly`, `Cache-Control: private, no-cache, no-store, must-revalidate`):
     - `GET /api/admin/bulletin` (filtro opcional `?type=noticia|paper`, incluye visibles y ocultos).
     - `GET /api/admin/bulletin/:id`, `POST /api/admin/bulletin`, `PUT /api/admin/bulletin/:id`, `DELETE /api/admin/bulletin/:id`.
     - Subida opcional de portada (`coverImage`, optimizada a WebP en GCS) y borrado de imagen (`deleteImage: 'true'`).
   - Borrado masivo (`type: 'bulletin'`) con limpieza en cascada de portadas e imágenes embebidas en GCS.
4. **Usuarios y Planes (`tab-students`):**
   - Administración unificada de estudiantes (`GET/POST/PUT/DELETE /api/students`) y administradores (`GET/POST/PUT/DELETE /api/admins`).
   - Buscador instantáneo por nombre/correo + filtros por rol y nivel de suscripción (`free`, `basic`, `advanced`).
   - Gestión de suscripciones (`subscriptionTier`, `subscriptionStatus`, `subscriptionExpiresAt`) con cálculo automático de vigencia (+2 meses Básico, +4 meses Avanzado) y reseteo de cuotas al activar una suscripción (`adminService.js`).
   - Acceso exclusivo vía **Google OAuth / Supabase Auth** (columna `password_hash` eliminada; registro atómico vía `sp_register_user` de 5 argumentos).
   - Borrado masivo (`type: 'student' | 'admin'`).

---

## 2. 🔐 Blindaje Zero-Flicker y Control de Acceso

- **Escudo Pre-Render (`admin.html`):** `<style id="admin-shield-style">html { display: none !important; }</style>` + guardia síncrono en `<head>` que valida `localStorage.getItem('authToken')` y redirige inmediatamente con `window.location.replace('/')` si la sesión no corresponde a un administrador autorizado.
- **Verificación Criptográfica (`admin.js`):** Espera `window.sessionManager.initialize()`; si `user.role !== 'admin'` o ante cualquier respuesta `401`/`403`/`Unauthorized`, purga el DOM (`document.body.innerHTML = ''`) y redirige a `/`.
- **Desacoplamiento Frontend:** `admin.js` encapsula `safeAdminHtml` y `createAdminItemCardHTML` de forma autónoma (sin dependencias hacia archivos eliminados como `components.js`, `security.js`, `dashboard.css` o `analyticsApiService.js`).
- **Cabeceras de Infraestructura (`vercel.json` y `server.js`):**
  - `/(admin)(.*)` emite `Cache-Control: no-store, no-cache, must-revalidate, private` y `X-Robots-Tag: noindex, nofollow, noarchive`.
  - `admin.html` declara `<meta name="robots" content="noindex, nofollow, noarchive">`.
  - El feed público `GET /api/bulletin` ignora cualquier parámetro `includeHidden` y aplica incondicionalmente `visible = true AND publish_in_bulletin = true`.

---

## 3. 🗑️ Acciones Masivas, Filtros y UI Dual-Theme

- **Borrado Masivo Blindado (`DELETE /api/admin/bulk-delete`):** Solo acepta `type` en `['question', 'case', 'bulletin', 'student', 'admin']` (cualquier tipo legacy retorna `400`).
- **Selección en Rango Segura:** `Shift + Clic` opera exclusivamente sobre tarjetas visibles y se resetea automáticamente (`clearBulkSelection()`) al cambiar búsqueda, filtros, ordenamiento o pestaña.
- **Limpieza de GCS en Cascada:** La eliminación individual o masiva de preguntas, casos o ítems del Boletín purga sus portadas e imágenes embebidas en Google Cloud Storage.
- **Sistema Visual Dual-Theme:** Compatible con modo oscuro y modo claro vía `theme.css`, `workspace.css` y `admin.css`, con badges semánticos de alto contraste (`.admin-badge-blue`, `.admin-badge-green`, `.admin-badge-indigo`, `.admin-badge-purple`, `.admin-badge-muted`) y modales de dimensionamiento síncrono sin parpadeo.

---

## 4. 🧪 Cobertura de Pruebas Unitarias

- `tests/unit/adminRouteSecurity.test.js`: Escudo Zero-Flicker, purga de DOM, cabeceras `/(admin)(.*)` en `vercel.json` y aislamiento de `BulletinController.getFeed`.
- `tests/unit/adminBulkSelection.test.js`: Renderizado de tarjetas (`createAdminItemCardHTML`), selección visible con `Shift + Clic` y payloads de `bulk-delete`.
- `tests/unit/adminStudentManagement.test.js` y `tests/unit/adminUserSearch.test.js`: CRUD de usuarios, reactividad de planes/vigencias y filtrado por rol/tier.
- `tests/unit/adminService.test.js` y `tests/unit/adminEditorSanitizer.test.js`: Reglas de negocio de `adminService` y sanitización HTML de TinyMCE.
