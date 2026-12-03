# 🌐 ESPECIFICACIONES TÉCNICAS Y ARQUITECTURA SEO: HUB ACADEMIA (2026)

> **Dominio Oficial:** `https://www.hubacademia.com`  
> **Estado Operativo:** Producción / Alta Visibilidad e Indexación en Google  
> **Última Actualización:** 2026-12-03  

---

## 1. 📌 Resumen Ejecutivo de la Arquitectura SEO

La infraestructura de posicionamiento orgánico de **Hub Academia** está diseñada para capturar la máxima cuota de tráfico de alta intención de búsqueda en dos sectores profesionales críticos del Perú:
1. **Sector Magisterial (Educación):** Búsquedas asociadas a Nombramiento Docente MINEDU, Ascenso de Escala Magisterial (EBR Inicial, Primaria, Secundaria, EBA, EBE), Directivos y Casuísticas oficiales.
2. **Sector Salud (Ciencias Médicas y Asistenciales):** Búsquedas orientadas a SERUMS Medicina y Enfermería, Examen Nacional de Medicina (ENAM), Residentado Médico y protocolos MINSA.
3. **Sector EdTech / Métodos de Estudio:** Algoritmo SuperMemo-2 (SM-2), repetición espaciada y flashcards interactivas con IA.

---

## 2. 🗺️ Matriz de Indexación y Visibilidad

| Ruta Limpia | Vista HTML | Rol / Intención SEO | Estado Indexación | Prioridad Sitemap | Changefreq |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/` | `index.html` | Ecosistema Maestro, Hub Multidisciplinario | `index, follow` | **1.0** | `daily` |
| `/simulator-dashboard` | `simulator-dashboard.html` | Hub de Simulacros Oficiales MINEDU / MINSA con IA | `index, follow` | **0.9** | `weekly` |
| `/repaso` | `repaso.html` | Centro de Repaso Espaciado SM-2 y Creador de Mazos | `index, follow` | **0.9** | `weekly` |
| `/library` | `library.html` | Boletín IA Público (Noticias y Papers sobre IA) | `index, follow` | **0.9** | `weekly` |
| `/pricing` | `pricing.html` | Pases de Estudio (Simuladores, Flashcards, Notas y Tutor IA) | `index, follow` | **0.8** | `monthly` |
| `/privacy` | `privacy.html` | Políticas de Privacidad y Tratamiento de Datos (pública accesible `200 OK`, excluida de Sitelinks) | `noindex, follow` | **Excluido** | N/A |
| `/terms` | `terms.html` | Términos y Condiciones del Servicio (pública accesible `200 OK`, excluida de Sitelinks) | `noindex, follow` | **Excluido** | N/A |
| `/notas` | `notas.html` | Libreta privada unificada de Mis Notas (`/notes` redirige `301`) | `noindex, nofollow` | **Excluido** | N/A |
| `/simulators` | *Eliminada (`301` → `/simulator-dashboard`)* | Redirección permanente en `vercel.json` y `server.js` | N/A | **Excluido** | N/A |
| `/my-vocabulary` | *Eliminada (`301` → `/repaso`)* | Redirección permanente en `vercel.json` y `server.js` (validación activa Search Console) | N/A | **Excluido** | N/A |
| `/language-tutor` | *Eliminada (`301` → `/simulator-dashboard`)* | Redirección permanente en `vercel.json` y `server.js` (validación activa Search Console) | N/A | **Excluido** | N/A |
| `/deck-editor` | *Eliminada (`301` → `/repaso`)* | Redirección permanente en `vercel.json` y `server.js` | N/A | **Excluido** | N/A |
| `/login` | `login.html` | Acceso privado / Google OAuth | `noindex, nofollow` | **Excluido** | N/A |
| `/admin` | `admin.html` | Panel Administrativo Minimalista Privado | `noindex, nofollow, noarchive` | **Excluido** | N/A |
| `/profile` | `profile.html` | Perfil de Usuario | `noindex, nofollow` | **Excluido** | N/A |
| `/flashcards` | `flashcards.html` | Sesión Activa de Estudio | `noindex, nofollow` | **Excluido** | N/A |
| `/quiz` | `quiz.html` | Sesión Activa de Simulacro | `noindex, nofollow` | **Excluido** | N/A |

*(Nota: Las vistas obsoletas `course.html`, `resource.html`, `dashboard.html` y `deck-editor.html` fueron eliminadas del repositorio en diciembre de 2026).*

---

## 3. 🏷️ Estandarización de Metadatos y Social Graphs

Todas las páginas públicas cuentan con:
- **Etiqueta Canónica:** `<link rel="canonical" href="https://www.hubacademia.com/...">` para prevenir contenido duplicado entre subdominios o parámetros URL.
- **Open Graph Protocol (Facebook, LinkedIn, WhatsApp):** `og:title`, `og:description`, `og:image`, `og:url`, `og:type`, `og:site_name`, `og:locale="es_PE"`.
- **Twitter Cards:** `twitter:card="summary_large_image"`, `twitter:title`, `twitter:description`, `twitter:image`.
- **Google Search Console Verification:** `<meta name="google-site-verification" content="google9e7db62b59fd1348">` y endpoint `/google9e7db62b59fd1348.html`.

---

## 4. 🧬 Datos Estructurados Schema.org (JSON-LD)

Se mantienen esquemas sobrios y fieles al producto real para evitar falsos positivos en *Fragmentos de productos* y *Fichas de comerciantes*:

### 4.1 Index (`index.html`) y Optimización de Sitelinks
- `@graph` con `Organization`, `WebSite` (`inLanguage: "es-PE"`, `areaServed: "Perú"`) y 4 nodos `SiteNavigationElement` que refuerzan las URLs canónicas principales para Google Sitelinks: `/simulator-dashboard`, `/repaso`, `/library` y `/pricing` (sin `aggregateRating` ni `review` sintéticos).
- Tanto el `<header><nav class="exec-nav">` de `index.html` como `public-shell.js` enlazan directamente a esas 4 rutas canónicas limpias (reemplazando enlaces `#hash` en la navegación superior), y las páginas legales (`/terms`, `/privacy`) usan `noindex, follow` y se excluyen del `sitemap.xml` para evitar que ocupen espacios de Sitelinks en Google.

### 4.2 Precios (`pricing.html`)
- `WebPage` apuntando a `https://www.hubacademia.com/pricing`, sin `Product`/`aggregateRating`/`review` sintéticos.

### 4.3 Repaso (`repaso.html`), Simuladores (`simulator-dashboard.html`) y Boletín (`library.html`)
- `repaso.html` y `simulator-dashboard.html`: `@type: "WebApplication"` con `applicationCategory: "EducationalApplication"`.
- `library.html`: `@type: "CollectionPage"` para el Boletín IA.

---

## 5. 🤖 Configuración de Rastreo (`robots.txt`, `X-Robots-Tag` y `sitemap.xml`)

### 5.1 `robots.txt` y Headers HTTP `X-Robots-Tag` (Resolución de conflicto Search Console)
* Permite explícitamente el rastreo de las landing pages públicas y de los assets requeridos por Googlebot para el renderizado visual (`/css/`, `/js/`, `/assets/`, `/favicon.ico`).
* Bloquea en `robots.txt` únicamente `/admin` y `/api/`.
* Las rutas privadas activas (`/login`, `/profile`, `/flashcards`, `/quiz`, `/notas`) **no se bloquean en `robots.txt`** y envían tanto `<meta name="robots" content="noindex, nofollow">` como el header HTTP `X-Robots-Tag: noindex, nofollow, noarchive` (configurado en `vercel.json` bajo `/(admin)(.*)` y `/(login|profile|flashcards|quiz|notas)(.*)`, y en `src/infrastructure/config/server.js`). Así Googlebot puede leer la directiva `noindex` (y las redirecciones `301` de `/simulators`, `/notes`, `/deck-editor`, `/my-vocabulary` y `/language-tutor`) sin quedar atascado en *"Bloqueada por robots.txt"* ni en *"Duplicada sin canónica"*.
* Los enlaces públicos que apuntan a `/notas` y `/login` llevan `rel="nofollow"`.
* Vincula directamente el sitemap canónico: `https://www.hubacademia.com/sitemap.xml` (enviado en Google Search Console para `sc-domain:hubacademia.com`).
* **Subdominio externo `n8n.hubacademia.com`:** Apunta mediante registro `A` en Namecheap al servidor `34.136.200.105`; para impedir que aparezca en Search Console como *"La página se ha indexado sin contenido"*, el proxy inverso del servidor de n8n debe devolver `X-Robots-Tag: noindex, nofollow`.

### 5.2 `sitemap.xml`
* Solo contiene las **5 rutas comerciales/editoriales canónicas limpias** (sin `.html` y sin páginas legales `/privacy` ni `/terms`): `/`, `/simulator-dashboard`, `/repaso`, `/library` y `/pricing`, con `<lastmod>2026-12-03</lastmod>`, `<changefreq>` y `<priority>` estratégicas.
* Registrado oficialmente en Google Search Console (`Indexación → Sitemaps`).

---

## 6. ⚡ Optimización de Rendimiento y Core Web Vitals (CWV)

1. **Compresión Gzip/Deflate:** Middleware `compression` activado en el servidor Express para reducir el peso de las transferencias hasta en un 75%.
2. **Políticas de Caché (Express y Vercel):**
   * CSS, JS e Imágenes: `public, max-age=31536000, immutable` (apoyado por el sistema determinista de Cache-Busting SHA256 generado en build con `src/presentation/update-cache.js`).
   * Iconos de marca (`/favicon.ico` y `/assets/logo.png`): `public, max-age=0, must-revalidate` en `vercel.json` (y `no-cache` / `must-revalidate` en `src/infrastructure/config/server.js`), además de versionado `?v=<hash>` en las etiquetas `<link rel="icon">` y `<link rel="apple-touch-icon">` mediante `update-cache.js`. Ambos archivos (`favicon.ico` en raíz y `src/presentation/public/favicon.ico`) deben mantenerse sincronizados como `.ico` multiresolución (`16x16` a `256x256`).
   * HTML: `Cache-Control: no-store, no-cache, must-revalidate` para garantizar entrega inmediata de cambios.
   * `sitemap.xml`: `public, max-age=3600, stale-while-revalidate=86400`.
   * `robots.txt`: `public, max-age=86400`.
3. **Preconnect y DNS-Prefetch:** Conexiones anticipadas a `fonts.googleapis.com`, `fonts.gstatic.com` y `cdnjs.cloudflare.com`.
4. **Lazy Loading:** Atributos `loading="lazy"` y dimensiones explícitas `width` y `height` en imágenes secundarias para mitigar el Cumulative Layout Shift (CLS).

---

## 7. 🧪 Suite de Pruebas Automatizadas

Los archivos de prueba ejecutan aserciones automatizadas mediante Jest para validar:
- `tests/unit/seoArchitecture.test.js`: Valida presencia de metaetiquetas clave, canonicals, `robots.txt`, `sitemap.xml` y JSON-LD.
- `tests/unit/cacheBustIntegrity.test.js`: Valida que los 13 archivos HTML activos mantengan sincronizado el hash determinista SHA256 de los assets estáticos para garantizar paso limpio en CI de GitHub Actions (`git diff --exit-code -- src/presentation/public`).
