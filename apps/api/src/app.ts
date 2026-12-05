import cors from '@fastify/cors';
import type { Persona } from '@veria/shared';
import { personaSchema } from '@veria/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { Env } from './env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const factcheckBodySchema = z.object({
  text: z.string().min(1),
  speakerId: z.string().uuid().optional(),
  kbId: z.string().optional(),
});

const chatBodySchema = z.object({
  message: z.string().min(1),
  mode: z.enum(['general', 'politico']).default('general'),
  personId: z.string().uuid().optional(),
});

const politicoParamsSchema = z.object({
  id: z.string().uuid(),
});

function resolveKbsDir(): string {
  return path.resolve(__dirname, '../../../data/kbs');
}

export async function buildApp(env: Env): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === 'production' ? 'info' : 'debug',
      redact: ['req.headers.authorization', 'ANTHROPIC_API_KEY', 'EMBEDDING_API_KEY'],
    },
  });

  await app.register(cors, {
    origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
  });

  app.get('/health', async () => ({ status: 'ok', service: 'veria-api' }));

  app.get('/kbs', async (_req, reply) => {
    const dir = resolveKbsDir();
    const entries = await fs.readdir(dir);
    const manifests = await Promise.all(
      entries
        .filter((name) => name.endsWith('.json'))
        .map(async (name) => {
          const raw = await fs.readFile(path.join(dir, name), 'utf8');
          return JSON.parse(raw) as unknown;
        }),
    );
    return reply.send({ kbs: manifests });
  });

  app.get('/politicos/:id', async (req, reply) => {
    const params = politicoParamsSchema.safeParse(req.params);
    if (!params.success) {
      return reply.status(400).send({ error: 'Invalid id', details: params.error.flatten() });
    }

    const persona: Persona = personaSchema.parse({
      id: params.data.id,
      nombre: 'Persona Demo',
      externalIds: { parlamento: 'demo-001' },
      party: 'Demo',
      bio: 'Stub de perfil político para la demo VerIA.',
    });

    return reply.send(persona);
  });

  app.post('/chat', async (req, reply) => {
    const body = chatBodySchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Invalid body', details: body.error.flatten() });
    }

    const { message, mode, personId } = body.data;
    return reply.send({
      mode,
      personId: personId ?? null,
      reply:
        mode === 'politico'
          ? `Stub político: recibí tu mensaje sobre ${personId ?? 'un actor'}: “${message}”.`
          : `Stub general: “${message}”. Cableá @veria/agents para la respuesta real.`,
    });
  });

  app.post('/factcheck', async (req, reply) => {
    const body = factcheckBodySchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Invalid body', details: body.error.flatten() });
    }

    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': env.CORS_ORIGIN.split(',')[0]?.trim() ?? '*',
    });

    const send = (event: string, data: unknown) => {
      reply.raw.write(`event: ${event}\n`);
      reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    const { text, speakerId, kbId } = body.data;
    send('step', { type: 'extract', status: 'started', text });
    send('step', {
      type: 'extract',
      status: 'done',
      claims: [
        {
          id: 'claim-stub-1',
          text,
          speakerId,
          sourceIds: [],
        },
      ],
    });
    send('step', {
      type: 'evidence',
      status: 'done',
      claimId: 'claim-stub-1',
      sourceIds: ['src-news-demo'],
      kbId: kbId ?? 'kb-demo-uy',
    });
    send('step', {
      type: 'verdict',
      status: 'done',
      verdict: {
        id: 'verdict-stub-1',
        claimId: 'claim-stub-1',
        label: 'unverifiable',
        confidence: 0.4,
        rationale: 'Stub SSE — orquestador de agentes aún no implementado.',
        evidenceSourceIds: ['src-news-demo'],
      },
    });
    send('done', { ok: true });
    reply.raw.end();
  });

  return app;
}
