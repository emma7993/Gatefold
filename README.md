# B-Side

Red social tipo Letterboxd para álbumes completos: diario de escucha, calificaciones con medias estrellas, reseñas, **colecciones** de discos, **estante** (vinilos, CD, casetes) y enlaces directos a cada plataforma de streaming.

```
b-side/
├── app/                 App móvil (Expo SDK 58 + Expo Router, TypeScript)
├── supabase/
│   ├── migrations/      Esquema de Postgres, RLS, triggers y RPCs
│   ├── tests/database/  Pruebas pgTAP (privacidad, diario, colecciones, estante)
│   ├── functions/       Edge Functions (Deno)
│   ├── templates/       Correo con el código de acceso
│   └── seed.sql         Datos de ejemplo para desarrollo
├── scripts/test-db.sh   Corre migraciones + pruebas en un Postgres 16 sin Docker
└── docs/                Diseño del producto y del modelo de datos
```

## Nombres en la app

| En la interfaz | En el código / BD | Qué es |
|---|---|---|
| Colecciones | `collections`, `collection_albums` | Agrupaciones de álbumes completos que arma el usuario (públicas, por enlace o privadas) |
| Estante | `shelf_items`, `shelf_items_private` | Copias físicas (y digitales) que tiene o quiere el usuario |
| Diario | `listens` | Cada escucha con fecha; las re-escuchas cuentan |
| Calificación | `ratings` (1 a 10 = ½ a 5 ★) | Calificación vigente por álbum |

## Puesta en marcha

### 1. Supabase
1. Crea un proyecto en supabase.com (región más cercana a México: `us-east-1` o `us-west-1`).
2. Instala la CLI y vincula el proyecto:
   ```bash
   npx supabase login
   npx supabase link --project-ref <ref>
   npx supabase db push          # aplica supabase/migrations
   npx supabase functions deploy delete-account
   ```
3. Acceso (Authentication → Sign In / Providers):
   - **Correo**: activado. En *Email Templates → Magic Link* pega `supabase/templates/magic_link.html` (envía un código de 6 dígitos). Configura un SMTP propio (Resend, Postmark…) antes de la beta: el de Supabase es solo para pruebas.
   - **Apple**: activa el proveedor y pon el bundle id (`app.bside.mobile`) en *Client IDs*. Requiere cuenta de Apple Developer.
   - **Google**: crea IDs de cliente OAuth (Web, iOS, Android) en Google Cloud y ponlos separados por comas en *Client IDs*; activa *Skip nonce check*.

### 2. App
```bash
cd app
cp .env.example .env.local     # URL y anon key de Supabase
npm install
npx expo start
```
- Correo funciona en Expo Go y en web.
- Apple y Google necesitan un *development build* (`npx eas-cli@latest build --profile development`), porque usan módulos nativos.

### 3. Pruebas
```bash
# con Docker + Supabase CLI
npx supabase start && npx supabase test db

# sin Docker (Postgres 16 + pgTAP instalados)
PGHOST=/tmp PGPORT=5432 PGUSER=postgres ./scripts/test-db.sh

# app
cd app && npx tsc --noEmit
```

## Estado

- [x] **Bloque 1 · Base**: esquema completo, RLS, perfiles públicos/privados con solicitudes, bloqueos, reportes, acceso con Apple/Google/correo, onboarding, perfil, ajustes, eliminar cuenta.
- [ ] Bloque 2 · Catálogo: búsqueda (MusicBrainz), página de álbum, enlaces a plataformas.
- [ ] Bloque 3 · Diario: registrar escucha, estrellas, reseñas, Top 4.
- [ ] Bloque 4 · Colecciones + tarjetas para compartir.
- [ ] Bloque 5 · Social: feed, me gusta, comentarios, notificaciones push.
- [ ] Bloque 6 · Estante: escáner de código de barras, ediciones.
- [ ] Bloque 7 · Web mínima (perfiles, colecciones y reseñas compartidas) + enlaces universales.
