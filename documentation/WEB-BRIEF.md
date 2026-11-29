# Brief de Diseño Web e Implementación Experiencial — Hub Academia

> La arquitectura viva de la landing de 10 escenas está documentada en detalle en la [guía actual del frontend](LANDING_FRONTEND_GUIDE.md).

Actualización: 2026-11-28  
Estado: **Implementado en `presentation/`, `scripts/`, `tests/unit/` y `documentation/`**  
Fuente de verdad técnica/negocio: [`BRIEF_MASTER.md`](BRIEF_MASTER.md)

---

## 1. Decisiones Confirmadas y Propuesta Central

1. **Propósito editorial unificado (`BRIEF_MASTER.md`):** Hub Academia es una empresa peruana de **Inteligencia Artificial aplicada**, enfocada en brindar información rigurosa sobre el uso de IA (Boletín IA en `/library`), herramientas inteligentes de productividad docente (Educación Inicial) y entrenamiento auditado con Tutor Reflexivo en Vertex AI (Educación `10/20/60` y Medicina/SERUMS `10/20/100`), cero preguntas sintéticas.
2. **Landing fija en Dark Cinema (`#050507` / grafito neutro):** `/index` queda fija en modo oscuro cinematográfico (`data-theme="dark" data-theme-locked="dark"`) sin alterar `localStorage.hub_theme` para los workspaces (`/simulator-dashboard`, `/repaso`, `/library`, `/pricing`), donde se mantiene paridad **Dark-Glass Neutro ↔ Light Slate Studio**.
3. **Prohibición de superficies azules en Dark Mode (`BRIEF_MASTER.md` §2):** Todos los fondos y paneles oscuros mantienen negro obsidiana y carbón neutro (`#050507`, `#0D0D10`, `#141418`, `#1C1C22`); los tonos **cobalto (`#2563EB`)**, **hielo (`#38BDF8`)** y **teal médico (`#0F766E` / `#2DD4BF`)** se restringen exclusivamente a CTAs, líneas focales, esculturas WebGL y estado activo.
4. **Flujo orgánico de 10 esculturas de partículas en 1 único `<canvas>`:**
   * Se reemplazan las primitivas ortogonales heredadas y los escenarios interactivos artificiales (`#tools-live-stage`, `#inicial-demo`, `demos.js`, `data.js`, `stars.webp`) por un recorrido editorial zigzag (`S01`–`S05`) sincronizado con **1 único `<canvas id="landing-webgl-stage">`** (`js/landing/world.js` + `js/landing/world-math.js` + `js/landing/particle-shapes.js` + `js/landing/particle-renderer.js`).
   * Las 10 escenas (`cloud`, `docente`, `medico`, `flashcards`, `tutor`, `inicial`, `boletin`, `aplicar`, `aprender`, `construir`) se construyen con primitivas paramétricas orgánicas deterministas y cuentan con 10 equivalentes estáticos `.webp` (900×700) rasterizados directamente desde `particle-shapes.js` mediante `scripts/render-particle-stills.js`.

---

## 2. Diagnóstico de Referencia (`https://eclipse-last-frontier.aura.build/`)

* **Adoptamos:** narrativa por capítulos con cambios de ritmo, profundidad editorial limpia sin cajas innecesarias, barra de progreso superior y botón visible de accesibilidad/movimiento reducido (`Pausar animación`).
* **Rechazamos:** secuestro de rueda `wheel` (mantenemos scroll nativo + `GSAP ScrollTrigger`), `blur()` sobre texto en transición, congestión HUD en móvil `390×844` (respetando Hubi `#chatbot-toggle`) y múltiples `<canvas>` o CDNs externos (`iconify-icon`).

---

## 3. Stack de Skills y Responsabilidades (Sin Solapamiento)

* **Sistema de Diseño:** `create-design-md` ([`DESIGN.md`](../DESIGN.md)).
* **Dirección Visual:** `awwwards` + `design-taste-frontend` (Landing) · `dark-glass-clean-layout` (Workspaces).
* **Motor Único de Scroll & WebGL:** `GSAP 3.15.0 + ScrollTrigger` para barra de lectura y estados activos `.story-row.is-current` (`js/landing/motion.js`), coordinado con el motor WebGL modular puro en ES (`js/landing/world.js`, 0 dependencias CDN/Tailwind).
* **Acabados y Micro-interacciones:** `progressive-blur`, `choreograph`, `emil-design-eng`, `no-ai-design-slop`.
* **Mensaje & Compuerta QA:** `copywriting`, `cro`, `fixing-motion-performance`, `fixing-accessibility`, `web-interface-guidelines`.

---

## 4. Arquitectura Ejecutada y Estado Real

* **Rediseño Landing `/` (`S01`–`S05` zigzag + 10 escenas):**
  * `src/presentation/public/index.html` y `src/presentation/public/css/landing-home.css`: secciones `S01` (Portada `cloud`), `S02` (Soluciones: `docente`, `medico`, `flashcards`, `tutor`), `S03` (Educación Inicial `inicial`), `S04` (Boletín IA `boletin` con `#landing-bulletin-preview` estático de 2 tarjetas) y `S05` (Visión: `aplicar`, `aprender`, `construir`). Eliminado el fondo `stars.webp` y `background-attachment: fixed`.
  * `src/presentation/public/js/landing/bulletin-preview.js`: hidratación progresiva desde `GET /api/bulletin` con `AbortController`, sanitización estricta de URLs, creación segura de nodos DOM (`textContent`) y conservación del fallback estático ante error o sin conexión.
  * `src/presentation/public/js/landing/particle-shapes.js`, `world-math.js`, `particle-renderer.js`, `world.js` y `scripts/render-particle-stills.js`: esculturas 3D paramétricas deterministas, salvaguarda de morph windows en filas zigzag cercanas, manejo `try/catch` con fallback a `.webp` estáticos y generación determinista de los 10 `.webp`.
* **Limpieza de artefactos obsoletos:**
  * Eliminados `js/landing/demos.js`, `js/landing/data.js`, `assets/editorial/stars.webp`, `assets/landing/textures/`, `assets/landing/images/v6/`, `scripts/prepare-hero-v6-assets.js` y los antiguos stills `cards.webp`, `blocks.webp`, `bulletin.webp` y `vision.webp`.
* **Pruebas y Build:**
  * Actualizados `tests/unit/landingWorld.test.js` y `tests/unit/asistenteGuiaAndLanding.test.js`, y añadido `tests/unit/landingBulletinPreview.test.js`.
  * Sincronizado el hash `?v=` determinista vía `npm run build` (`src/presentation/update-cache.js`) y validada la suite completa con `npm test -- --runInBand`.
