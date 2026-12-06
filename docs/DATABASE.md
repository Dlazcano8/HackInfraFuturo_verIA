# Base de datos VerIA

Documento de referencia para humanos **y agentes de código**.  
Si tocás schema, migraciones, seed o `data/processed/`, **leé y actualizá este archivo en el mismo cambio**.

Fuente de schema: `packages/db/src/schema.ts`  
Migraciones: `packages/db/drizzle/`  
Seed: `packages/db/src/seed.ts` + JSON en `data/processed/`  
Tipos de dominio: `@veria/shared` (`SOURCE_KINDS`, `VERDICT_LABELS`, etc.)

---

## Qué motor usamos

- **Postgres 16 + pgvector** (local vía `docker compose`, prod en Render).
- **No usamos SQLite.** El schema depende de `vector`, enums PG y JSONB.
- ORM: **Drizzle** (`drizzle-orm` + `postgres.js`).
- Sin Docker en local: `/dev` y `VERIA_DATA_SOURCE=auto|files` pueden leer `data/processed/` como fallback (solo browse; no reemplaza Postgres para migrate/seed real).

---

## Cómo fluyen los datos

```
data/raw/          (gitignored — crudos / descargas)
       │
       ▼  scripts/ingest (opcional, Python OK)
data/processed/*.json   ← fuente de verdad versionada en git
data/kbs/*.json         ← manifiestos de knowledge bases
       │
       ▼  pnpm db:seed  /  boot API (seed-if-empty + upsert nómina CL)
   Postgres (tablas Drizzle)
       │
       ▼
   apps/api  →  agentes / factcheck / /dev / sanity-check
```

El seed demo (`kbs`, `sources`, `persons`, `claims`, `verdicts`) **solo corre si `kbs` está vacío**.
La nómina de Chile (`cl-parties.json`, `cl-organs.json`, `cl-persons.json`, `cl-terms.json`) se **upserta en cada boot y en cada `pnpm db:seed`**, aunque la base ya tenga el demo. Así un deploy a `main` la carga en Render sin vaciar la BD.

Reglas:

1. La verdad del contenido demo es el **repo** (`data/`), no inserts manuales en Render.
2. El seed demo **solo corre si `kbs` está vacío** (`seedIfEmpty`).
3. La nómina chilena se re-aplica siempre (`upsertChileRoster`), con `ON CONFLICT DO UPDATE`. No toca claims ni las personas demo.
4. Cambios de forma de tablas → migraciones Drizzle; cambios de filas demo → JSON en `data/processed/`.

---

## Diagrama de tablas

La KB activa de evidencia chilena conserva el ID `kb-noticias-cl`. El manifiesto versionado define los RSS de Cooperativa y CIPER. La ingesta registra la KB al insertar la primera noticia y escribe filas en `sources` y `source_chunks` en una sola transacción. El ID de una noticia se deriva de la URL normalizada para deduplicar. La búsqueda usa texto completo en español sobre los fragmentos. Si la consulta nombra un artículo o una disposición transitoria de la Constitución, o el número de una ley indexada y su artículo, ese fragmento se antepone al ranking. El fact-check de voz elige uno o más tipos (`law`, `news`, `chamber_session`, `ministry_doc`, `serve_record`, `social_post`, `statement`) y la búsqueda de la KB se limita a esos tipos. Las declaraciones se buscan aparte, por la persona que está hablando. Si la oración retoma algo que ese político dijo o publicó, también se buscan sus declaraciones y solo sus publicaciones de X.

Las fuentes oficiales curadas se versionan en `data/processed/sources-oficiales-cl.json`. Cada entrada lleva un identificador fijo, URL oficial, fecha y localizador. La primera entrada resume el artículo primero transitorio de la Ley 21.561. El mismo catálogo trae la Constitución Política vigente al 16 de abril de 2026: un fragmento por artículo, el artículo 19 partido por numeral y cada disposición transitoria aparte. Son `kind: law`, autoridad 5, y el texto dice que es dato duro del Decreto supremo 100. El mismo catálogo parte por artículo la Ley 21.561 (jornada de 40 horas), la Ley 20.880 (probidad), la Ley 20.285 (acceso a la información pública) y la Ley 18.603 (partidos políticos, texto refundido del DFL 4 de 2017). Cada fragmento dice que es dato duro de esa ley. El arranque de la API y `pnpm db:seed` cargan cada entrada nueva y su fragmento en la misma KB, incluso si la base ya tiene noticias. Los identificadores existentes se omiten al repetir la carga.

La muestra de X se versiona en `data/processed/publicaciones-x-cl.json`. Cada registro vincula el ID de la publicación con el UUID de la persona e incluye fecha, cuenta, resumen y una referencia de verificación. El arranque y `pnpm db:seed` indexan estos resúmenes como `social_post` con ID `x-<postId>`. El perfil los consulta mediante `GET /politicos/:id/publicaciones`. Una publicación sirve para atribuir lo que publicó la cuenta. Para comprobar los hechos se usan fuentes independientes, como la votación 52944 de la Cámara para el caso de Meza. Este catálogo es curado y se puede cargar sin un token de X.

La asistencia a sesiones de sala de diputados y senadores se versiona en `data/processed/asistencias-congreso-cl.json`. Se recolecta desde las páginas de Ficha Pública (`/persona/<slug>/asistencia`), con respaldo del JSON abierto de Congreso Visible. Cada ficha guarda presente, justificados, ausentes, tasa, detalle mensual y justificaciones. El arranque y `pnpm db:seed` la indexan como `serve_record` con ID `asistencia-<personId>` y `metadata.contentType = attendance`. El perfil la muestra con `GET /politicos/:id/asistencias`. Los agentes leen una ficha con `get_attendance` y, en chat general o de perfil, cuando la pregunta pide rankings o “más/menos inasistencias”, usan `rank_attendance` / `loadAttendanceRankingEvidence` sobre el catálogo (totales o último mes). Recargar con `pnpm kb:import:attendance`.

### Patrimonio e intereses

El importador diario de Render `veria-patrimonio` toma la nómina parlamentaria versionada y consulta la sección **Contenido de la última declaración** de Ficha Pública. Usa los rubros públicos del declarante y conserva el ID y enlace del documento de InfoProbidad, la fecha de declaración, el tipo, el cargo declarado y la fecha de la fuente cuando está publicada. El cargo consignado en el documento puede diferir del que la persona ocupa hoy. Guarda los importes con su etiqueta original y distingue un monto ausente de cero. El proveedor entrega el contenido público filtrado de InfoProbidad. [Metodología de Ficha Pública](https://fichapublica.cl/fuentes)

Cada perfil tiene una fuente `patrimonio-<personId>` en `kb-patrimonio-cl`. `metadata.declaration` contiene el detalle que sirve `GET /politicos/:id/patrimonio`. Los fragmentos por rubro alimentan el chat, que los consulta por el mismo UUID. La declaración y sus fragmentos se actualizan en una transacción. Repetir los mismos datos no duplica fuentes y una declaración anterior no sustituye a una más reciente. Un error de descarga o de formato conserva el último registro válido y queda visible en el log.

Para probar en local, ejecuta `pnpm kb:import:patrimony --person=matias-walker-prieto --person=constanza-schonhaut-soto`. Sin filtros se consulta toda la nómina. El cron usa el `DATABASE_URL` de `veria-db` y corre a las 08:00 UTC, con el mismo comando de ingesta y la configuración de producción. Se puede lanzar la primera carga con **Trigger Run** del cron en Render una vez desplegado.

### Encuestas políticas

La KB `kb-encuestas-cl` reutiliza `sources` y `source_chunks` con `kind: poll`. Guarda una fuente por serie, fecha de publicación y UUID de la persona chilena medida, junto a su URL oficial. La metadata contiene las distribuciones porcentuales, la base de cada indicador y, cuando están disponibles, las fechas de campo, la muestra total, el método, la página y un hallazgo breve atribuido a la edición. El perfil usa `GET /politicos/:id/encuestas`. El chat general y el de perfil recuperan los fragmentos por persona para preguntas de encuestas. Los agentes también pueden buscar con `searchKb({ query, kbId: 'kb-encuestas-cl', personIds })`.

El arranque de la API y `pnpm db:seed` cargan las cuatro ediciones revisadas en `data/processed/encuestas-cl.json`. El piloto cubre a José Antonio Kast Rist, Claudio Alvarado y Jorge Quiroz. Para ampliar el catálogo, usa UUID de `cl-persons.json` y registra cada indicador con la base y las cifras tal como se publicaron. En CEP, la evaluación usa la base de personas que conocen a la figura y el conocimiento usa la muestra total.

Tras configurar `DATABASE_URL` y aplicar las migraciones, `pnpm kb:import:polls` carga el catálogo y revisa los índices de Activa, Criteria, Cadem y CEP. `pnpm kb:import:polls --solo-curadas` carga solamente el catálogo. El cron `veria-encuestas` del Blueprint ejecuta la pasada diaria a las 08:15 UTC. La importación es idempotente y una extracción automática no reemplaza una edición revisada.

La extracción actual publica aprobación presidencial cuando el resumen HTML de Activa, Criteria o Cadem identifica a la persona, la fecha y porcentajes consistentes. Deja en el log como `requiere revisión` las ediciones nuevas con cifras en gráficos PDF, otro formato o un sujeto ambiguo. Esto incluye las nuevas ediciones CEP. Para publicarlas, verifica el cuadro del informe, agrega sus mediciones al catálogo y vuelve a cargarlo. La ficha y los agentes muestran el dato más reciente que tienen indexado junto a su fecha.

### Proyectos de ley y votaciones

`kb-proyectos-cl` guarda un registro `proyecto-<boletín>` en `sources`, con la ficha, hitos y votaciones en `metadata.bill` y fragmentos en `source_chunks`. No requiere una migración. El boletín une las cámaras. Cada votación conserva su ID, fecha, objeto, resultado y enlace. La ficha del proyecto, las votaciones de políticos y partidos, y el chat proyectan el mismo registro nominal. El chat cita la URL exacta de cada votación y distingue el trámite, los votos y los pronunciamientos.

`pnpm kb:import:bills` usa la Cámara como fuente directa y Ficha Pública como respaldo para la tramitación y los votos del Senado. El respaldo conserva su propia URL y etiqueta de procedencia. En la Cámara se cruza `camara_id` de la nómina y el intervalo publicado de militancia a la fecha del voto. Si un perfil actual carece de ID de la Cámara, se enlazan sus votos históricos cuando el nombre completo coincide de forma única en la nómina y en la votación. Para el Senado se muestra la agrupación que publica el respaldo. Una afiliación sin respaldo queda sin confirmar. «No votó», «Ausente», «Pareo», abstención y ausencia de un registro se distinguen. Un fallo del proveedor conserva el último registro válido.

El seed offline carga `data/processed/proyectos-cl.json` en el arranque y con `pnpm db:seed`, sin pisar filas ya actualizadas. Contiene los boletines 16397-15, 18189-14, 18912-07 y 18779-07. Este último es la moción del Senado que interpreta la Ley 19.856 para excluir de la rebaja de condena a condenados por delitos sexuales contra menores; no tiene votación de sala y el seed no lo pisa si la ingesta ya guardó una ficha más nueva. Los resúmenes, noticias y pronunciamientos revisados se mantienen en `proyectos-editorial-cl.json`. Para regenerar el snapshot desde las fuentes, corre `pnpm kb:import:bills --generar-demo`. Para refrescar solo los tres proyectos en Postgres, usa `pnpm kb:import:bills --solo-demo`. El cron `veria-proyectos` corre a las 08:30 UTC. También descubre hasta 12 boletines adicionales por pasada a partir de las votaciones y los ingresos de los últimos 30 días publicados por la Cámara.

La ingesta vincula noticias de la KB que mencionan el boletín. Opcionalmente, configura `FIRECRAWL_API_KEY` para buscar hasta dos noticias por boletín del catálogo revisado y enlazar solo páginas que identifican expresamente la iniciativa. `--sin-web` desactiva ese respaldo. Los pronunciamientos se incorporan con atribución verificada en el catálogo editorial. Las rutas son `GET /proyectos`, `GET /proyectos/:bulletin`, `GET /politicos/:id/votaciones` y `GET /partidos/:code/votaciones`.

El chat general de la landing identifica primero la misión del mensaje y elige tools (`lookup_person`, `search_kb`, `search_bills`, `search_polls`, `search_patrimony`, `search_statements`, `search_posts`, `get_attendance`, `rank_attendance`). Responde con esos fragmentos. Si no alcanzan y «Buscar en la web» está activo, recién ahí corre Firecrawl e interpreta el resultado. Si tampoco alcanza, dice que no lo sabe. La sugerencia sobre un tema de convergencia del último mes que pueda tramitarse con urgencia no pasa por el modelo: `POST /chat` responde que ese tema es el cierre de la rebaja de penas a condenados por delitos contra menores y cita la nota del 16 de noviembre, el boletín 18779-07 y la cobertura de Cooperativa sobre la acusación a Fernando Rabat. El chat de perfil sigue el flujo de verificación.

Con «Buscar en la web» activado, el chat general y el de perfil también pueden cargar un boletín ausente consultando su ficha oficial de la Cámara. Para consultas por título, Firecrawl debe identificar un único boletín en una fuente de la Cámara o el Senado y el título debe coincidir con la pregunta. El chat valida el registro con el mismo importador que el cron y lo guarda por boletín en `kb-proyectos-cl`. El proyecto queda disponible para el listado, su ficha y las consultas posteriores desde la KB. El chat guarda una explicación breve basada en el título oficial para el listado y la cabecera de la ficha. El título oficial se conserva íntegro y los refrescos de la ingesta mantienen la explicación mientras el título siga siendo el mismo. Una consulta repetida reutiliza la misma fila. Con la opción desactivada, el chat consulta los proyectos guardados.

### Demo de la API de X

Después de `pnpm db:migrate`, `pnpm kb:import:x-demo` vuelve a cargar exclusivamente las publicaciones de X. El lector simulado devuelve `data` y `meta.result_count`, con publicaciones ordenadas por ID y un filtro equivalente a `since_id`. El campo simulado `text` contiene el resumen curado. Los IDs y enlaces remiten a publicaciones reales. Para añadir un ejemplo manual, comprueba autor y fecha, registra el ID y redacta el resumen en `publicaciones-x-cl.json`. No se hace ninguna petición a X durante esta carga.

En la ficha, el widget oficial de X muestra la publicación original con las imágenes, los videos y las vistas previas desactivados. Si el widget no carga, la ficha muestra el fragmento literal opcional `excerpt` con un enlace al original. El texto indexado en la KB sigue siendo el resumen.

**Integración futura.** La vía principal para automatizar la ingesta es la [API oficial de X](https://docs.x.com/x-api/users/get-posts), con un Bearer Token de la aplicación de VerIA. El importador real resolvería cada cuenta a su ID, consultaría `GET /2/users/{id}/tweets` con `since_id`, excluiría respuestas y reposts y guardaría los seleccionados por ID. La primera carga propuesta cubre hasta 20 publicaciones por cuenta, con una consulta incremental cada hora. Antes de activar esa vía, se debe confirmar que el acceso cubra el tratamiento y la visualización del contenido, y fijar el tope de gasto. [Política de X](https://docs.x.com/developer-terms/policy) · [Precios de la API](https://docs.x.com/x-api/getting-started/pricing)

Con Postgres migrado, `pnpm news:ingest --days=7` carga una ventana móvil de siete días. Además del RSS, el comando consulta el mapa del sitio de Cooperativa y el archivo de publicaciones de CIPER. Usa la fecha de publicación para aplicar el corte, deduplica por URL y registra las omisiones por fallos del archivo. En Cooperativa conserva las notas de secciones políticas y aquellas que identifican personas de la nómina. Velum es opcional. Si no hay clave o falla el análisis, indexa extractos literales del texto que entrega el medio.

El cruce guarda los UUID de la nómina chilena en `metadata.personIds`. Una noticia puede aparecer en varios perfiles, con una sola fuente y sus fragmentos. Se busca el nombre completo o una variante inequívoca y se admite cargo con apellido cuando identifica a una sola persona. Los nombres ambiguos quedan sin atribuir. Al repetir la carga se completan vínculos de fuentes ya guardadas sin duplicarlas. Los perfiles consultan `GET /politicos/:id/noticias` y el chat busca también en la evidencia vinculada.

La carga puntual de la demo se versiona en `data/processed/noticias-semana-cl.json` con las fechas de corte, extractos, fuente y vínculos. Además de la ventana semanal incluye la nota del 16 de noviembre de 2026 sobre los proyectos que excluyen de la rebaja de condena a condenados por delitos sexuales contra menores. Para generarla, ejecuta `pnpm news:ingest --days=7 --snapshot`. Este modo usa extractos literales y guarda solo el archivo después de una pasada sin errores. El arranque de `veria-api` y `pnpm db:seed` incorporan esta selección incluso en bases con datos. Si una noticia ya existe, solo completan los vínculos que le faltan. Los reinicios reutilizan el mismo archivo sin volver a consultar los medios. Tras el deploy comprueba el log «Noticias de la carga semanal incorporadas» y verifica un perfil o el chat con búsqueda web desactivada.

Otra carga puntual puede ejecutarse como one-off job basado en `veria-api` con `node scripts/ingest/run-news.mjs --days=7`. El job hereda `DATABASE_URL`. Comprueba `inserted`, `linked`, `failed` y `archiveFailures` en el log. Las pruebas del parser y de reingesta corren con `pnpm test:news`.

### Respaldo web en Voz

Configura `FIRECRAWL_API_KEY` en el entorno de la API. En Voz y en el chat de perfil, el switch **Permite buscar en la web** envía `allowWebSearch: true` (`POST /sentences/factcheck` o `POST /chat`). El orden es KB primero; si el juez deja la afirmación incompleta / no verificable y el flag está activo, corre el pipeline único de Firecrawl. En el chat general el mismo switch (activo por defecto en la landing) dispara ese pipeline solo cuando las tools de la KB no cumplen la misión:

1. LLM (`VERIA_MODEL_FAST` / Velum) define el **objetivo** de investigación y la query de búsqueda.
2. Firecrawl busca y scrapea hasta dos páginas.
3. El mismo LLM lee cada página (infoboxes incluidos) y extrae evidencia alineada al objetivo; si no aporta, se descarta.

Si no queda evidencia usable, el veredicto sigue incompleto.

Una fuente web citada en un veredicto respaldado se indexa en `sources` / `source_chunks` de `kb-noticias-cl` con el `kind` correcto (`law` / `chamber_session` / `ministry_doc` para dominios oficiales; `news` para el resto), `authority_tier` acorde, `metadata.ingestedBy = firecrawl` y `retrievedAt`. Las leyes y documentos ministeriales no llevan `personId`. Noticias y sesiones pueden guardar `personId` / `nombre` si hay político seleccionado. El ID se deriva de la URL normalizada y del fragmento (reingesta sin duplicar). Si el scrapeo no cierra el veredicto, no se indexa.

La pantalla de Voz solicita `application/x-ndjson` para recibir el estado **Buscando fuentes en la web…** y el resultado en la misma conexión. Los clientes que solicitan JSON reciben el resultado final.

El piloto `pnpm kb:import:dipres` descarga los XML de la Ley de Presupuestos 2025 y 2026 y valida que ambos sean de presupuesto inicial. Extrae el campo `totalGastosCLP` del programa FONASA `16.02.01` en miles de pesos nominales, calcula la variación en código e indexa el comparativo con ambos enlaces. El importador solo necesita `DATABASE_URL`; Velum usa el fragmento indexado cuando responde a través de `/factcheck`. Repetir el comando conserva una sola fuente y actualiza su fragmento si cambian los datos.

```
kbs ──< sources ──< source_chunks   (embedding vector 1024)
  │
persons ──< claims ──< verdicts
  │
  └──< terms >── parties
              └── organs

relations          (grafo: from_id / to_id / type / weight)
sanity_counters    (probe R/W del hackathon)
```

Relaciones principales:

| De | A | Cómo |
|----|---|------|
| `sources.kb_id` | `kbs.id` | FK cascade |
| `source_chunks.source_id` | `sources.id` | FK cascade |
| `claims.speaker_id` | `persons.id` | FK opcional |
| `verdicts.claim_id` | `claims.id` | FK cascade |
| `terms.person_id` | `persons.id` | FK cascade |
| `terms.party_id` / `organ_id` | `parties` / `organs` | FK opcional |
| `relations.source_id` | `sources.id` | FK opcional |
| `claims.source_ids` / `verdicts.evidence_source_ids` | ids de sources | **JSONB arrays** (no FK) |

---

## Tablas (detalle)

### Knowledge base

#### `kbs`
Contenedor lógico de fuentes (ej. “Demo Uruguay 2024”).

| Columna | Tipo | Notas |
|---------|------|--------|
| `id` | text PK | ej. `kb-demo-uy` |
| `nombre` | text | |
| `descripcion` | text? | |
| `fecha_corte` | date? | cutoff de la KB |

Seed: `data/processed/kbs.json`  
Manifiesto humano: `data/kbs/*.json`

#### `sources`
Documento / pieza de evidencia dentro de una KB.

| Columna | Tipo | Notas |
|---------|------|--------|
| `id` | text PK | |
| `kb_id` | text FK → kbs | |
| `kind` | enum `source_kind` | ver abajo |
| `title` | text | |
| `body` | text | texto completo / resumen usable |
| `url` | text? | |
| `published_at` | timestamptz? | |
| `authority_tier` | int (default 3) | peso de autoridad (leyes alto, news más bajo) |
| `metadata` | jsonb | libre |

`source_kind` (`@veria/shared` → `SOURCE_KINDS`):

`law` · `ministry_doc` · `serve_record` · `chamber_session` · `news` · `poll` · `wiki` · `social_post` · `statement`

Seed: `data/processed/sources.json`

#### `source_chunks`
Fragmentos para retrieval / embeddings.

| Columna | Tipo | Notas |
|---------|------|--------|
| `id` | text PK | |
| `source_id` | text FK → sources | |
| `content` | text | |
| `embedding` | vector(1024)? | pgvector; en `/dev` se omite el vector |

Hoy el seed de demo **no** popula chunks. Las declaraciones de voz sí escriben un chunk por oración, con embedding de 1024 dimensiones.

Índices de retrieval (migración `0006_statement_indexes`):

- GIN sobre `to_tsvector('spanish', content)` para la búsqueda de texto que usan los agentes.
- B-tree de `metadata->>'personId'` para filtrar por político sin recorrer toda la KB.
- HNSW sobre `embedding` (`vector_cosine_ops`) para el vecino más cercano.

#### Declaraciones (`kind = statement`)

KB propia: `kb-declaraciones`. No se mezcla con `kb-noticias-cl`.

Cada clic en **Guardar declaración** inserta una `source` nueva (no pisa la anterior). `body` es la transcripción de las oraciones ya cerradas. `metadata` guarda `personId`, `nombre` y `cargo`. `authority_tier` es 2: se puede citar y usar como evidencia, por debajo de una ley.

`POST /declarations` recibe `{ personId, nombre, cargo, sentences }`. El chat general solo recupera declaraciones si la pregunta nombra a la persona.

`data/processed/sesiones-declaraciones-cl.json` es el snapshot de esas intervenciones. El arranque lo carga en cada boot, aunque el log diga `Database already has data; skipping seed.`: ese aviso solo salta la demo inicial. `data/processed/sesiones-bcn.json` lista las URLs que el próximo arranque en Render clasifica con Velum después de que `/health` ya responde. Si esa pasada termina bien, deja la marca `once-sesion-bcn` y los deploys siguientes no la vuelven a correr. En local se corre a mano: `pnpm kb:import:sesion --url=https://www.bcn.cl/laborparlamentaria/documento?id=<id>` lee un diario de sesiones de la BCN, de la Cámara o del Senado. Separa cada intervención, la atribuye a la nómina por el apellido paterno y el nombre de pila, y deja fuera saludos, agradecimientos y fórmulas de la mesa. Velum (`VELUM_API_KEY`, modelo rápido) decide si el resto es una opinión, un argumento o una solicitud sustantiva. Cada texto guardado es una `source` `kind: statement` en `kb-declaraciones`, con `metadata.personId`, `metadata.ingestedBy = sesion-bcn`, `metadata.session` (documento, cámara, fecha, número y epígrafe) y `metadata.bulletins`. Repetir la misma URL reemplaza las intervenciones de ese documento y no toca las declaraciones de voz. El chat las recupera con `search_statements`. `readSessionStatements(db, { documentId })` o `{ bulletin }` las devuelve juntas para armar después un resumen del debate.

El chat de cada perfil aparece debajo de las publicaciones de X en `/politicos/<UUID>#chat`. Los enlaces anteriores con `/chat?personId=<UUID>` redirigen al perfil. El chat llama a `POST /chat` con `mode: politico`, el UUID del perfil, el mensaje y la pregunta anterior si existe. Usa la nómina chilena, las declaraciones y las publicaciones de X del perfil y de las personas de la nómina identificadas en la conversación. Las declaraciones y publicaciones se filtran por `metadata.personId`. Para verificar hechos, se consulta además la KB chilena sin las publicaciones de X. El agente puede presentar una inferencia condicional con referencias y el dato que falta para confirmarla. Las menciones se resuelven por la nómina sin consultar la tabla `relations`.

---

### Actores / grafo político

#### `persons`
Actores (políticos, etc.). PK UUID.

| Columna | Tipo | Notas |
|---------|------|--------|
| `id` | uuid PK | |
| `nombre` | text | |
| `external_ids` | jsonb | ej. `{ "parlamento": "..." }` |

Seed demo: `data/processed/persons.json` (2 filas de prueba).  
Nómina Chile (upsert): `data/processed/cl-persons.json`.

#### `parties` / `organs`
Partidos y órganos (Cámara, Senado, Presidencia, ministerios). PK text.

| Columna | Tipo | Notas |
|---------|------|--------|
| `id` | text PK | |
| `nombre` | text | |
| `abbreviation` | text? | solo `parties` |
| `kind` | text? | solo `organs` |
| `logo_url` | text? | solo `parties`; URL del emblema |
| `program_emphasis` | text? | solo `parties`; percepción liberal → conservador |

Seed: `data/processed/cl-parties.json`, `data/processed/cl-organs.json`. `logo_url` vacío en Independiente (no tiene emblema). `0002_party_logo_url.sql` agrega el logo. `0003_party_program_emphasis.sql` agrega la percepción.

`program_emphasis` es una **percepción** para ordenar y mostrar porcentajes, no una medición. El eje va de más liberal a más conservador. Las claves viven en `@veria/shared` (`PROGRAM_EMPHASES`): `mas_liberal`, `liberal`, `centro`, `conservador`, `mas_conservador`. Independiente queda vacío. El PDG va en `centro` porque la percepción habitual lo ubica ahí.

| Clave | Etiqueta | Partidos |
|-------|----------|----------|
| `mas_liberal` | Más liberal | PC, FA, PAH, FRVS |
| `liberal` | Liberal | PS, PPD, PR, PL |
| `centro` | Centro | DC, DEM, PDG |
| `conservador` | Conservador | EVOP, RN, UDI, PCCH |
| `mas_conservador` | Más conservador | PREP, PNL |
| vacío | | IND |

#### `terms`
Mandatos / cargos de una persona en un órgano/partido.

| Columna | Tipo |
|---------|------|
| `id` | text PK |
| `person_id` | uuid FK → persons |
| `organ_id` | text? FK → organs |
| `party_id` | text? FK → parties |
| `cargo` | text |
| `start_date` / `end_date` | date? (fin vacío = mandato abierto) |

Seed: `data/processed/cl-terms.json`. Un diputado/senador/presidente tiene un término; un biministro tiene dos.

#### `relations`
Aristas del grafo (co-votación, afiliación, etc.).

| Columna | Tipo | Notas |
|---------|------|--------|
| `id` | text PK | |
| `from_id` / `to_id` | text | ids de nodos (convención libre por `type`) |
| `type` | text | |
| `weight` | float? | default 1 |
| `method` | text? | |
| `source_id` | text? FK → sources | evidencia de la arista |

---

### Fact-checking

#### `claims`
Afirmación extraída a verificar.

| Columna | Tipo | Notas |
|---------|------|--------|
| `id` | text PK | |
| `text` | text | |
| `speaker_id` | uuid? FK → persons | |
| `uttered_at` | timestamptz? | |
| `context` | text? | |
| `source_ids` | jsonb string[] | fuentes de origen del claim |

Seed: `data/processed/claims.json`

#### `verdicts`
Veredicto del judge sobre un claim.

| Columna | Tipo | Notas |
|---------|------|--------|
| `id` | text PK | |
| `claim_id` | text FK → claims | |
| `label` | enum `verdict_label` | ver abajo |
| `confidence` | float 0–1 | |
| `rationale` | text | |
| `evidence_source_ids` | jsonb string[] | sources usadas |
| `created_at` | timestamptz | |

`verdict_label` (`VERDICT_LABELS`):

`true` · `mostly_true` · `mixture` · `mostly_false` · `false` · `unverifiable`

Seed: `data/processed/verdicts.json`

---

### Ops / demo

#### `sanity_counters`
Contador R/W para `/sanity-check` (no es dominio de negocio).

| Columna | Tipo |
|---------|------|
| `id` | text PK (ej. `demo`) |
| `value` | int |
| `updated_at` | timestamptz |

---

## Comandos

```bash
# Local: levantar solo Postgres+pgvector
docker compose up -d

# Migraciones Drizzle
pnpm db:migrate

# Seed demo (si kbs vacío) + upsert de la nómina chilena
pnpm db:seed

# Generar migración nueva tras editar schema.ts
pnpm --filter @veria/db db:generate
```

Boot de `veria-api`: `ensureMigratedAndSeeded` (migrate + seed-if-empty + upsert de la nómina chilena). Si la DB no está, el API igual sirve `/health` y, con `VERIA_DATA_SOURCE=auto`, `/dev` cae a archivos (incluye los JSON `cl-*`).

Env relevantes (ver `.env.example`):

- `DATABASE_URL` — Postgres
- `VERIA_DATA_SOURCE` — `auto` | `postgres` | `files` (browse `/dev` sin Docker)

UI de inspección: ruta web **`/dev`** → API `GET /dev/tables` y `GET /dev/tables/:name?limit=&offset=`.

---

## Checklist para agentes (cambios de BBDD)

Antes de cambiar nada:

1. **Leé este archivo** (`docs/DATABASE.md`) y el schema actual (`packages/db/src/schema.ts`).
2. Si el cambio afecta contratos de dominio, actualizá **`@veria/shared`** primero (enums, Zod).
3. Editá `schema.ts` → generá migración (`db:generate`) → revisá SQL en `packages/db/drizzle/`.
4. Si hay filas demo nuevas/cambiadas: actualizá **`data/processed/*.json`** (y manifiestos en `data/kbs/` si aplica). Preferí archivos distintos por feature para no pisar a compañeros.
5. **Actualizá este `docs/DATABASE.md`** (tablas, columnas, seed, diagrama) en el **mismo commit/PR**.
6. Unit tests si hay mappers/parsers/helpers nuevos; `pnpm typecheck` / tests del paquete.
7. No inventes SQLite ni otro motor. No loguees `DATABASE_URL` con secrets. No trates Render como fuente de verdad.
8. Recordá: seed-if-empty **no** re-aplica el demo si `kbs` ya tiene filas (local o Render). La nómina `cl-*.json` sí se upserta en cada boot.

---

## Estado actual del seed demo

| Archivo | Tabla | Filas (aprox.) |
|---------|-------|----------------|
| `kbs.json` | `kbs` | ≥1 (`kb-demo-uy`) |
| `sources.json` | `sources` | ≥2 (ley + news) |
| `persons.json` | `persons` | 2 (demo; no se pisan) |
| `cl-persons.json` | `persons` | 228 (Chile, corte 2026-12-05) |
| `cl-parties.json` | `parties` | partidos de esa nómina |
| `cl-organs.json` | `organs` | Cámara, Senado, Presidencia y 25 ministerios |
| `cl-terms.json` | `terms` | mandatos vigentes (biministros = 2 filas) |
| `claims.json` | `claims` | ≥1 |
| `verdicts.json` | `verdicts` | ≥1 |
| — | `source_chunks`, `relations` | vacías / listas para poblar |

Corte de la nómina: **5 de diciembre de 2026**. 155 diputados (periodo 2026-2030), 50 senadores en ejercicio, presidente José Antonio Kast y el gabinete de esa fecha. Vivienda está en subrogación de Natalia Aguilar desde ese día. Fuentes y campos viven en `external_ids` de cada persona (sin RUT).

Última revisión alineada al schema en repo: mantener este doc sincronizado en cada PR de DB.
