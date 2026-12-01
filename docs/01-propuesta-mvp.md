# Gatefold: modelo de datos y pantallas del MVP (propuesta v1)

Estado: **aprobada con cambios (v1.2, 1 dic 2026). Bloque 1 implementado.**

## Cambios acordados (v1.1)

| Tema | Decisión |
|---|---|
| Nombre de la app | **Gatefold** (antes B-Side), por las portadas que se abren como libro. El diseño gira en torno a abrir y cerrar la funda: la bienvenida y la pantalla de carga muestran la funda abriéndose y el vinilo saliendo; el perfil es un gatefold abierto (datos a la izquierda, Top 4 a la derecha, unidos por el lomo); el onboarding avanza por "Lado A / Lado B". La página de álbum (bloque 2) se abrirá como gatefold con la lista de canciones adentro. |
| Nombres | Las "carpetas" se llaman **Colecciones** (`collections`). La colección física se llama **Estante** (`shelf_items`) para no confundir ambos conceptos. |
| Perfiles privados | **Sí, desde el MVP.** Cada persona elige. Una cuenta privada muestra solo su encabezado (nombre, foto, bio, contadores); diario, reseñas, colecciones, estante y Top 4 los ven solo los seguidores aprobados. Seguir a una cuenta privada crea una solicitud (`follow_requests`). Al volverse pública, se aceptan las pendientes. Las calificaciones privadas sí cuentan en el promedio anónimo del álbum. |
| Acceso | **Apple + Google + correo con código de 6 dígitos** (sin contraseñas ni enlaces mágicos). |
| Web mínima | **Sí, en el MVP**: perfiles, colecciones y reseñas compartidas, solo lectura (bloque 7). |
| Cobro de Pro | Intentar cobro por la web y ajustar cuando aparezcan las limitaciones reales de las tiendas. No bloquea el MVP. |

> Las secciones de abajo conservan el texto original ("carpetas", `folders`, `collection_items`). La fuente de verdad del esquema son las migraciones en `supabase/migrations/`.
Stack: Expo (React Native + Expo Router) · Supabase (Postgres, Auth, Storage, Edge Functions).

---

## 0. Decisiones de fondo

| # | Decisión | Por qué |
|---|---|---|
| D1 | **Álbum = "release group" de MusicBrainz**; **edición = "release"**. | Calificaciones, reseñas y carpetas van al álbum como obra. La colección física apunta a una edición concreta (prensaje, país, número de catálogo). Si se mezclan, el promedio de *OK Computer* se reparte entre 40 ediciones. |
| D2 | IDs internos `uuid`; `mbid` y `discogs_id` son columnas únicas opcionales. | Deja entrar álbumes que no están en MusicBrainz (Discogs o captura manual) sin romper llaves. |
| D3 | **Catálogo bajo demanda** (caché local): un álbum se importa la primera vez que alguien lo busca o lo toca. | MusicBrainz limita a ~1 petición por segundo por IP y exige un User-Agent identificable. No se puede pegarle desde cada celular. Todo pasa por Edge Functions con cola y caché. |
| D4 | Calificación guardada como **entero 1 a 10** (medias estrellas). | Sin errores de punto flotante; 7 = ★★★½. No existe el 0. |
| D5 | **Calificación vigente separada del diario.** `ratings` guarda la calificación actual; cada escucha (`listens`) guarda una copia de la calificación de ese momento. | Igual que Letterboxd: re-escuchas con calificaciones distintas sin perder el historial, y un promedio por álbum que cuenta a cada usuario una sola vez. |
| D6 | Feed **fan-out on read**: una tabla `activities` + índice `(actor_id, created_at)`. | Simple y suficiente hasta cientos de miles de usuarios. Se cambia a fan-out on write solo si hace falta. |
| D7 | Datos privados de la colección (precio, lugar de compra) en **tabla aparte** con RLS solo para el dueño. | La RLS de Postgres funciona por fila, no por columna. Separarlos evita fugas por error. |
| D8 | Código y base de datos en inglés; interfaz en español con i18n desde el día 1. | La expansión a mercados en inglés ya está en el plan. |
| D9 | El cliente **solo lee** el catálogo. Solo las Edge Functions (service role) lo escriben. | Evita que un usuario edite metadatos o portadas. |

---

## 1. Modelo de datos

Convenciones: `id uuid pk default gen_random_uuid()`, `created_at timestamptz default now()`. Extensiones: `citext`, `pg_trgm`, `unaccent`.

### 1.1 Catálogo (compartido; lo escriben las Edge Functions)

**`artists`**
| campo | tipo | nota |
|---|---|---|
| id | uuid | |
| mbid | uuid unique null | |
| discogs_id | int unique null | |
| name, sort_name | text | |
| disambiguation | text null | "banda de Monterrey" vs. otro con el mismo nombre |
| last_synced_at | timestamptz | |

**`albums`** (release group)
| campo | tipo | nota |
|---|---|---|
| id | uuid | |
| mbid | uuid unique null | release-group MBID |
| discogs_master_id | int null | |
| title | text | |
| artist_credit | text | texto mostrado, p. ej. "Natalia Lafourcade & Los Macorinos" |
| primary_type | enum `album, ep, single, broadcast, other` | |
| secondary_types | text[] | compilation, live, soundtrack, remix… |
| release_date | date null | |
| release_date_precision | enum `year, month, day` | MusicBrainz a veces solo trae el año |
| cover_url, cover_thumb_url | text null | Cover Art Archive (`/release-group/{mbid}/front-500` y `-250`) |
| genres | text[] | géneros y etiquetas de MusicBrainz |
| canonical_release_id | uuid null → releases | edición de la que sale la lista de canciones |
| tracklist | jsonb | `[{disc, pos, title, length_ms}]` copiado de la edición canónica |
| search_text | text generated | `unaccent(lower(title ‖ ' ' ‖ artist_credit))` + índice GIN trigram |
| last_synced_at | timestamptz | se re-sincroniza cada ~30 días cuando alguien lo visita |

**`album_artists`**: `album_id, artist_id, position, join_phrase` · pk `(album_id, position)`.

**`releases`** (ediciones)
| campo | tipo | nota |
|---|---|---|
| id | uuid | |
| album_id | uuid → albums | |
| mbid | uuid unique null | |
| discogs_release_id | int unique null | |
| format | enum `vinyl, cd, cassette, digital, other` | |
| format_detail | text | "2×LP, 180 g, gatefold" |
| variant | text null | color o variante (dato de Discogs) |
| country, label, catalog_number | text null | |
| barcode | text null | índice; EAN-13/UPC-A sin espacios |
| release_date | date null | |
| last_synced_at | timestamptz | |

**`album_links`**: enlaces a plataformas
| campo | tipo | nota |
|---|---|---|
| album_id | uuid → albums | pk `(album_id, platform)` |
| platform | enum `spotify, apple_music, amazon_music, youtube_music, deezer, tidal` | Bandcamp y SoundCloud después |
| url | text | URL universal `https://…` (abre la app si está instalada) |
| external_id | text null | |
| source | enum `musicbrainz, deezer_api, itunes_api, odesli, manual` | |
| is_search_fallback | bool | `true` = es una búsqueda, no el disco exacto; la interfaz lo indica |
| checked_at | timestamptz | |

**`album_stats`** (lo mantienen triggers; nadie lo escribe a mano)
`album_id pk, ratings_count, ratings_sum, ratings_hist int[10], listens_count, reviews_count, collectors_count, updated_at`.
Promedio = `ratings_sum / ratings_count / 2`.

### 1.2 Usuarios y relaciones

**`profiles`** (1 a 1 con `auth.users`)
| campo | tipo | nota |
|---|---|---|
| id | uuid pk → auth.users | |
| username | citext unique | `^[a-z0-9_.]{3,20}$`, lista de nombres reservados |
| display_name, bio, location | text | bio ≤ 300 caracteres |
| avatar_url | text null | Supabase Storage, bucket `avatars` |
| preferred_platform | enum (igual que `album_links.platform`) null | |
| role | enum `user, curator, staff` default `user` | la columna existe desde ya; los curadores verificados llegan en la fase 2 |
| collection_public | bool default true | |
| locale | text default `es-MX` | |

**`profile_favorites`** (Top 4): `user_id, position smallint check 1..4, album_id` · pk `(user_id, position)` · unique `(user_id, album_id)`.

**`follows`**: `follower_id, followee_id, created_at` · pk compuesta · `check follower_id <> followee_id`.

**`blocks`**: `blocker_id, blocked_id, created_at` · pk compuesta.

**`reports`**: `id, reporter_id, target_type enum(review, comment, folder, profile), target_id, reason, status enum(open, actioned, dismissed), created_at`.

> Bloquear y reportar es **obligatorio** para que Apple apruebe apps con contenido generado por usuarios (guía 1.2). Por eso va en el MVP.

### 1.3 Diario, calificaciones y reseñas

**`ratings`** (calificación vigente)
`user_id, album_id, value smallint check 1..10, updated_at` · pk `(user_id, album_id)`.

**`listens`** (diario)
| campo | tipo | nota |
|---|---|---|
| id | uuid | |
| user_id, album_id | uuid | |
| listened_on | date | default hoy; se puede cambiar |
| is_relisten | bool | se sugiere `true` si ya hay escuchas previas |
| rating | smallint null | copia de la calificación en ese momento |
| listened_via | enum `streaming, vinyl, cd, cassette, other` null | une lo físico y lo digital: "lo escuché en vinilo" |
| tags | text[] | etiquetas personales ("para lluvia") |
| created_at | | índice `(user_id, listened_on desc)` |

**`reviews`**
| campo | tipo | nota |
|---|---|---|
| id | uuid | |
| user_id, album_id | uuid | |
| listen_id | uuid unique null → listens | la reseña cuelga de una escucha, como en Letterboxd |
| body | text | texto plano con saltos de línea en el MVP; texto enriquecido e imágenes en la fase 2 |
| likes_count, comments_count | int | contadores desnormalizados (triggers) |
| created_at, edited_at | | |

Un usuario puede tener varias reseñas del mismo álbum (una por re-escucha).

**`review_likes`**: `user_id, review_id, created_at` · pk compuesta.
**`review_comments`**: `id, review_id, user_id, body, created_at, deleted_at`.

### 1.4 Carpetas

**`folders`**
| campo | tipo | nota |
|---|---|---|
| id | uuid | |
| owner_id | uuid → profiles | |
| title, description | text | |
| slug | text | unique `(owner_id, slug)` → `gatefold.app/u/ana/c/shoegaze-esencial` |
| visibility | enum `public, unlisted, private` | `unlisted` = solo con el enlace |
| is_ranked | bool | muestra números (#1, #2…) |
| items_count, likes_count | int | triggers |
| created_at, updated_at | | |

**`folder_items`**
`id, folder_id, album_id, position text, note text null, added_by uuid, created_at` · unique `(folder_id, album_id)`.
`position` es un índice fraccionario (p. ej. "a0", "a0V"): mover un disco reescribe una sola fila.
`added_by` deja lista la función de carpetas colaborativas.

**`folder_likes`**: `user_id, folder_id, created_at`.

*Fase 2 (sin cambiar lo anterior):* `folder_collaborators(folder_id, user_id, role)`.

### 1.5 Colección física

**`collection_items`**
| campo | tipo | nota |
|---|---|---|
| id | uuid | |
| user_id | uuid | |
| album_id | uuid → albums | obligatorio |
| release_id | uuid null → releases | la edición exacta, si se identificó |
| status | enum `owned, wishlist` | la lista de deseos vive en la misma tabla |
| format | enum `vinyl, cd, cassette, digital` | se copia de la edición si existe |
| edition_note | text null | "rojo translúcido, reedición 2019" cuando no hay edición identificada |
| media_condition, sleeve_condition | enum Goldmine `M, NM, VG+, VG, G+, G, F, P` null | |
| notes | text null | públicas |
| added_via | enum `search, barcode, photo` | |
| created_at | | se permiten varias copias del mismo álbum |

**`collection_items_private`** (RLS: solo el dueño)
`item_id pk → collection_items, purchased_on date, purchased_where text, price_paid numeric(10,2), currency char(3) default 'MXN', private_notes text`.

*Fase 2:* `loans(item_id, borrower_name, borrower_user_id null, loaned_on, returned_on)`; importación CSV/Discogs; valor de mercado.

### 1.6 Actividad y notificaciones

**`activities`** (la escriben triggers `security definer`, nunca el cliente)
| campo | tipo | nota |
|---|---|---|
| id | bigint identity | |
| actor_id | uuid | |
| verb | enum `logged, added_to_collection, added_to_wishlist, created_folder, added_to_folder, followed` | |
| album_id | uuid null | |
| subject_id | uuid | listen / collection_item / folder / profile |
| meta | jsonb | p. ej. `{rating: 8, review_id, is_relisten}` |
| is_public | bool | se hereda del objeto (una carpeta privada no aparece) |
| created_at | | índice `(actor_id, created_at desc)` |

Una sola acción de "registrar" (escucha + calificación + reseña) produce **una** actividad `logged`, no tres. El feed muestra: *"Ana escuchó y calificó ★★★★½ y reseñó Mañana (Cuco)"*.

Consulta del feed: actividades de las personas que sigo, menos bloqueos, `is_public`, con paginación keyset por `(created_at, id)`.

**`notifications`**: `id, recipient_id, actor_id, type enum(follow, review_like, review_comment, folder_like), subject_id, read_at, created_at`.
**`push_tokens`**: `user_id, expo_token, platform, updated_at` (Expo Notifications).

### 1.7 Resumen de RLS

| tabla | lectura | escritura |
|---|---|---|
| catálogo (`albums`, `releases`, `artists`, `album_links`, `album_stats`) | todos | solo service role |
| `profiles`, `profile_favorites`, `follows` | todos (menos bloqueados) | solo el dueño |
| `ratings`, `listens`, `reviews` | todos (menos bloqueados) | solo el dueño |
| `folders`, `folder_items` | `public` y `unlisted` (por id o slug) o el dueño | el dueño (colaboradores en fase 2) |
| `collection_items` | dueño, o todos si `collection_public` | el dueño |
| `collection_items_private` | solo el dueño | solo el dueño |
| `activities` | `is_public` o el actor | nadie (triggers) |
| `notifications` | el destinatario | nadie (triggers); el destinatario solo marca `read_at` |

### 1.8 Diagrama

```mermaid
erDiagram
  profiles ||--o{ follows : sigue
  profiles ||--o{ profile_favorites : "Top 4"
  profiles ||--o{ ratings : califica
  profiles ||--o{ listens : registra
  profiles ||--o{ reviews : escribe
  profiles ||--o{ folders : crea
  profiles ||--o{ collection_items : tiene
  albums ||--o{ releases : ediciones
  albums ||--o{ album_links : "abre en"
  albums ||--|| album_stats : agrega
  albums ||--o{ album_artists : ""
  artists ||--o{ album_artists : ""
  listens ||--o| reviews : "puede tener"
  reviews ||--o{ review_likes : ""
  reviews ||--o{ review_comments : ""
  folders ||--o{ folder_items : contiene
  albums ||--o{ folder_items : ""
  collection_items }o--|| albums : ""
  collection_items }o--o| releases : "edición exacta"
  collection_items ||--o| collection_items_private : ""
```

---

## 2. Servicios (Edge Functions) y flujos de datos

| función | qué hace |
|---|---|
| `catalog-search?q=` | 1) busca en `albums` local (trigram + unaccent); 2) si hay pocos resultados, consulta la búsqueda de release-groups de MusicBrainz por una cola global (1 req/s) y devuelve resultados "ligeros" sin guardarlos todavía. |
| `catalog-album/:mbid` | importa o actualiza el álbum: artistas, edición canónica, lista de canciones, portada. Encola `resolve-links`. |
| `resolve-links/:album_id` | cascada: relaciones URL de MusicBrainz → API pública de Deezer (por UPC o texto) → iTunes Search/Lookup (por UPC) → **Odesli/song.link** a partir de la primera URL encontrada para sacar Spotify, Tidal, YouTube Music y Amazon → si todo falla, URL de búsqueda en cada plataforma (`is_search_fallback = true`). El resultado se guarda y no se vuelve a pedir. |
| `barcode-lookup?code=` | MusicBrainz `barcode:` → si no hay resultado, búsqueda por código de barras en Discogs (con token) → devuelve ediciones candidatas para confirmar. |
| `album-editions/:album_id` | lista las ediciones (MusicBrainz y Discogs) para elegir la copia exacta al agregarla a la colección. |

**Flujo: escanear un vinilo**
`expo-camera` (EAN-13/UPC-A) → `barcode-lookup` → el usuario confirma la edición → se crean `releases` y `albums` si no existían → `collection_items` (status `owned`, `added_via barcode`) → actividad `added_to_collection`.

**Flujo: abrir en mi plataforma**
Botón principal = `preferred_platform`. Si hay enlace exacto se abre con `Linking.openURL(url)`; el enlace universal abre la app nativa. Si solo hay búsqueda, el botón dice "Buscar en Spotify". Un menú secundario muestra las 6 plataformas.

Notas de términos de uso (revisar antes de lanzar):
- **MusicBrainz**: datos centrales CC0; exige User-Agent con contacto y ~1 req/s. A escala conviene un espejo propio con sus dumps.
- **Cover Art Archive**: imágenes con derechos de sus dueños; se enlazan, no se re-alojan.
- **Discogs**: la API requiere token y atribución ("Datos de Discogs"); sus dumps mensuales de datos son CC0 (las imágenes no).
- **Odesli**: límite bajo sin API key; pedir key y revisar el uso comercial.

---

## 3. Pantallas del MVP

### 3.1 Navegación

Barra inferior con 5 pestañas: **Inicio · Buscar · ⊕ Registrar · Colección · Perfil**.
⊕ abre una hoja modal, no es una pantalla.

```
app/
  _layout.tsx                      # sesión, tema oscuro, i18n
  (auth)/
    welcome.tsx                    # portadas en mosaico + "Crear cuenta"
    sign-in.tsx                    # Apple · Google · correo (Apple es obligatorio si se ofrece Google en iOS)
    username.tsx
  (onboarding)/
    platform.tsx                   # elige tu plataforma predeterminada
    top4.tsx                       # elige tus 4 discos → perfil con identidad desde el minuto 1
    follow.tsx                     # curadores y amigos sugeridos → el feed nunca empieza vacío
  (tabs)/
    index.tsx                      # Feed
    search.tsx
    log.tsx                        # botón ⊕ → abre /log modal
    collection.tsx
    me.tsx                         # redirige a /u/[mi_username]
  album/[id]/index.tsx
  album/[id]/reviews.tsx
  album/[id]/editions.tsx
  artist/[id].tsx
  u/[username]/index.tsx           # perfil (propio o ajeno)
  u/[username]/diary.tsx
  u/[username]/reviews.tsx
  u/[username]/folders.tsx
  u/[username]/collection.tsx
  u/[username]/followers.tsx · following.tsx
  u/[username]/c/[slug].tsx        # carpeta (la ruta coincide con la URL pública)
  review/[id].tsx
  folder/new.tsx · folder/[id]/edit.tsx
  collection/[itemId].tsx
  (modals)/
    log.tsx                        # registrar escucha
    add-to-folder.tsx
    add-to-collection.tsx
    scan.tsx
    share.tsx                      # vista previa de la tarjeta + compartir
  notifications.tsx
  settings/
    index.tsx · profile.tsx · privacy.tsx · blocked.tsx · account.tsx (exportar datos, eliminar cuenta)
```

### 3.2 Pantallas

| pantalla | contenido | datos |
|---|---|---|
| **Feed** | Tarjetas de actividad con portada grande, estrellas y extracto de la reseña. Me gusta en línea. Si está vacío: sugerencias de a quién seguir. | `activities` + `follows` |
| **Buscar** | Campo único (álbumes / personas), botón de escáner, búsquedas recientes. Debajo: populares esta semana (de `album_stats`). | `catalog-search`, `profiles` |
| **Álbum** | Portada a todo lo ancho con color dominante de fondo; título, artista, año, tipo. **Botón "Escuchar en {plataforma}"** + menú con todas. Acciones: Registrar · Calificar (estrellas en línea) · Carpeta · Colección. Promedio + histograma de 10 barras. "Tus amigos" (sus calificaciones). Reseñas populares. Lista de canciones. "Lo tienen N personas". | `albums`, `album_links`, `album_stats`, `ratings`, `reviews` |
| **Registrar** (modal) | Álbum (preseleccionado o buscador), fecha, ¿re-escucha?, cómo lo escuchaste (streaming/vinilo/CD/casete), estrellas con medias, reseña, etiquetas. Un solo botón "Guardar". | escribe `listens`, `ratings`, `reviews` en **una** RPC transaccional `log_listen()` |
| **Reseña** | Encabezado del álbum, cuerpo, estrellas, me gusta, comentarios, compartir, reportar. | `reviews`, `review_likes`, `review_comments` |
| **Perfil** | Avatar, nombre, bio, botón Seguir. **Top 4** grande. Contadores: álbumes, este año, carpetas, seguidores/siguiendo. Pestañas: Diario · Reseñas · Carpetas · Colección. Compartir perfil. | `profiles`, `profile_favorites`, varias |
| **Diario** | Lista agrupada por mes: día, portada, estrellas, ↻ si es re-escucha, ícono de formato. | `listens` |
| **Carpetas (lista)** | Cada carpeta como un abanico de 4 portadas + título + conteo. | `folders` |
| **Carpeta** | Cuadrícula de portadas (2 o 3 columnas), números si está rankeada, nota por álbum al tocarlo, "Abrir en {plataforma}" por álbum, me gusta, compartir. | `folders`, `folder_items` |
| **Editar carpeta** | Título, descripción, visibilidad, rankeada; arrastrar para reordenar; quitar. | `folder_items.position` |
| **Colección** | Selector Tengo / Quiero. Filtros por formato. Vistas: cuadrícula y lista (el "estante" visual queda para la fase 2). FAB: Escanear · Buscar. | `collection_items` |
| **Copia** | Edición (país, sello, número de catálogo, variante), estado de disco y funda, notas; sección privada con candado (precio, fecha y lugar de compra). | `collection_items(_private)`, `releases` |
| **Escáner** (modal) | Cámara con guía; al detectar: candidatas → confirmar edición → formulario corto de estado. Salida manual: "Buscar a mano". | `barcode-lookup` |
| **Notificaciones** | Seguidores nuevos, me gusta, comentarios. | `notifications` |
| **Ajustes** | Perfil, plataforma predeterminada, colección pública/privada, bloqueados, cerrar sesión, **eliminar cuenta** (Apple lo exige dentro de la app), aviso de privacidad (LFPDPPP). | |

### 3.3 Compartir (prioridad 1)

- **Tarjetas como imagen** generadas en el teléfono (`react-native-view-shot`): reseña, carpeta (mosaico de portadas), Top 4 y perfil. Formatos 1080×1920 (historias) y 1080×1350 (feed).
- **Enlaces públicos** `gatefold.app/u/{user}`, `/u/{user}/c/{slug}`, `/review/{id}`, `/album/{id}`. Recomiendo en el MVP una **web mínima de solo lectura** (Next.js en Vercel, leyendo Supabase) con imagen Open Graph y botones a las plataformas, y que esas rutas abran la app si está instalada (universal links / app links). Sin esto, quien recibe el enlace y no tiene la app ve un error; con esto, cada enlace compartido sirve como adquisición.

---

## 4. Orden de construcción sugerido

1. **Base**: proyecto Supabase, migraciones del esquema, RLS, Auth (Apple, Google, correo), perfil y nombre de usuario.
2. **Catálogo**: `catalog-search`, `catalog-album`, `resolve-links`; pantallas Buscar y Álbum con botón a plataformas.
3. **Diario**: modal Registrar, `log_listen()`, `album_stats`, Diario, Top 4.
4. **Carpetas**: crear, reordenar, ver; tarjetas para compartir.
5. **Social**: seguir, feed, me gusta y comentarios, notificaciones push, bloquear y reportar.
6. **Colección**: agregar por búsqueda, escáner, ediciones, sección privada.
7. **Web mínima + enlaces universales**, eliminar cuenta, pulido visual, TestFlight / prueba interna en Play para la beta cerrada con curadores.

---

## 5. Decisiones pendientes

1. **Web mínima en el MVP** para que los enlaces compartidos funcionen. *Recomiendo: sí.*
2. **Perfiles privados con solicitudes de seguimiento**: *recomiendo dejarlos fuera del MVP* (Letterboxd tampoco los tiene). La privacidad va por objeto: carpetas privadas y colección privada.
3. **Métodos de acceso**: Apple + Google + correo con enlace mágico. *Recomiendo los tres.*
4. **Pagos por la web (plan de negocio)**: fuera de la tienda estadounidense, Apple en general no deja enlazar ni dirigir a pagos web desde una app que no es "reader app". En México seguramente se necesitará compra dentro de la app en iOS además de la web. Revisarlo antes de diseñar el flujo de Pro (no bloquea el MVP).
5. **Dominio**: el esquema da por hecho `gatefold.app`; ajustar cuando se confirme la marca.
