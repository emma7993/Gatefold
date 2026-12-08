# Gatefold · hoja de ruta (pendientes)

Estado al 2 dic 2026. Lo hecho está en el README («Estado»). Aquí va lo que sigue, en orden aproximado.

## Fase 4 · Colecciones ✅ (3 dic 2026)
- Hecho: editar nombre, descripción, visibilidad (pública / solo con enlace / privada), rankeadas, reordenar arrastrando, notas por disco, quitar discos, eliminar colección.
- Hecho: tarjetas para compartir (colección, Top 4, reseña) como imagen 4:5, desde la web.
- Pendiente: tarjetas desde la app nativa (react-native-view-shot) y vista previa del enlace en redes (Open Graph, fase 6).

## Fase 5 · Social ✅ (4 dic 2026)
- Hecho: Inicio «Para ti / Siguiendo» (feed de quienes sigues: calificaciones, reseñas, físicos, colecciones, a quién siguen), sugerencias de gente para seguir.
- Hecho: notificaciones con campana y contador; aceptar o rechazar solicitudes de seguimiento.
- Hecho: me gusta y comentarios en reseñas (página de reseña), me gusta en colecciones, listas de seguidores y seguidos.
- Hecho: «Enviar a un amigo» (disco, colección, reseña o colección física a quien sigues, con mensaje; llega como notificación) y switch «Colección pública» en la colección, al crearla en Estante y en la hoja de agregar.
- Hecho: «Físicos» ahora es «Colección física», con página propia, switch de pública y envío; las colecciones se ven como un estante (discos sobre repisas).
- Hecho: bloquear y reportar (perfiles, reseñas, comentarios, colecciones), cuentas bloqueadas en Ajustes, bandeja `reports_inbox` para el equipo.
- Hecho: menciones @ en reseñas y comentarios (sugerencias al escribir, enlace al perfil, notificación; respeta cuentas privadas y bloqueos).
- Pendiente: notificaciones push (con la app nativa).

## Pestañas nuevas ✅ (7 dic 2026)
- Hecho: barra Inicio · Noticias · (+) Agregar · Estante · Perfil. «Buscar» se une a «Agregar»: el botón del centro es una pestaña (la barra no se quita) con un muro de portadas que se mueve en 3 columnas (arriba, abajo, arriba); al tocar la búsqueda aparece «Escanear código de barras».
- Hecho: Noticias (tipo Letterboxd Journal): artículos, listas rankeadas (ej. «Top 50 de 2026»), eventos (fecha, lugar, boletos) y noticias. Las escribe el equipo (`profiles.role` staff o curator) desde «Escribir»; borradores visibles solo para el equipo. Tabla `posts` con RLS.
- Hecho: me gusta y comentarios en publicaciones (el equipo modera), subir imagen de portada (bucket post-covers).
- Pendiente: que curadores invitados publiquen; aviso a seguidores cuando sale algo nuevo; notificar menciones en comentarios de publicaciones.
- Hecho (8 dic): el vinilo del perfil se abre con la animación cada vez que entras; «Reseñar» en la página del disco (calificación + reseña + fecha opcional en el diario, sin agregarlo a ninguna colección); fechas como DD/MM/AAAA con las diagonales automáticas y un calendario; al compartir tu perfil, la vista previa del enlace muestra tu foto, nombre y tu Top 4 (imagen `avatars/{uid}/share-card.jpg` que la app actualiza al abrir tu perfil; no se genera para cuentas privadas).
- Arranque: si el cel se atora al revisar la sesión o el perfil, a los 12 s aparece «Volver a cargar» y a los 15 s la pantalla de «Reintentar».

## Fase 6 · Web pública y lanzamiento
- Web de solo lectura para perfiles, colecciones y reseñas compartidas; enlaces universales.
- Hosting sin letrero ni límite de créditos (Cloudflare Pages, Vercel o similar).
- Hecho: borrador de Aviso de privacidad y Términos en la app (/legal/privacy, /legal/terms); faltan datos del responsable y revisión legal.
- Hecho: pantalla de error con «Enviar reporte del error».
- Hecho: dominio gatefoldapp.app (Workers, www → raíz, Supabase Site URL; la dirección vieja pasa la sesión al dominio nuevo).
- Hecho: correos hola@ y privacidad@gatefoldapp.app (Cloudflare Email Routing → Gmail), Resend como SMTP de Supabase (no-responder@), plantillas en español.
- Hecho: avisos por correo (avisos@ → Gmail) de cada comentario de la beta y cada reporte, con «responder a» quien escribió.
- Hecho: pantalla de Google publicada; sin cuentas de invitado en producción («Usar otra cuenta» en el registro).
- Hecho: vista previa de enlaces (Open Graph) en /u, /album, /collection, /review, /post y /physical con un Worker (app/worker/index.js), imagen por defecto public/og.png.
- Hecho: botón oficial de Google en la web (Google Identity Services): la ventana de Google dice gatefoldapp.app en vez de la dirección de Supabase. Orígenes ya agregados en Google Cloud. Se prueba con /welcome?gis=1; cuando funcione en un cel real, cambiar GIS_DEFAULT a true en GoogleWebButton.tsx.
- Hecho: las funciones de triggers ya no se pueden llamar por la API (aviso de seguridad de Supabase).
- Pendiente (rendimiento, con miles de usuarios): envolver auth.uid() en (select auth.uid()) en las políticas antiguas y juntar políticas permisivas duplicadas (avisos auth_rls_initplan y multiple_permissive_policies).
- Hecho: errores automáticos sin servicios externos: tabla app_errors agrupada por huella, correo al equipo la primera vez que aparece cada error.
- Hecho: plan gratuito de Supabase: ping diario desde el Worker (cron) para que el proyecto no se pause.
- Hecho: respaldo semanal cifrado (GitHub Actions, .github/workflows/backup.yml, se guarda 90 días). Falta agregar los secretos SUPABASE_DB_URL y BACKUP_PASSPHRASE en GitHub. Pendiente opcional: «Enviar como» en Gmail con Resend.

## Recomendaciones · etapa 2 (cuando haya más usuarios)
- **«A quienes les gustó esto, también les gustó…»**: filtrado colaborativo con calificaciones y colecciones de la comunidad (funciona bien desde unos cientos de usuarios activos; sembrar curadores en la beta).
- **Medición**: registrar recomendaciones mostradas, abiertas y agregadas a colección; ajustar pesos con datos. Los mismos datos, anónimos y agregados, alimentan el perfil de audiencia para publicidad.
- Opcional: etiquetas finas de Last.fm (requiere clave de API).

## Bandcamp
- Hecho (7 dic 2026): Bandcamp es una plataforma más (chip junto a Spotify, Apple Music, etc. en cada disco, y chip en cada artista). Botón genérico «Comprar» en cada disco que por ahora lleva a Bandcamp.
- Pendiente: que los artistas agreguen dónde venden su música (tienda propia, Bandcamp, discos físicos, etc.); el botón «Comprar» ya está hecho para recibir una lista de tiendas.
- Pendiente: enlace exacto al disco en Bandcamp (búsqueda por artista + título; Bandcamp no tiene API pública abierta, revisar opciones: enlaces de búsqueda, datos que aporten los propios artistas, o acuerdos).
- Priorizar Bandcamp en la sección de compra de discos físicos y digitales de artistas independientes.

## Eventos y noticias (pestaña nueva)
- Pestaña con conciertos, lanzamientos, listening parties y noticias de los artistas que sigues y de tus géneros.
- **Herramientas para artistas y sellos**: perfil verificado, publicar fechas, preventas, lanzamientos y noticias; métricas de cómo reciben su disco (calificaciones, colecciones, escuchas registradas).
- Fuentes posibles: publicaciones de artistas verificados en Gatefold, alianzas con foros y boleteras, calendarios de tiendas de discos.

## Recompensas y lealtad («verdaderos fans»)
Objetivo: identificar y premiar a los fans más fieles, y darle a los artistas una forma de llegar a ellos.
- **Puntos por actividad** con valor real para el artista: escuchar discos completos, reseñas, agregar a colecciones, asistir a eventos (check-in) y **compras de discos físicos verificadas** (escaneo del código de barras, o comprobante en tiendas aliadas).
- **Niveles de fan por artista** (por ejemplo, Oyente → Fan → Superfan), visibles en el perfil, con insignias.
- **Premios**: preventas y acceso anticipado, descuentos en tiendas de discos aliadas, ediciones o variantes exclusivas, meet & greets, listening parties privadas, rifas de discos firmados.
- **Promociones especiales** de sellos, tiendas y festivales dirigidas a los superfans (con consentimiento publicitario).
- Cuidar el diseño contra trampas (puntos solo por acciones verificables; límites diarios).
- Encaja con el plan de negocio: Nivel Patrón, afiliados de vinilos, herramientas para artistas y alianzas.

## Mensajes, avisos y Spotify ✅ (8 dic 2026)
- Hecho: Mensajes (ícono junto a la campana y botón en cada perfil): lo que te envían (discos, colecciones, reseñas, colección física) se agrupa por persona y se puede responder con texto. Puedes escribir a quien sigues o a quien ya te escribió; nunca entre personas bloqueadas.
- Hecho: notificaciones nuevas: noticias del equipo (al publicarse, también las programadas), menciones en comentarios de noticias, reseñas de quien sigues (máx. una cada 3 h por persona) y estrenos de tus artistas favoritos (función release-radar, diaria con pg_cron).
- Hecho: importar desde Spotify con el archivo de «Descargar tus datos»: se lee en el dispositivo, agrega artistas favoritos y muestra los discos que más escuchas.
- Hecho: estadísticas internas de uso (tabla app_events, pantalla «Estadísticas» para el equipo): activos por día/semana/mes, retención, activación, pantallas y acciones.
- Hecho: la tarjeta para compartir reseñas es una historia 9:16 con la portada difuminada de fondo.
- Pendiente: notificaciones push (los tokens ya se guardan); mensajes en tiempo real (hoy se actualizan al abrir la conversación).

## Seguridad ✅ (8 dic 2026)
- Hecho: se quitó el traspaso de sesión desde la dirección vieja (el token viajaba en la URL y la app aceptaba cualquiera). workers.dev redirige con 301 y pide iniciar sesión de nuevo.
- Hecho: login con PKCE (no se aceptan tokens pegados en la URL); correos solo con el código de 6 dígitos; redirecciones de Auth solo a gatefoldapp.app (se quitaron Netlify, workers.dev y localhost); cabeceras de seguridad (HSTS, sin iframes, nosniff).
- Hecho: límites de uso en las funciones públicas del catálogo (por IP, con la IP cifrada) y topes diarios de discos nuevos y de caché; la caché vieja se borra sola. Topes por hora a comentarios, reportes y comentarios de la beta (evitan spam y que se agoten los correos de Resend).
- Hecho: los bloqueos son privados (antes cualquiera podía preguntar si dos personas se bloquearon); los archivos de avatars y post-covers ya no se pueden listar; límites de tamaño y https obligatorio en avatar y enlaces de noticias.
- Pendiente: captcha en el registro si llegan bots; mover pg_net fuera del esquema public.

## Idea · Avatares desbloqueables (por desarrollar)
- Cambiar la foto de perfil por avatares que vas descubriendo según tus artistas favoritos: cada artista (o su equipo) los crea y se desbloquean por escuchar, reseñar o coleccionar sus discos.
- Se conecta con «Recompensas y lealtad»: avatares exclusivos por nivel de fan, ediciones limitadas por lanzamiento o evento.
- Por decidir: quién diseña los avatares (artistas verificados, sellos o el equipo), reglas para desbloquear y cómo se muestran en el perfil y en la tarjeta para compartir.

## Más adelante (del plan original)
- Playlists de canciones exportables; sincronización con plataformas vía API; registro automático de escuchas (Last.fm / Apple Music; Spotify al alcanzar su escala requerida).
- Créditos detallados (productores, ingenieros) y páginas por persona.
- Curadores verificados, listas editoriales, estadísticas, resumen anual compartible, valor de mercado de la colección (Discogs), préstamos de discos, importar/exportar colección.
- Suscripción Pro / Patrón (pago por la web; revisar reglas de las tiendas).
- App nativa en TestFlight / Google Play (Google y Apple Sign-In nativos, escáner con la cámara del teléfono).
