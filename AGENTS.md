# AGENTS.md — VerIA

## Qué es VerIA

**VerIA** es una app de **fact-checking político en vivo con IA**. El usuario (o un stream) lanza afirmaciones; el sistema extrae claims, busca evidencia en knowledge bases (leyes, docs, sesiones, noticias, encuestas, wiki), consulta un grafo de actores políticos y emite un veredicto con racional y fuentes.

Contexto: **hackathon de 24 horas (HackInfraFuturo)**. El objetivo de la demo es mostrar el flujo end-to-end funcionando, no un producto enterprise terminado.

## Principios de desarrollo (hackathon)

1. **Velocidad de demo > perfección.** Preferí stubs tipados, SSE fake y seed JSON a pipelines perfectos.
2. **Escalable en forma, simple en fondo.** Monorepo, tipos compartidos y límites claros entre paquetes — pero sin over-engineering (sin microservicios, sin auth compleja, sin colas).
3. **Monorepo pnpm** con scope `@veria/*`. Un `pnpm install`, un `pnpm typecheck`, un deploy Blueprint.
4. **TypeScript estricto en todo el stack.** Los contratos viven en `@veria/shared`.
5. **Fail fast con env.** Validar con Zod al arrancar; nunca loguear API keys.
6. **Deploy listo desde el día 0.** Render Blueprint (`render.yaml`). Local: Docker Compose **solo** para Postgres+pgvector (la app no se dockeriza).

## Estructura

```
apps/web          React + Vite — UI demo (rutas placeholder → pantallas reales)
apps/api          Fastify — HTTP + SSE factcheck + boot migrate/seed
packages/shared   Source / Claim / Verdict / Persona + Zod
packages/db       Drizzle + pgvector + migraciones + seed
packages/agents   Orquestador + especialistas (esqueleto → implementar)
data/kbs          Manifiestos de KBs
data/processed    JSON versionado para seed de demo
data/raw          Crudos (gitignored)
scripts/ingest    Ingesta offline (Python OK aquí)
```

## Cómo trabajar rápido hacia la demo

| Prioridad | Qué | Por qué |
|-----------|-----|---------|
| P0 | API `/health` + web navegable + seed en BD | Demo no se cae |
| P0 | `POST /factcheck` con SSE de pasos reales o semi-reales | Momento wow |
| P1 | Judge + evidence con Anthropic (`VERIA_MODEL_*`) | Calidad del veredicto |
| P1 | Pantalla `/demo` consumiendo el stream | Narrativa de la demo |
| P2 | Chat político / grafo `/redes` / encuesta | Extras si sobra tiempo |

**Orden sugerido para agentes de código:**

1. No romper el monorepo ni los scripts raíz (`dev`, `build`, `typecheck`, `db:migrate`, `db:seed`).
2. Extender tipos en `@veria/shared` antes de inventar shapes locales.
3. Implementar agentes en `@veria/agents` y cablearlos desde `apps/api` — no meter lógica LLM en el frontend.
4. Preferir datos en `data/processed/` para la demo en vivo (offline-first); la ingesta Python es secundaria.
5. Si algo no está listo: stub tipado + mensaje claro, nunca crash silencioso.

## Variables de entorno

Ver `.env.example`. Críticas:

- `DATABASE_URL`
- `LLM_PROVIDER` (`mistral` por defecto; también `anthropic`)
- `MISTRAL_API_KEY` (o `ANTHROPIC_API_KEY` si usás Anthropic)
- `VERIA_MODEL_JUDGE` / `VERIA_MODEL_FAST` (defaults en `packages/agents/src/config.ts`)
- `CORS_ORIGIN`, `VITE_API_URL`, `PORT`

LLM tipado para agentes: `import { chat, getLlmClient } from '@veria/agents'`.

## Deploy (Render)

No hace falta dockerizar web/api. Render:

- `veria-db` — Postgres (habilitar `CREATE EXTENSION vector`)
- `veria-api` — Node service (migrate + seed-if-empty al boot)
- `veria-web` — static Vite

Cargar `ANTHROPIC_API_KEY` (y `CORS_ORIGIN` / `VITE_API_URL`) en el dashboard (`sync: false` en el Blueprint).

## Local

```bash
docker compose up -d   # solo Postgres+pgvector
cp .env.example .env
pnpm install
pnpm db:migrate && pnpm db:seed
pnpm dev
```

## Anti-patterns (evitar en el hackathon)

- Reescribir el monorepo o renombrar paquetes a mitad de camino
- Hardcodear nombres de modelo fuera de `packages/agents/src/config.ts`
- Loguear secretos
- Bloquear la demo por falta de embeddings reales (usar placeholder / seed)
- Features nuevas sin ruta visible en la UI de demo
