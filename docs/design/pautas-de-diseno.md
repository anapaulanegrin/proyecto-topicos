# Pautas de Diseño Visual — DCIC-Flix26

Guía visual y mapa de pantallas de referencia para implementar el frontend en **React + Tailwind CSS + Apollo Client** durante la fase `05-frontend`.

---

## 1. Mapa de Capturas de Referencia (`docs/design/`)

La implementación del frontend debe respetar fielmente la distribución, jerarquía visual y componentes mostrados en estas 8 capturas:

* **`pagina-principal.png`**: Parte superior de la pantalla inicial en estado operativo (`READY`) — navbar fija con buscador, filtro por género, selector de usuario activo y sección destacada *"Recomendadas para vos"*.
* **`pagina-principal-abajo.png`**: Continuación inferior de la pantalla inicial — grilla principal del catálogo y botón flotante del Asistente Cinéfilo IA.
* **`cold-start.png`**: Pantalla inicial durante el arranque en frío (`CLEANING` / `INDEXING`) — banner de advertencia superior y bloqueo/skeleton en recomendaciones mientras el catálogo sigue navegable.
* **`ficha-pelicula.png`**: Cabecera Hero de la vista de detalle — póster, metadatos técnicos, sinopsis y botón de traducción dinámica.
* **`ficha-pelicula-2.png`**: Sección intermedia de la vista de detalle — carrusel de *"Películas similares"* y transición hacia la zona de comunidad.
* **`ficha-pelicula-3.png`**: Sección inferior de la vista de detalle — formulario unificado de voto (1 a 5 estrellas) + comentario y listado de reseñas históricas de la comunidad.
* **`asistente-1.png`**: Panel lateral del Asistente Cinéfilo IA — apertura del drawer y flujo inicial de conversación.
* **`asistente-2.png`**: Panel lateral del Asistente Cinéfilo IA — respuesta de Gemini con recomendaciones contextuales del catálogo.

---

## 2. Paleta de Colores y Estilos Base

* **Estética general:** Dark mode cinematográfico inspirado en plataformas de streaming.
* **Colores principales** (ajustar si se modificaron en el diseño):
  * Fondo principal de página: `#0B0D12`
  * Superficie de tarjetas, drawer de chat y paneles: `#151922`
  * Hover en tarjetas y filas: `#1E2433`
  * Bordes sutiles y divisores: `#262C3A`
  * Texto principal: `#F8FAFC` | Texto secundario: `#94A3B8` | Texto tenue: `#64748B`
  * Color de acento primario (botones principales, logo, CTA): `#E50914` (hover `#F6121D`)
  * Estrellas de calificación y badge IMDb: `#F59E0B`
  * Banner de advertencia (*Cold Start*): fondo `#292011` con borde `#F59E0B`
  * Estado `READY` / confirmaciones: `#10B981` | Badges de IA / LLM: `#8B5CF6`
* **Tipografía:** `Inter` (sans-serif) para interfaz y sinopsis; `JetBrains Mono` (monospace) para IDs (`usr_0937`) y valores técnicos.

---

## 3. Reglas de Componentes y Comportamiento UI

* **Pósters de películas:** Mantener proporción `aspect-[2/3]` con bordes redondeados (`rounded-lg`). Incluir siempre manejo `onError` / fallback visual oscuro con el título de la película cuando `poster` sea `null` o falle la URL externa.
* **Privacidad de usuarios:** En las tarjetas de reseñas (`ficha-pelicula-3.png`), mostrar `userName` y `userId`, nunca `user_email`.
* **Arranque en frío (`cold-start.png`):** Cuando `systemStatus.status !== "READY"`, mantener navegable el catálogo, las fichas y las reseñas existentes, pero bloquear visualmente los carruseles de recomendación y deshabilitar el botón de publicar voto/reseña.
* **Feedback asincrónico:** Al enviar un voto + comentario, mostrar confirmación inmediata en pantalla indicando que la valoración fue enviada a procesar.

---

## 4. Pautas para la Ruta Oculta `/audit` (Sin captura de diseño)

La vista `/audit` debe implementarse siguiendo **exactamente la misma línea visual** (mismo fondo `#0B0D12`, tarjetas `#151922`, bordes `#262C3A` y tipografías) que el resto de la aplicación, respetando estas reglas:

1. **Acceso oculto:** No agregar ningún enlace ni botón hacia `/audit` en el navbar ni en el footer; solo debe abrirse al navegar manualmente a la URL `/audit`.
2. **Encabezado:** Título *"Auditoría de Curación de Datos"*, badge con el estado del sistema (`READY`) y un botón *"Volver al catálogo"*.
3. **Bloque superior — Métricas Macro:** Fila de tarjetas KPI con los contadores consolidados de `Query.auditSummary` (`moviesInitial`/`moviesFinal`, `reviewsInitial`/`reviewsFinal` y `metrics`: películas deduplicadas, años/duraciones/géneros/ratings IMDb/títulos normalizados, comentarios spam purgados, fechas normalizadas, reseñas huérfanas eliminadas, colisiones de votos resueltas y ratings inferidos por Gemini LLM).
4. **Bloque inferior — Inspección de Detalle:** Filtro por `category` y tabla paginada con los registros de `Query.auditDetails` (`items`), mostrando columnas para Entidad, ID, Categoría, **Antes**, **Después** y **Justificación / Regla aplicada** (en fuente monoespaciada para los valores antes/después).