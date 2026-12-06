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
       ▼  pnpm db:seed  /  boot API (seed-if-empty)
   Postgres (tablas Drizzle)
       │
       ▼
   apps/api  →  agentes / factcheck / /dev / sanity-check
```

Reglas:

1. La verdad del contenido demo es el **repo** (`data/`), no inserts manuales en Render.
2. El seed **solo corre si `kbs` está vacío** (`seedIfEmpty`).
3. Cambios de forma de tablas → migraciones Drizzle; cambios de filas demo → JSON en `data/processed/`.

---

## Diagrama de tablas

La KB activa de evidencia chilena conserva el ID `kb-noticias-cl`. El manifiesto versionado define los RSS de Cooperativa y CIPER. La ingesta registra la KB al insertar la primera noticia y escribe filas en `sources` y `source_chunks` en una sola transacción. El ID de una noticia se deriva de la URL normalizada para deduplicar. La búsqueda usa texto completo en español sobre los fragmentos.

Las fuentes oficiales curadas se versionan en `data/processed/sources-oficiales-cl.json`. Cada entrada lleva un identificador fijo, URL oficial, fecha y localizador. La primera entrada resume el artículo primero transitorio de la Ley 21.561. El arranque de la API y `pnpm db:seed` cargan cada nueva entrada y su fragmento en la misma KB, incluso si la base ya tiene noticias. Los identificadores existentes se omiten al repetir la carga.

Tras aplicar las migraciones, configura `DATABASE_URL` y `VELUM_API_KEY` en `.env`. Ejecuta `pnpm news:ingest` para una pasada o `pnpm news:ingest --watch` para repetir cada 30 minutos mientras el proceso esté activo. Las pruebas del parser y de reingesta corren con `pnpm test:news`.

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

`law` · `ministry_doc` · `serve_record` · `chamber_session` · `news` · `poll` · `wiki`

Seed: `data/processed/sources.json`

#### `source_chunks`
Fragmentos para retrieval / embeddings.

| Columna | Tipo | Notas |
|---------|------|--------|
| `id` | text PK | |
| `source_id` | text FK → sources | |
| `content` | text | |
| `embedding` | vector(1024)? | pgvector; en `/dev` se omite el vector |

Hoy el seed **no** popula chunks (tabla lista para cablear ingest/embeddings).

---

### Actores / grafo político

#### `persons`
Actores (políticos, etc.). PK UUID.

| Columna | Tipo | Notas |
|---------|------|--------|
| `id` | uuid PK | |
| `nombre` | text | |
| `external_ids` | jsonb | ej. `{ "parlamento": "..." }` |

Seed: `data/processed/persons.json`

#### `parties` / `organs`
Partidos y órganos (Cámara, Senado, ministerios…). PK text. Sin seed demo aún.

#### `terms`
Mandatos / cargos de una persona en un órgano/partido.

| Columna | Tipo |
|---------|------|
| `id` | text PK |
| `person_id` | uuid FK → persons |
| `organ_id` | text? FK → organs |
| `party_id` | text? FK → parties |
| `cargo` | text |
| `start_date` / `end_date` | date? |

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

# Seed desde data/processed (si kbs vacío)
pnpm db:seed

# Generar migración nueva tras editar schema.ts
pnpm --filter @veria/db db:generate
```

Boot de `veria-api`: `ensureMigratedAndSeeded` (migrate + seed-if-empty). Si la DB no está, el API igual sirve `/health` y, con `VERIA_DATA_SOURCE=auto`, `/dev` cae a archivos.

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
8. Recordá: seed-if-empty **no** re-aplica JSON si `kbs` ya tiene filas (local o Render).

---

## Estado actual del seed demo

| Archivo | Tabla | Filas (aprox.) |
|---------|-------|----------------|
| `kbs.json` | `kbs` | ≥1 (`kb-demo-uy`) |
| `sources.json` | `sources` | ≥2 (ley + news) |
| `persons.json` | `persons` | ≥2 |
| `claims.json` | `claims` | ≥1 |
| `verdicts.json` | `verdicts` | ≥1 |
| — | `source_chunks`, grafo (`parties`/`organs`/`terms`/`relations`) | vacías / listas para poblar |

Última revisión alineada al schema en repo: mantener este doc sincronizado en cada PR de DB.
