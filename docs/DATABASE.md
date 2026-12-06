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
