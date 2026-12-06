# AGENTS.md — VerIA

## Qué es VerIA

**VerIA** es una app de **fact-checking político en vivo con IA**. El usuario (o un stream) lanza afirmaciones; el sistema extrae claims, busca evidencia en knowledge bases (leyes, docs, sesiones, noticias, encuestas, wiki), consulta un grafo de actores políticos y emite un veredicto con racional y fuentes.

Contexto: **hackathon de 24 horas (HackInfraFuturo)**. El objetivo de la demo es mostrar el flujo end-to-end funcionando, no un producto enterprise terminado.

El ámbito editorial de VerIA es **Chile**. La KB de noticias chilenas usa el manifiesto `data/kbs/noticias-cl.json`. Los datos históricos de Uruguay son fixtures de demo.

## División de trabajo y UI (importante)

- **El aspecto visual no importa por ahora.** No invertir tiempo en diseño, animaciones, ni polish de frontend.
- **Cada desarrollador se encarga de una feature** (API, agentes, datos, grafo, chat, etc.), con contratos tipados en `@veria/shared`.
- **Después juntamos todo y hacemos la UI** unificada para la demo.
- La web sirve **solo para confirmar que las cosas funcionan**: rutas placeholder, `/sanity-check`, botones mínimos, JSON en pantalla. Suficiente con “se ve / se clickea / responde”.
- Prioridad absoluta: **sacar features adelante** (lógica, endpoints, agentes, tests), no pantallas bonitas.

## Principios de desarrollo (hackathon)

1. **Velocidad de demo > perfección.** Preferí stubs tipados, SSE fake y seed JSON a pipelines perfectos.
2. **Escalable en forma, simple en fondo.** Monorepo, tipos compartidos y límites claros entre paquetes — pero sin over-engineering (sin microservicios, sin auth compleja, sin colas).
3. **Monorepo pnpm** con scope `@veria/*`. Un `pnpm install`, un `pnpm typecheck`, un deploy Blueprint.
4. **TypeScript estricto en todo el stack.** Los contratos viven en `@veria/shared`.
5. **Fail fast con env.** Validar con Zod al arrancar; nunca loguear API keys.
6. **Deploy listo desde el día 0.** Render Blueprint (`render.yaml`). Local: Docker Compose **solo** para Postgres+pgvector (la app no se dockeriza).
7. **TDD con tests unitarios.** Toda feature nueva lleva tests unitarios *antes o junto* con la implementación (red → green → refactor). No mergear lógica de negocio sin cobertura mínima de unit tests.

## TDD / tests unitarios

- Escribí el test que define el comportamiento esperado **antes** (o en el mismo PR) de implementar.
- Preferí **unit tests** rápidos y determinísticos:
  - Zod schemas / parsers en `@veria/shared`
  - funciones puras de agentes (extractor, judge helpers, etc.)
  - mappers DB ↔ tipos compartidos
  - handlers de API con `app.inject` / mocks (sin red real ni LLM real en unit)
- LLM / red / BD: mockeá en unit tests; dejá smoke/integration aparte (`pnpm test`, `pnpm sanity:llm`, `/sanity-check`).
- Corré `pnpm test` / el `typecheck` del paquete antes de dar por terminada la feature.
- Nombres claros: `describe('judgeClaim')` / `it('returns unverifiable when evidence is empty')`.

## Estructura

```
apps/web          React + Vite — UI mínima para verificar features (no polish)
apps/api          Fastify — HTTP + SSE factcheck + boot migrate/seed
packages/shared   Source / Claim / Verdict / Persona + Zod
packages/db       Drizzle + pgvector + migraciones + seed
packages/agents   Orquestador + especialistas (esqueleto → implementar)
data/kbs          Manifiestos de KBs
data/processed    JSON versionado para seed de demo
data/raw          Crudos (gitignored)
docs/DATABASE.md  Estructura y flujo de la BBDD (OBLIGATORIO para agentes)
scripts/ingest    Ingesta offline (Python OK aquí)
```

## Base de datos — obligatorio para agentes

**Antes de tocar schema, migraciones, seed, `@veria/db`, o `data/processed/` / `data/kbs/`:**

1. Leé **[`docs/DATABASE.md`](docs/DATABASE.md)** (tablas, FKs, seed, comandos, anti-patterns).
2. Usá eso como mapa; no inventes shapes ni otro motor (no SQLite).
3. Si cambiás la BBDD o el seed, **actualizá `docs/DATABASE.md` en el mismo commit/PR**.
4. Extensión de enums / contratos → `@veria/shared` primero, después schema Drizzle + migración.

Inspección rápida en la demo: ruta web `/dev` (Postgres o fallback `data/processed` con `VERIA_DATA_SOURCE=auto|files`).

## Cómo trabajar rápido hacia la demo

| Prioridad | Qué | Por qué |
|-----------|-----|---------|
| P0 | API `/health` + web navegable + seed en BD | Demo no se cae |
| P0 | `POST /factcheck` con SSE de pasos reales o semi-reales | Momento wow |
| P0 | Unit tests de la feature que estás armando (TDD) | No romper al juntar |
| P1 | Judge + evidence con LLM (`chat` / `VERIA_MODEL_*`) | Calidad del veredicto |
| P1 | Pantalla `/demo` mínima consumiendo el stream | Narrativa de la demo |
| P2 | Chat político / grafo `/redes` / encuesta | Extras si sobra tiempo |
| P2 | UI final unificada | **Después** de juntar features |

**Orden sugerido para agentes de código:**

1. No romper el monorepo ni los scripts raíz (`dev`, `build`, `typecheck`, `db:migrate`, `db:seed`, `test`).
2. Si el trabajo toca datos/BD: leé `docs/DATABASE.md` primero; al terminar, dejalo alineado al schema.
3. Extender tipos en `@veria/shared` antes de inventar shapes locales.
4. Escribí unit tests de la feature → implementá hasta verde.
5. Implementar agentes en `@veria/agents` y cablearlos desde `apps/api` — no meter lógica LLM en el frontend.
6. Preferir datos en `data/processed/` para la demo en vivo (offline-first); la ingesta Python es secundaria.
7. UI: solo lo mínimo para probar (botón, JSON, `/sanity-check`, `/dev`). Sin rediseñar.
8. Si algo no está listo: stub tipado + mensaje claro + test que documente el contrato, nunca crash silencioso.

## Variables de entorno

Ver `.env.example`. Críticas:

- `DATABASE_URL`
- `LLM_PROVIDER` (`mistral` | `anthropic` | `velum`)
- Keys según provider: `MISTRAL_API_KEY` / `ANTHROPIC_API_KEY` / `VELUM_API_KEY`
- Velum (Inkling, OpenAI-compatible): `VELUM_BASE_URL=https://inkling.velum.sh/v1`, modelos default `inkling-2-mini`
- `VERIA_MODEL_JUDGE` / `VERIA_MODEL_FAST` (defaults en `packages/agents/src/config.ts`)
- `CORS_ORIGIN`, `VITE_API_URL`, `PORT`

LLM tipado para agentes: `import { chat, getLlmClient } from '@veria/agents'`.

Sanity LLM local: `pnpm sanity:llm`. En deploy: `GET /sanity-llm` (no loguea la key). No hace falta venv Python.

## Base de datos y knowledge base (cómo trabajar en paralelo)

Detalle de tablas y flujo: **[`docs/DATABASE.md`](docs/DATABASE.md)**. Ante cualquier cambio de BBDD, revisá y actualizá ese doc.

**Sí: cada uno en su rama → PR/merge a `main` → se junta.** No hace falta popular la KB solo editando directo en `main`.

### Flujo de ramas

1. `git checkout main && git pull`
2. `git checkout -b feat/tu-cosa` (agentes, KB, chat, grafo, etc.)
3. Trabajás ahí: código + datos en `data/` + unit tests
4. Push de la rama → PR a `main` → merge
5. Render redeploya desde `main` (a veces hace falta **Manual sync** / Approve)

### Fuente de verdad de la KB

- La verdad es el **repo** (`data/kbs/`, `data/processed/`), no la BD de Render editada a mano.
- Versioná JSON **en tu rama**; al mergear entra a `main` y queda disponible para todos.
- Evitá pelear el mismo archivo: cada uno un manifiesto/archivo distinto  
  (ej. `data/kbs/kb-leyes.json`, `data/processed/sources-noticias.json`).
- `data/raw/` es para descargas crudas (gitignored). La ingesta (`scripts/ingest/`) escribe a `processed/`.

### Cómo llega a Postgres

| Comando / momento | Qué hace |
|-------------------|----------|
| `pnpm db:migrate` | Aplica migraciones Drizzle (`packages/db/drizzle`) |
| `pnpm db:seed` | Carga `data/processed/` **si la BD está vacía** |
| Boot de `veria-api` | Migra + seed-if-empty automáticamente |

- Local: `docker compose up -d` → `pnpm db:migrate && pnpm db:seed`.
- Render: al arrancar el API corre migrate; seed solo si no hay filas en `kbs`.
- Si Render **ya tiene data** y mergeaste JSON nuevos, el seed-if-empty **no** los carga solo. Opciones de hackathon:
  - vaciar/recrear la DB free y redeploy, o
  - seed idempotente / script de upsert (si hace falta, lo agregamos), o
  - probar localmente con seed fresco.

### Qué no hacer

- No uses la BD de prod como fuente de verdad (ni inserts manuales “definitivos”).
- No commitees dumps enormes en `data/raw/`.
- No pises el mismo JSON de otro compañero en el mismo PR sin coordinar.

## Deploy (Render)

No hace falta dockerizar web/api. Render:

- `veria-db` — Postgres (habilitar `CREATE EXTENSION vector`)
- `veria-api` — Node service (migrate + seed-if-empty al boot)
- `veria-web` — static Vite

Cargar `MISTRAL_API_KEY` (y `CORS_ORIGIN` / `VITE_API_URL`) en el dashboard. Si el Blueprint no redeploya solo: **Manual sync** / Approve.

## Local

```bash
docker compose up -d   # solo Postgres+pgvector
cp .env.example .env   # pegá MISTRAL_API_KEY
pnpm install
pnpm db:migrate && pnpm db:seed
pnpm dev
pnpm test              # unit / smoke
pnpm sanity:llm        # smoke LLM (opcional)
```

## Anti-patterns (evitar en el hackathon)

- Pulir UI / CSS / animaciones antes de tener la feature funcionando y testeada
- Reescribir el monorepo o renombrar paquetes a mitad de camino
- Hardcodear nombres de modelo fuera de `packages/agents/src/config.ts`
- Loguear secretos o commitear `.env`
- Bloquear la demo por falta de embeddings reales (usar placeholder / seed)
- Features de negocio sin unit tests
- Meter lógica de agentes en el frontend
- Cambiar schema/seed sin actualizar `docs/DATABASE.md`
