# VerIA

Fact-checking político en vivo con IA. Monorepo TypeScript — HackInfraFuturo (24h).

> Guía para agentes / equipo: ver [`AGENTS.md`](./AGENTS.md).

## ¿Hace falta Docker?

**Para deploy en Render: no.** La app no se dockeriza. Render corre Node + static + Postgres managed vía [`render.yaml`](./render.yaml).

**Para local: sí, opcional pero recomendado** — `docker compose up -d` solo levanta Postgres+pgvector. Web y API corren con `pnpm dev`.

## Stack

| Capa | Tech |
|------|------|
| Web | React + Vite + TypeScript |
| API | Fastify + TypeScript |
| DB | PostgreSQL + pgvector (Drizzle) |
| Agents | Anthropic Claude (esqueleto) |
| Packages | `@veria/shared`, `@veria/db`, `@veria/agents` |

## Setup local

```bash
docker compose up -d
cp .env.example .env
# Seteá ANTHROPIC_API_KEY en .env

pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev
```

- API: http://localhost:3001/health  
- Web: http://localhost:5173

Para probar el **chat de verificación**, usa `LLM_PROVIDER=velum` y configura `VELUM_API_KEY` en `.env`. Ejecuta `pnpm kb:import:dipres` para cargar el ejemplo y abre [Chat de VerIA](http://localhost:5173/chat). Selecciona **Usar ejemplo de FONASA**, verifica la afirmación y pregunta de dónde sale el porcentaje. El chat conserva la última afirmación de la conversación abierta y muestra las fuentes citadas.

Una pregunta como «¿Con ese aumento FONASA podrá financiar más prestaciones?» puede mostrar **Inferencia** debajo de **No verificable** si hay evidencia relacionada pero insuficiente. El chat identifica qué dato respalda la hipótesis y qué falta para comprobarla. Si no hay evidencia relevante, muestra el veredicto sin una inferencia.

Para la demo de X, `pnpm kb:import:x-demo` carga las publicaciones curadas usando un lector simulado. Se ven en los perfiles de los cinco políticos y quedan disponibles para el chat. El comando funciona con Postgres migrado, sin token de X. El catálogo y la ruta para automatizarlo están descritos en [Base de datos](docs/DATABASE.md#demo-de-la-api-de-x).

## Scripts

| Script | Qué hace |
|--------|----------|
| `pnpm dev` | API + web |
| `pnpm build` | Build monorepo |
| `pnpm typecheck` | Typecheck |
| `pnpm db:migrate` | Migraciones |
| `pnpm db:seed` | Seed si BD vacía |
| `pnpm test` | Smoke `/health` |

## Deploy Render

1. Conectá el repo y aplicá el Blueprint (`render.yaml`).
2. Recursos: `veria-db`, `veria-api`, `veria-web`.
3. En **veria-api** cargá `ANTHROPIC_API_KEY`, `CORS_ORIGIN` (URL de la web), opcionalmente `VERIA_MODEL_*`.
4. En **veria-web** seteá `VITE_API_URL` a la URL del API y redeploy.
5. En la BD: `CREATE EXTENSION IF NOT EXISTS vector;` (el API también lo intenta al migrar).
6. El API migra al arrancar y hace seed solo si está vacía.

## Estructura

```
apps/web apps/api
packages/shared packages/db packages/agents
data/kbs data/processed data/raw
scripts/ingest
```
