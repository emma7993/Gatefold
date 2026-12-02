# Gatefold

Red social tipo Letterboxd para álbumes completos. Llevas un diario de escucha, calificas con medias estrellas, escribes reseñas, armas **colecciones** de discos, administras tu **estante** (vinilos, CD, casetes) y abres cada álbum directo en tu plataforma de streaming.

El nombre viene de las portadas *gatefold*, las que se abren como un libro. El diseño sigue esa idea: la funda se abre por el lomo y sale el disco, el perfil es un gatefold abierto (tus datos a la izquierda, tu Top 4 a la derecha) y el registro avanza por "Lado A" y "Lado B".

---

## Versión en línea

**https://resilient-creponne-1e11fc.netlify.app**: ábrela en el teléfono y toca **"Probar como invitado"**.

- Se publica sola: cada cambio en la rama `main` de GitHub hace que Netlify la vuelva a armar.
- Netlify tiene configuradas tres variables: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` y `EXPO_PUBLIC_ENABLE_GUEST=1`.
- La base de datos es el proyecto de Supabase `hxxtsanertauqktoumre`, con el modo invitado activado.
- En el plan gratuito, el correo de acceso trae un **enlace** (no un código) y solo salen 2 por hora. Para la beta hay que conectar un SMTP propio (Resend) y así usar la plantilla con código.

## Probarlo en tu computadora (sin cuentas de Apple ni Google)

Todo corre en tu computadora y en tu teléfono. No necesitas crear ninguna cuenta: la base de datos corre localmente y el acceso es con correo y un código.

### Lo que necesitas instalar una sola vez

| Qué | Para qué | Dónde |
|---|---|---|
| **Node.js 20 o más nuevo** | Correr la app | nodejs.org |
| **Docker Desktop** | Correr la base de datos (Supabase) en tu computadora | docker.com/products/docker-desktop |
| **Expo Go** en tu teléfono | Abrir la app sin publicarla en ninguna tienda | App Store / Google Play |

Tu teléfono y tu computadora tienen que estar **en la misma red Wi-Fi**.

### Paso 1 · Prender la base de datos

Abre Docker Desktop y espera a que diga que está corriendo. Luego, en la carpeta del proyecto:

```bash
npx supabase start
```

La primera vez tarda unos minutos porque descarga todo. Al terminar imprime varias direcciones; vas a usar dos:

- **API URL** (`http://127.0.0.1:54321`)
- **anon key**: una clave larga, también llamada *publishable key*

Las tablas, permisos y datos de ejemplo se cargan solos.

### Paso 2 · Conectar la app

1. Averigua la IP de tu computadora en tu red:
   - Mac: *Ajustes del Sistema → Wi-Fi → Detalles*, o `ipconfig getifaddr en0`
   - Windows: `ipconfig`, en la línea "Dirección IPv4"

   Se ve como `192.168.1.23`.
2. Crea el archivo `app/.env.local` con esto, poniendo tu IP y tu clave:
   ```
   EXPO_PUBLIC_SUPABASE_URL=http://192.168.1.23:54321
   EXPO_PUBLIC_SUPABASE_ANON_KEY=la-anon-key-del-paso-1
   ```
   > Se usa la IP y no `127.0.0.1` porque el teléfono tiene que encontrar tu computadora en la red.

### Paso 3 · Abrir la app

```bash
cd app
npm install
npx expo start
```

Aparece un código QR en la terminal.

- **iPhone**: escanéalo con la cámara.
- **Android**: escanéalo desde Expo Go.

Para verla en el navegador de la computadora, presiona `w` en esa misma terminal.

### Paso 4 · Entrar

1. Toca **Continuar con correo** y escribe cualquier correo, por ejemplo `prueba@gatefold.test`.
2. El código **no llega a tu correo real**: abre **http://127.0.0.1:54324** en la computadora (el buzón de pruebas de Supabase) y ahí está.
3. Escribe el código, elige tu nombre de usuario, tu plataforma y si tu perfil es público o privado.

Para probar seguidores y cuentas privadas, entra con un segundo correo desde el navegador (`w`) y síguense entre los dos.

### Para apagar

En la terminal de la app presiona `Ctrl + C`, y para la base de datos:

```bash
npx supabase stop
```

### Si algo falla

| Síntoma | Solución |
|---|---|
| `npx supabase start` dice que Docker no está corriendo | Abre Docker Desktop y espera a que termine de arrancar. |
| El teléfono no carga la app | Comprueba que esté en el mismo Wi-Fi. También puedes usar `npx expo start --tunnel`. |
| La app abre pero no puedes entrar ("sin conexión") | Revisa que `app/.env.local` tenga la IP correcta y reinicia con `npx expo start -c`. |
| No ves el código | Ábrelo en http://127.0.0.1:54324 (en la computadora, no en el teléfono). |

> Apple y Google aparecen hasta que haya cuentas de desarrollador y una compilación propia de la app. Expo Go no basta para eso.

---

## Estructura

```
gatefold/
├── app/                 App móvil (Expo SDK 58 + Expo Router, TypeScript)
│   └── src/
│       ├── app/         Pantallas (cada archivo es una ruta)
│       ├── components/  Gatefold (funda animada), Spread (gatefold abierto), Record, UI
│       ├── auth/        Sesión y acceso (Apple, Google, correo con código)
│       ├── i18n/        Textos en español e inglés
│       └── theme.ts     Colores y tipografía
├── supabase/
│   ├── migrations/      Base de datos: tablas, permisos (RLS), triggers, funciones
│   ├── tests/database/  62 pruebas automáticas de privacidad y datos
│   ├── functions/       Funciones en el servidor (eliminar cuenta)
│   ├── templates/       Correo con el código de acceso
│   ├── seed.sql         Álbumes de ejemplo
│   └── config.jsonc     Configuración de Supabase local
├── scripts/test-db.sh   Corre las pruebas en un Postgres sin Docker
└── docs/                Diseño del producto y capturas
```

## Nombres en la app

| En la interfaz | En el código y la base de datos | Qué es |
|---|---|---|
| Colecciones | `collections`, `collection_albums` | Grupos de álbumes completos que arma cada persona (públicas, solo con enlace o privadas) |
| Estante | `shelf_items`, `shelf_items_private` | Copias físicas (y digitales) que la persona tiene o quiere |
| Diario | `listens` | Cada escucha con fecha; las re-escuchas cuentan |
| Calificación | `ratings` (1 a 10 = ½ a 5 ★) | Calificación actual de la persona para cada álbum |

## Pruebas automáticas

```bash
# lógica del catálogo (con respuestas reales guardadas en fixtures/)
node --experimental-strip-types --test supabase/functions/_shared/catalog.test.ts

# prueba en vivo contra MusicBrainz, Apple y Deezer
NODE_USE_ENV_PROXY=1 node --experimental-strip-types scripts/try-catalog.ts "ok computer" "el mal querer"
```

```bash
# con Docker
npx supabase start && npx supabase test db

# sin Docker (Postgres 16 + pgTAP)
PGHOST=/tmp PGPORT=5432 PGUSER=postgres ./scripts/test-db.sh

# revisión de tipos de la app
cd app && npx tsc --noEmit
```

## Más adelante: publicarlo en internet

Cuando quieras que otras personas lo prueben sin tu computadora:

1. Crea un proyecto en supabase.com (plan gratuito).
2. Corre `npx supabase link --project-ref <ref>` y luego `npx supabase db push`.
3. Corre `npx supabase functions deploy delete-account`.
4. En *Authentication → Email Templates → Magic Link*, pega `supabase/templates/magic_link.html`. Configura un SMTP propio (Resend, Postmark) antes de la beta.
5. Apple: activa el proveedor con el bundle id `app.gatefold.mobile` (requiere Apple Developer).
6. Google: pon los IDs de cliente OAuth (Web, iOS y Android) separados por comas y activa *Skip nonce check*.
7. Para una beta cerrada en teléfonos: `npx eas-cli@latest build` → TestFlight / prueba interna de Google Play.

## Estado

- [x] **Bloque 1 · Base**: base de datos completa con permisos, perfiles públicos y privados con solicitudes, bloqueos, reportes, acceso con Apple/Google/correo, onboarding, perfil, ajustes, eliminar cuenta, diseño gatefold.
- [x] **Bloque 2 · Catálogo**: búsqueda de discos (MusicBrainz, reordenada por popularidad) y de personas, página de álbum que se abre como gatefold con el Lado A adentro, enlaces exactos a Apple Music y Deezer (y Spotify cuando MusicBrainz lo tiene), búsqueda directa en las demás plataformas, calificaciones y canciones.
- [x] **Bloque 3 · Diario**: botón ⊕ para registrar escuchas (fecha, re-escucha, cómo lo escuchaste, medias estrellas, reseña, etiquetas), calificación rápida desde el disco, reseñas con "me gusta", diario y reseñas en el perfil, editor de Top 4. Búsqueda por **Discos · Artistas · Usuarios** con página de artista y su discografía.
- [x] **Agregar a colección**: hoja única (calificación con estrellas arrastrables, reseña, físico con escáner de código de barras, colecciones sin repetidos, "Escuchar después"), pestaña Estante con Colecciones y Físicos.
- [x] **Búsqueda tipo Spotify** (Deezer): mejor resultado, canciones, artistas, álbumes, usuarios, colecciones; discos que abren en ~1 s.
- [x] **Inicio personalizado** con cuestionario de gustos (privado; uso publicitario solo con consentimiento explícito). Barra inferior siempre visible.
- [ ] Bloque 4 · Colecciones: reordenar, editar, visibilidad y tarjetas para compartir.
- Pendientes y fases posteriores (Bandcamp, Eventos y noticias, Recompensas para fans, recomendaciones etapa 2): ver `docs/02-hoja-de-ruta.md`.
- [ ] Bloque 5 · Social: feed, me gusta, comentarios, notificaciones.
- [ ] Bloque 6 · Estante: escáner de código de barras y ediciones.
- [ ] Bloque 7 · Web mínima (perfiles, colecciones y reseñas compartidas) y enlaces universales.

> Nombre, dominio (`gatefold.app`) e identificador (`app.gatefold.mobile`) son provisionales hasta verificar la marca en el IMPI, el dominio y las tiendas.
