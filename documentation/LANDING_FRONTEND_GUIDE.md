# Guía del frontend de la landing

La portada de Hub Academia presenta ocho figuras de partículas a lo largo de cinco secciones. La nube se dispersa al hacer scroll y se recompone en cada destino `data-particle-scene` al avanzar o retroceder. Las escenas varían de tamaño, composición y luz sobre una base grafito.

## Escenas

| Sección | Figura 3D | Destino en HTML |
| --- | --- | --- |
| `S01` Portada (`#hero-section`) | Nube/ondas orgánicas tridimensionales con giro por arrastre | `data-particle-scene="cloud"` |
| `S02` Soluciones · Simulador Docente | Atril / libro abierto con anillo orbital de verificación | `data-particle-scene="docente"` |
| `S02` Soluciones · Simulador Médico | Estetoscopio anatómico / hélice clínica y anillo de pulso | `data-particle-scene="medico"` |
| `S02` Soluciones · Flashcards SM-2 | Tarjetas curvas en abanico con arco orbital de repetición | `data-particle-scene="flashcards"` |
| `S02` Soluciones · Tutor IA y Notas | Núcleo neuronal orbitado por páginas curvas de libreta | `data-particle-scene="tutor"` |
| `S03` Educación Inicial (`#inicial-section`) | Silueta 3D expresiva de infante apilando un cubo luminoso | `data-particle-scene="inicial"` |
| `S04` Boletín IA (`#boletin-section`) | Globo orbital de señal y láminas editoriales | `data-particle-scene="boletin"` |
| `S05` Visión | Neurona ramificada para las tres etapas de la hoja de ruta | `data-particle-scene="aprender"` |

La luz ambiental se aplica en CSS. Portada tiene un foco azul lateral, Salud un acento turquesa, Inicial una luz verde localizada alrededor de la figura y Visión una luz que cambia de rama. Los encabezados de sección comparten la clase `.section-intro` para la escala tipográfica, la alineación y el separador.

El Boletín IA conserva dos enlaces de respaldo. Cuando la API proporciona las portadas, muestra la de la publicación principal encima de su texto y la de la segunda publicación debajo del suyo.

## Dónde realizar cada cambio

| Necesidad | Archivo responsable |
| --- | --- |
| Contenido semántico, filas zigzag `.story-row`, enlaces y destinos `data-particle-scene` | `src/presentation/public/index.html` |
| Composiciones, luces y tamaños de `.particle-slot` | `src/presentation/public/css/landing-home.css` |
| Orquestación modular de arranque de la landing | `src/presentation/public/js/landing-home.js` |
| Primitivas paramétricas 3D y registro `PARTICLE_SCENES` | `src/presentation/public/js/landing/particle-shapes.js` |
| Progreso reversible, salvaguarda de slots zigzag cercanos y presupuesto de densidad | `src/presentation/public/js/landing/world-math.js` |
| Shaders WebGL, manejo seguro de errores/contexto y una llamada de dibujo | `src/presentation/public/js/landing/particle-renderer.js` |
| Medición de destinos, giro por arrastre, preferencias y fallback a `.webp` | `src/presentation/public/js/landing/world.js` |
| Menú móvil, anclas suaves y enlace heredado a Hubi | `src/presentation/public/js/landing/navigation.js` |
| Barra de lectura, aparición de texto y etapas de Visión | `src/presentation/public/js/landing/motion.js` |
| Hidratación progresiva de `#landing-bulletin-preview` desde `/api/bulletin` | `src/presentation/public/js/landing/bulletin-preview.js` |
| Rasterización 900×700 `.webp` sincronizada con `particle-shapes.js` (`sharp`) | `scripts/render-particle-stills.js` |
| Alternativas estáticas `.webp` de las figuras | `src/presentation/public/assets/landing/particles/` |
| Versionado determinista de CSS, JavaScript e imports de la portada | `src/presentation/update-cache.js` |

## Movimiento y rendimiento

- `world.js` mide los elementos `data-particle-scene` al cambiar el diseño. La altura reservada y los factores `--particle-fit-x` y `--particle-fit-y` controlan el encuadre. Las apariciones del texto operan sobre elementos hermanos de los destinos.
- `world-math.js` calcula dispersión y formación desde `window.scrollY` con la misma función pura en ambos sentidos, protegiendo las transiciones entre filas zigzag cercanas para evitar solapamientos entre ventanas de morph.
- El renderer utiliza WebGL nativo con `try/catch` en inicialización y pintado, activando hasta 15 000 puntos en escritorio (`maxDpr: 1.5`) y 6 500 hasta 760 px (`maxDpr: 1.25`).
- La nube del Hero (`cloud`) oscila mientras está visible; las figuras formadas se redibujan ante scroll o cambios de geometría y el bucle se detiene en pestaña oculta.
- `motion.js` selecciona la etapa de Visión desde el scroll disponible. Cada botón permite explorar la etapa con clic o teclado. La luz sigue la etapa seleccionada mediante CSS. Con movimiento reducido, la selección manual funciona sin transición.
- `Pausar animación` (`[data-motion-toggle]`), `prefers-reduced-motion`, `Save-Data` o una pérdida/fallo de contexto WebGL degradan limpiamente a los `.webp` estáticos en `/assets/landing/particles/`.
- `bulletin-preview.js` valida estrictamente esquemas de URL (`http:`, `https:` o rutas locales `/...`), usa `textContent` para prevenir inyección HTML y conserva las tarjetas estáticas ante error o timeout (`AbortController`).

## Mantenimiento

Si modificas la geometría o el tinte de cualquier escena en `particle-shapes.js`, ejecuta `node scripts/render-particle-stills.js` para regenerar los WebP (900×700) directamente desde las coordenadas. El prisma y la constelación de la anterior Visión se archivaron localmente en `.taste-skill/landing-media-archive/vision-v1/`.

Al modificar CSS o JS de la portada, ejecuta `npm run build` (`update-cache.js`) para actualizar los hashes `?v=` y luego valida con `npm test -- --runInBand`. Las pruebas de regresión de la landing viven en `tests/unit/landingWorld.test.js`, `tests/unit/asistenteGuiaAndLanding.test.js` y `tests/unit/landingBulletinPreview.test.js`.
