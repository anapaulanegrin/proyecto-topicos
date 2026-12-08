# frontend Specification

## Purpose

Define el comportamiento observable, la experiencia de usuario, las reglas de privacidad, el manejo de ciclo de vida y las integraciones GraphQL y LLM de la aplicación web SPA de DCIC-Flix26.

## Requirements

### Requirement: Comunicación Exclusiva con el API Gateway GraphQL
La aplicación frontend SHALL comunicarse exclusivamente con el endpoint GraphQL configurado mediante `VITE_GRAPHQL_URL` y MUST NOT contener claves API de modelos de lenguaje ni referencias o conexiones directas hacia MongoDB, RabbitMQ o el motor de recomendaciones.

#### Scenario: Consumo exclusivo mediante el API Gateway
- **WHEN** el usuario navega por el catálogo, consulta fichas, solicita recomendaciones, envía reseñas o usa funciones de IA
- **THEN** todas las solicitudes de datos se realizan contra el endpoint GraphQL configurado sin invocar servicios internos ni proveedores LLM desde el navegador.

### Requirement: Monitoreo del Ciclo de Vida y Manejo de Arranque en Frío
La aplicación frontend SHALL consultar periódicamente `Query.systemStatus` cada 2.5 segundos para detectar transiciones del ciclo de vida del sistema. Mientras el estado sea distinto de `READY`, SHALL mostrar un aviso visual prominente de curación e indexación en progreso, mantener navegable el catálogo, las fichas de detalle y las reseñas históricas, y bloquear tanto las recomendaciones como el envío de nuevas valoraciones. Al alcanzar `READY`, SHALL habilitar automáticamente las recomendaciones y el formulario de valoración sin requerir recarga manual.

#### Scenario: Navegación durante el arranque en frío
- **WHEN** `Query.systemStatus` retorna un estado distinto de `READY` (`INITIALIZING`, `CLEANING` o `INDEXING`)
- **THEN** la interfaz muestra el banner de advertencia de *Cold Start*, reemplaza los carruseles de recomendaciones por un estado de espera bloqueado, deshabilita el botón de envío de reseñas y permite explorar películas, ver carátulas, sinopsis y reseñas previas.

#### Scenario: Transición automática a estado operativo
- **WHEN** el polling periódico detecta que `Query.systemStatus` cambia a `READY`
- **THEN** el banner de advertencia desaparece, se cargan automáticamente las recomendaciones personalizadas y similares, y se habilita el formulario de voto y comentario.

### Requirement: Navegación Global y Selector de Identidad de Usuario
La aplicación frontend SHALL proveer una barra de navegación fija con acceso al inicio, buscador por título con atajo de teclado `/`, filtro por género poblado desde `Query.genres` y selector buscable de perfil activo (`usr_0001`..`usr_2000`) poblado desde `Query.users` mostrando `userId` y `userName`. La aplicación MUST NOT mostrar `user_email` en ningún componente ni incluir enlaces a `/audit` en barras de navegación o pies de página.

#### Scenario: Cambio de usuario activo
- **WHEN** el usuario busca y selecciona otro perfil en el selector de identidad
- **THEN** el perfil seleccionado pasa a ser la identidad activa persistida en el navegador, se actualizan las recomendaciones personalizadas para ese `userId` y el formulario de reseñas muestra la nueva identidad.

#### Scenario: Privacidad en perfiles y reseñas
- **WHEN** se listan usuarios en el selector o reseñas comunitarias en una ficha
- **THEN** la interfaz muestra únicamente `userName` y `userId`, sin exponer direcciones de correo electrónico.

### Requirement: Exploración del Catálogo, Paginación y Resiliencia de Pósters
La página principal (`/`) SHALL mostrar una grilla responsiva del catálogo consultada mediante `Query.movies(search, genre, page, limit)` con contador total de resultados, filtros por género sincronizados, búsqueda por título y paginación navegable. Toda carátula de película SHALL mantener proporción 2:3 y mostrar un fallback visual oscuro con el título de la película cuando `poster` sea nulo o falle la carga de la imagen externa.

#### Scenario: Filtrado combinado por texto y género
- **WHEN** el usuario escribe un término en el buscador y selecciona un género
- **THEN** el catálogo se reinicia a la página 1 y muestra únicamente las películas devueltas por `Query.movies` que coinciden con ambos criterios junto con el total actualizado.

#### Scenario: Póster ausente o roto
- **WHEN** una película tiene `poster` nulo o la URL del póster falla al cargar en el navegador
- **THEN** la tarjeta o cabecera muestra un contenedor de reemplazo en tono oscuro con el título de la película sin romper el diseño ni mostrar íconos de imagen rota.

### Requirement: Secciones de Recomendaciones Personalizadas y Similares
Cuando el sistema se encuentra en estado `READY`, la página principal SHALL mostrar la sección *"Recomendadas para vos"* con las películas devueltas por `Query.recommendedMovies(userId, limit)` para el usuario activo, y la ficha de detalle SHALL mostrar la sección *"Películas similares"* con las películas devueltas por `MovieDetail.similarMovies(limit)`, respetando el orden recibido del backend y permitiendo navegar a la ficha de cada recomendación.

#### Scenario: Visualización de recomendaciones personalizadas en estado READY
- **WHEN** el sistema está en `READY` y existe un usuario activo seleccionado
- **THEN** la sección *"Recomendadas para vos"* presenta las películas sugeridas para ese usuario en el orden recibido y cada tarjeta navega a `/movie/:id`.

#### Scenario: Recomendaciones vacías o degradadas sin romper la vista
- **WHEN** el backend retorna una lista vacía de recomendaciones personalizadas o similares
- **THEN** la interfaz muestra un mensaje informativo controlado sin producir errores ni impedir la exploración del resto de la página.

### Requirement: Ficha de Detalle de Película y Reseñas Históricas
La ruta `/movie/:id` SHALL presentar la información completa de la película obtenida mediante `Query.movie(id)`: póster, título original, año, clasificación (`rated`), duración (`runtime`), idiomas, países, calificación IMDb, Metacritic, premios, director, reparto, guionistas, sinopsis (`plot` y `fullplot` con conmutador cuando ambos existan) y listado paginado de reseñas comunitarias (`reviews(page, limit)`).

#### Scenario: Navegación a ficha inexistente
- **WHEN** el usuario accede a `/movie/:id` con un identificador inexistente o inválido
- **THEN** la aplicación muestra un estado de película no encontrada con una acción para volver al catálogo.

#### Scenario: Paginación de reseñas comunitarias
- **WHEN** una película posee más reseñas que el límite por página y el usuario avanza a la página siguiente
- **THEN** la vista carga y muestra la página solicitada de reseñas manteniendo visibles el puntaje promedio comunitario y el total de reseñas.

### Requirement: Emisión Unificada de Voto y Comentario Asincrónico
En la ficha de detalle, la aplicación SHALL ofrecer un formulario unificado que permita seleccionar una calificación entera de 1 a 5 estrellas y redactar un comentario en una sola acción, enviándolos mediante `Mutation.submitReview` con la identidad activa. El formulario SHALL validar antes de enviar que la calificación esté entre 1 y 5 y el comentario no esté vacío, y ante una respuesta aceptada SHALL mostrar confirmación inmediata indicando que la valoración fue encolada para procesamiento asincrónico.

#### Scenario: Envío exitoso de voto y comentario en estado READY
- **WHEN** el sistema está en `READY`, el usuario selecciona una puntuación de 1 a 5 estrellas, ingresa un comentario no vacío y envía el formulario
- **THEN** la aplicación ejecuta `Mutation.submitReview`, limpia el formulario y muestra un mensaje de confirmación inmediata indicando que la reseña fue enviada a procesar.

#### Scenario: Bloqueo del formulario durante Cold Start
- **WHEN** el sistema no se encuentra en estado `READY`
- **THEN** el formulario muestra un aviso informativo y mantiene deshabilitado el envío de nuevas valoraciones.

#### Scenario: Validación local de campos obligatorios
- **WHEN** el usuario intenta enviar el formulario sin elegir estrellas o con el comentario vacío
- **THEN** la interfaz muestra un mensaje de validación y no ejecuta la mutación.

### Requirement: Traducción Dinámica Multilingüe en la Ficha
En la ficha de detalle, la aplicación SHALL ofrecer una acción para traducir la sinopsis y las reseñas visibles al idioma elegido (por defecto español `"es"`) mediante `Query.translateMovie(movieId, targetLang)` y permitir volver al texto original. Durante la traducción, el título principal de la película MUST preservar el `originalTitle` sin alterarlo.

#### Scenario: Traducción al español y retorno al original
- **WHEN** el usuario solicita traducir la ficha al español y `Query.translateMovie` responde correctamente
- **THEN** la sinopsis y las reseñas coincidentes se muestran traducidas manteniendo visible el título original de la película y ofreciendo un control para volver al idioma original.

#### Scenario: Manejo de indisponibilidad del LLM en traducción
- **WHEN** `Query.translateMovie` retorna un error porque el servicio LLM no está configurado o falla
- **THEN** la interfaz muestra un mensaje de error comprensible sin perder el contenido original ni romper la ficha.

### Requirement: Asistente Cinéfilo Conversacional
La aplicación SHALL ofrecer un panel flotante de chat accesible desde el catálogo y las fichas de película que envíe consultas del usuario junto con el `userId` activo mediante `Mutation.askCinephile(message, userId)`, muestre el historial de la conversación en la sesión actual y renderice las películas sugeridas (`suggestedMovies`) como tarjetas interactivas que navegan a `/movie/:id`.

#### Scenario: Consulta al asistente con tarjetas navegables
- **WHEN** el usuario abre el asistente cinéfilo y envía una consulta en lenguaje natural
- **THEN** la aplicación muestra un estado de carga, despliega la respuesta textual de Gemini y presenta las películas sugeridas del catálogo como tarjetas con enlace directo a su ficha.

#### Scenario: Fallo controlado del asistente LLM
- **WHEN** `Mutation.askCinephile` retorna un error controlado del gateway
- **THEN** el panel muestra el aviso de error dentro de la conversación y permite seguir intentando o cerrarlo sin afectar el resto de la aplicación.

### Requirement: Ruta Oculta de Auditoría de Curación
La aplicación SHALL exponer la ruta `/audit` accesible únicamente mediante navegación directa por URL (sin enlaces visibles en barras de navegación, menús ni pies de página), mostrando el estado actual del sistema, un enlace para volver al catálogo, las métricas macro obtenidas de `Query.auditSummary` (totales iniciales/finales y desglose de reglas aplicadas e imputaciones LLM) y una tabla paginada filtrable por categoría con los registros de `Query.auditDetails(category, page, limit)` mostrando entidad, identificador, categoría, valor anterior, valor posterior y justificación.

#### Scenario: Acceso directo a auditoría y filtrado por categoría
- **WHEN** un evaluador navega directamente a `/audit` y selecciona la categoría `RATING_LLM`
- **THEN** la vista muestra los KPIs consolidados de `Query.auditSummary` y actualiza la tabla paginada con los registros de `Query.auditDetails` filtrados por `RATING_LLM` incluyendo sus justificaciones de inferencia.

#### Scenario: Ruta oculta ausente en la navegación pública
- **WHEN** un usuario recorre la página principal o la ficha de una película
- **THEN** ningún menú, barra superior, botón flotante ni pie de página contiene enlaces hacia `/audit`.
