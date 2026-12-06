import cors from '@fastify/cors';
import {
  answerGeneralChat,
  assembleChatEvidence,
  attendanceEvidence,
  chat,
  classifySentence,
  createEmbeddingProvider,
  declarationTitle,
  factcheckSpokenSentence,
  getAttendance,
  judgeEvidence,
  loadAttendanceRankingEvidence,
  models,
  personIdsNamed,
  resetLlmClient,
  screenSentence,
  searchKb,
  suggestSentenceSource,
  verifyChatMessage,
  wantsAttendanceData,
  type SearchKbHit,
} from '@veria/agents';
import {
  billEvidence,
  readBills,
  readBill,
  storeBill,
  CHILE_NEWS_KB_ID,
  POLLS_KB_ID,
  findPersonPolls,
  createDb,
  findPersonNews,
  findPersonPosts,
  findPatrimonyEvidence,
  findPersonPatrimony,
  findStatements,
  kbs,
  mergeHits,
  parties,
  persons,
  readCuratedXPosts,
  recentPersonNewsEvidence,
  recentStatements,
  sanityCounters,
  saveDeclaration,
  sources,
  storeChileSource,
  terms,
  type Db,
} from '@veria/db';
import type { FactcheckKind, PatrimonyDeclaration, Persona, SentenceScreen, SpokenFactcheck, SpokenFactcheckEvent } from '@veria/shared';
import { personaSchema, SPOKEN_FACTCHECK_STREAM, VERIFICATION_MESSAGE_LIMIT } from '@veria/shared';
import { count, eq, sql as dsql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { PassThrough, Readable } from 'node:stream';
import Fastify, { type FastifyInstance } from 'fastify';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { createBillImporter, fetchLegislativeDocument } from '../../../scripts/ingest/bill-snapshot.mjs';
import { confirmsBillTitle, mentionedBulletins, officialBillCandidates, storeMissingWebBill, summarizeWebBill } from './bill-web.js';
import { registerBillRoutes } from './bill-routes.js';
import { getDeployInfo } from './deploy-info.js';
import { fetchFileTableRows, listFileTableTotals } from './dev-files.js';
import { fetchDevTableRows, listDevTableTotals, parseDevTableName } from './dev-tables.js';
import type { Env } from './env.js';
import { convergenceDemoAnswer, isConvergenceQuestion } from './convergence-demo.js';
import { formatError } from './errors.js';
import { searchOfficialEvidence } from './firecrawl.js';
import { runGeneralTools } from './general-chat-tools.js';
import { politicianMentions, profileEvidence } from './politician-chat.js';
import { elevenLabsApiKey, requestSttToken } from './stt.js';
import {
  assertPlayableSource,
  lookupYouTubeVod,
  VodError,
  youtubeVideoId,
  type VodSource,
} from './vod.js';

export type AppDeps = {
  fetch?: typeof fetch;
  findPersonPatrimony?: (personId: string) => Promise<PatrimonyDeclaration | null>;
  screenSentence?: (text: string) => Promise<SentenceScreen>;
  classifySentence?: (text: string) => Promise<boolean>;
  suggestSentenceSource?: (text: string) => Promise<string>;
  factcheckSpokenSentence?: (
    text: string,
    personId?: string,
    onWebSearch?: () => void,
    allowWebSearch?: boolean,
  ) => Promise<SpokenFactcheck>;
  saveDeclaration?: (input: {
    personId: string;
    nombre: string;
    cargo: string;
    sentences: string[];
  }) => Promise<{ id: string; title: string }>;
  resolveVod?: (videoId: string) => Promise<VodSource>;
};

const SANITY_PERSON_ID = '22222222-2222-2222-2222-222222222222';
const SANITY_COUNTER_ID = 'demo';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const factcheckBodySchema = z.object({
  text: z.string().min(1),
  speakerId: z.string().uuid().optional(),
  kbId: z.string().optional(),
});

const chatBodySchema = z.object({
  message: z.string().trim().min(1).max(VERIFICATION_MESSAGE_LIMIT),
  previousClaim: z.string().trim().min(1).max(VERIFICATION_MESSAGE_LIMIT).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(VERIFICATION_MESSAGE_LIMIT),
      }),
    )
    .max(8)
    .optional(),
  mode: z.enum(['general', 'politico']).default('general'),
  personId: z.string().uuid().optional(),
  allowWebSearch: z.boolean().optional(),
});

async function storeFirecrawlHits(
  db: Db,
  hits: SearchKbHit[],
  opts: { personId?: string; speakerName?: string } = {},
) {
  await Promise.all(
    hits.map(async (hit) => {
      // Laws and ministry docs stay institutional; other kinds may point at a politician.
      const aboutPerson = hit.kind !== 'law' && hit.kind !== 'ministry_doc';
      await storeChileSource(
        db,
        {
          id: hit.sourceId,
          title: hit.title,
          kind: hit.kind,
          url: hit.url,
          body: hit.content,
          publishedAt: hit.publishedAt,
          authorityTier: hit.authorityTier,
          metadata: {
            ingestedBy: 'firecrawl',
            retrievedAt: new Date().toISOString(),
            ...(aboutPerson && opts.personId ? { personId: opts.personId } : {}),
            ...(aboutPerson && opts.speakerName ? { nombre: opts.speakerName } : {}),
          },
        },
        [hit.content],
      );
    }),
  );
}

const politicoParamsSchema = z.object({
  id: z.string().uuid(),
});

const patrimonyQuestion = /patrimonio|patrimonial|(?:declaraci[oó]n|declar[oó]).{0,45}(?:intereses|bienes|deuda)|inmuebles?|veh[ií]culos?|sociedades?|pasivos?|deudas?|grav[aá]menes|aval[uú]o|instrumentos financieros|acciones declaradas/i;

function resolveKbsDir(): string {
  return path.resolve(__dirname, '../../../data/kbs');
}

export async function buildApp(env: Env, deps: AppDeps = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === 'production' ? 'info' : 'debug',
      redact: [
        'req.headers.authorization',
        'ANTHROPIC_API_KEY',
        'MISTRAL_API_KEY',
        'VELUM_API_KEY',
        'EMBEDDING_API_KEY',
        'ELEVENLABS_API_KEY',
        'FIRECRAWL_API_KEY',
      ],
    },
  });

  const corsOrigins = env.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  await app.register(cors, {
    origin: corsOrigins.includes('*') ? true : corsOrigins,
  });

  app.get('/health', async () => ({ status: 'ok', service: 'veria-api' }));

  /** Smoke LLM on the running service (uses env keys; never returns the key). */
  app.get('/sanity-llm', async (_req, reply) => {
    const deploy = getDeployInfo();
    const resolved = models();
    const keyPresent =
      resolved.provider === 'velum'
        ? Boolean(env.VELUM_API_KEY)
        : resolved.provider === 'anthropic'
          ? Boolean(env.ANTHROPIC_API_KEY)
          : Boolean(env.MISTRAL_API_KEY);

    if (!keyPresent) {
      return reply.status(503).send({
        ok: false,
        provider: resolved.provider,
        models: resolved,
        error: `Missing API key for provider ${resolved.provider}`,
        deploy,
        checkedAt: new Date().toISOString(),
      });
    }

    try {
      resetLlmClient();
      const replyText = await chat(
        [
          { role: 'system', content: 'Respondé en una sola frase corta en español.' },
          { role: 'user', content: 'Decí solo: VerIA LLM OK' },
        ],
        { model: 'fast', maxTokens: 512 },
      );
      return reply.send({
        ok: true,
        provider: resolved.provider,
        models: resolved,
        reply: replyText,
        deploy,
        checkedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      return reply.status(503).send({
        ok: false,
        provider: resolved.provider,
        models: resolved,
        error: formatError(err),
        deploy,
        checkedAt: new Date().toISOString(),
      });
    }
  });

  app.get('/sanity-check', async (_req, reply) => {
    const deploy = getDeployInfo();

    if (!env.DATABASE_URL) {
      return reply.status(503).send({
        ok: false,
        databaseConnected: false,
        error: 'DATABASE_URL is not set',
        checkedAt: new Date().toISOString(),
        deploy,
      });
    }

    const { db, sql } = createDb(env.DATABASE_URL);
    try {
      await sql`SELECT 1 AS ok`;

      await db
        .insert(persons)
        .values({
          id: SANITY_PERSON_ID,
          nombre: 'Sanity Check Probe',
          externalIds: { purpose: 'sanity-check', source: 'GET /sanity-check' },
        })
        .onConflictDoUpdate({
          target: persons.id,
          set: {
            nombre: 'Sanity Check Probe',
            externalIds: {
              purpose: 'sanity-check',
              source: 'GET /sanity-check',
              lastSeenAt: new Date().toISOString(),
            },
          },
        });

      await db
        .insert(sanityCounters)
        .values({ id: SANITY_COUNTER_ID, value: 0 })
        .onConflictDoNothing();

      const [counter] = await db
        .select()
        .from(sanityCounters)
        .where(eq(sanityCounters.id, SANITY_COUNTER_ID))
        .limit(1);

      const [kbCount] = await db.select({ value: count() }).from(kbs);
      const [personCount] = await db.select({ value: count() }).from(persons);
      const [sourceCount] = await db.select({ value: count() }).from(sources);

      const kbRows = await db.select().from(kbs).limit(5);
      const personRows = await db.select().from(persons).limit(5);

      return reply.send({
        ok: true,
        databaseConnected: true,
        checkedAt: new Date().toISOString(),
        deploy,
        counter: {
          id: SANITY_COUNTER_ID,
          value: counter?.value ?? 0,
          updatedAt: counter?.updatedAt?.toISOString() ?? null,
        },
        probe: {
          id: SANITY_PERSON_ID,
          nombre: 'Sanity Check Probe',
        },
        counts: {
          kbs: kbCount?.value ?? 0,
          persons: personCount?.value ?? 0,
          sources: sourceCount?.value ?? 0,
        },
        samples: {
          kbs: kbRows,
          persons: personRows,
        },
      });
    } catch (err: unknown) {
      const message = formatError(err);
      return reply.status(503).send({
        ok: false,
        databaseConnected: false,
        error: message || 'DB connection failed (is Postgres running? docker compose up -d)',
        checkedAt: new Date().toISOString(),
        deploy,
      });
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

  app.post('/sanity-check/increment', async (_req, reply) => {
    if (!env.DATABASE_URL) {
      return reply.status(503).send({
        ok: false,
        error: 'DATABASE_URL is not set',
      });
    }

    const { db, sql } = createDb(env.DATABASE_URL);
    try {
      await db
        .insert(sanityCounters)
        .values({ id: SANITY_COUNTER_ID, value: 0 })
        .onConflictDoNothing();

      const [updated] = await db
        .update(sanityCounters)
        .set({
          value: dsql`${sanityCounters.value} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(sanityCounters.id, SANITY_COUNTER_ID))
        .returning();

      return reply.send({
        ok: true,
        counter: {
          id: SANITY_COUNTER_ID,
          value: updated?.value ?? 0,
          updatedAt: updated?.updatedAt?.toISOString() ?? null,
        },
      });
    } catch (err: unknown) {
      const message = formatError(err);
      return reply.status(503).send({ ok: false, error: message });
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

  const preferFiles =
    env.VERIA_DATA_SOURCE === 'files' ||
    (env.VERIA_DATA_SOURCE === 'auto' && !env.DATABASE_URL);

  app.get('/dev/tables', async (_req, reply) => {
    if (preferFiles || env.VERIA_DATA_SOURCE === 'files') {
      const tables = await listFileTableTotals();
      return reply.send({
        ok: true,
        source: 'files',
        note: 'Leyendo data/processed (sin Postgres). Set VERIA_DATA_SOURCE=postgres + docker compose up -d para BD real.',
        tables,
      });
    }

    if (!env.DATABASE_URL) {
      return reply.status(503).send({
        ok: false,
        error: 'DATABASE_URL is not set (and VERIA_DATA_SOURCE=postgres)',
      });
    }

    const { db, sql } = createDb(env.DATABASE_URL);
    try {
      const tables = await listDevTableTotals(db);
      return reply.send({ ok: true, source: 'postgres', tables });
    } catch (err: unknown) {
      const message = formatError(err);
      if (env.VERIA_DATA_SOURCE === 'auto') {
        const tables = await listFileTableTotals();
        return reply.send({
          ok: true,
          source: 'files',
          note: `Postgres falló (${message}). Fallback a data/processed.`,
          tables,
        });
      }
      return reply.status(503).send({ ok: false, error: message });
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

  app.get('/dev/tables/:name', async (req, reply) => {
    const name = parseDevTableName(
      typeof (req.params as { name?: string }).name === 'string'
        ? (req.params as { name: string }).name
        : '',
    );
    if (!name) {
      return reply.status(404).send({ ok: false, error: 'Unknown table' });
    }

    const query = z
      .object({
        limit: z.coerce.number().int().min(1).max(50).default(5),
        offset: z.coerce.number().int().min(0).default(0),
      })
      .safeParse(req.query);

    if (!query.success) {
      return reply.status(400).send({ ok: false, error: 'Invalid query', details: query.error.flatten() });
    }

    const { limit, offset } = query.data;

    const sendRows = (
      source: 'postgres' | 'files',
      total: number,
      rows: Record<string, unknown>[],
      note?: string,
    ) =>
      reply.send({
        ok: true,
        source,
        note,
        name,
        total,
        limit,
        offset,
        rows,
        hasMore: offset + rows.length < total,
      });

    if (preferFiles || env.VERIA_DATA_SOURCE === 'files') {
      const { total, rows } = await fetchFileTableRows(name, limit, offset);
      return sendRows('files', total, rows);
    }

    if (!env.DATABASE_URL) {
      return reply.status(503).send({
        ok: false,
        error: 'DATABASE_URL is not set (and VERIA_DATA_SOURCE=postgres)',
      });
    }

    const { db, sql } = createDb(env.DATABASE_URL);
    try {
      const { total, rows } = await fetchDevTableRows(db, name, limit, offset);
      return sendRows('postgres', total, rows);
    } catch (err: unknown) {
      const message = formatError(err);
      if (env.VERIA_DATA_SOURCE === 'auto') {
        const { total, rows } = await fetchFileTableRows(name, limit, offset);
        return sendRows('files', total, rows, `Postgres falló (${message}). Fallback a data/processed.`);
      }
      return reply.status(503).send({ ok: false, error: message });
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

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

  app.post('/stt/token', async (_req, reply) => {
    const apiKey = elevenLabsApiKey(env);
    if (!apiKey) {
      return reply.status(503).send({
        error: 'ELEVENLABS_API_KEY no está configurada. La transcripción en vivo queda deshabilitada.',
      });
    }

    const result = await requestSttToken(apiKey, deps.fetch ?? fetch);
    if (!result.ok) return reply.status(502).send({ error: result.error });
    reply.header('Cache-Control', 'no-store');
    return reply.send({ token: result.token });
  });

  const vodCache = new Map<string, { source: VodSource; at: number }>();
  const vodTtlMs = 30 * 60 * 1000;

  async function loadVod(videoId: string, fresh = false): Promise<VodSource> {
    const hit = vodCache.get(videoId);
    if (!fresh && hit && Date.now() - hit.at < vodTtlMs) return hit.source;
    const source = await (deps.resolveVod ?? lookupYouTubeVod)(videoId);
    assertPlayableSource(source);
    vodCache.set(videoId, { source, at: Date.now() });
    return source;
  }

  app.get('/vod/resolve', async (req, reply) => {
    const query = z.object({ url: z.string().trim().min(1) }).safeParse(req.query);
    if (!query.success) {
      return reply.status(400).send({ error: 'Pasá la URL del video.' });
    }
    const videoId = youtubeVideoId(query.data.url);
    if (!videoId) {
      return reply.status(400).send({ error: 'Esa URL de YouTube no es válida.' });
    }
    try {
      const source = await loadVod(videoId);
      return reply.send({
        videoId: source.videoId,
        title: source.title,
        durationSec: source.durationSec,
        videoType: source.video.contentType,
        audioType: source.audio.contentType,
      });
    } catch (err) {
      const status = err instanceof VodError ? err.status : 502;
      const error = err instanceof Error ? err.message : 'No se pudo abrir el video.';
      return reply.status(status).send({ error });
    }
  });

  app.get('/vod/:videoId/media', async (req, reply) => {
    const params = z.object({ videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/) }).safeParse(req.params);
    const query = z.object({ track: z.enum(['video', 'audio']) }).safeParse(req.query);
    if (!params.success || !query.success) {
      return reply.status(400).send({ error: 'Pedido inválido.' });
    }

    const fetchImpl = deps.fetch ?? fetch;
    const rangeHeader = req.headers.range;
    const range = Array.isArray(rangeHeader) ? rangeHeader[0] : rangeHeader;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      let source: VodSource;
      try {
        source = await loadVod(params.data.videoId, attempt > 0);
      } catch (err) {
        const status = err instanceof VodError ? err.status : 502;
        const error = err instanceof Error ? err.message : 'No se pudo abrir el video.';
        return reply.status(status).send({ error });
      }

      const track = source[query.data.track];
      const headers = new Headers();
      if (range) headers.set('Range', range);
      let upstream: Response;
      try {
        upstream = await fetchImpl(track.url, { headers });
      } catch {
        return reply.status(502).send({ error: 'No se pudo leer el video.' });
      }

      if ((upstream.status === 403 || upstream.status === 410) && attempt === 0) {
        vodCache.delete(params.data.videoId);
        continue;
      }
      if (!upstream.ok && upstream.status !== 206) {
        return reply.status(502).send({ error: 'YouTube no entregó el video.' });
      }
      if (!upstream.body) {
        return reply.status(502).send({ error: 'YouTube no entregó el video.' });
      }

      const contentType = upstream.headers.get('content-type') ?? track.contentType;
      reply.header('Content-Type', contentType);
      reply.header('Accept-Ranges', upstream.headers.get('accept-ranges') ?? 'bytes');
      reply.header('Cache-Control', 'private, max-age=3600');
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) reply.header('Content-Range', contentRange);
      const contentLength = upstream.headers.get('content-length');
      if (contentLength) reply.header('Content-Length', contentLength);
      reply.header('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type');
      reply.code(upstream.status);
      return reply.send(Readable.fromWeb(upstream.body));
    }

    return reply.status(502).send({ error: 'YouTube no entregó el video.' });
  });

  const sentenceBodySchema = z.object({
    text: z.string().trim().min(1).max(1000),
  });

  app.post('/sentences/screen', async (req, reply) => {
    const body = sentenceBodySchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Invalid body', details: body.error.flatten() });
    }
    try {
      const result = await (deps.screenSentence ?? screenSentence)(body.data.text);
      return reply.send(result);
    } catch {
      return reply.status(502).send({ error: 'No se pudo clasificar la oración.' });
    }
  });

  app.post('/sentences/check', async (req, reply) => {
    const body = sentenceBodySchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Invalid body', details: body.error.flatten() });
    }
    try {
      const checkable = await (deps.classifySentence ?? classifySentence)(body.data.text);
      req.log.info({ text: body.data.text, checkable }, 'voz: clasificación');
      return reply.send({ checkable });
    } catch (err) {
      req.log.error({ err, text: body.data.text }, 'voz: clasificación falló');
      return reply.status(502).send({ error: 'No se pudo clasificar la oración.' });
    }
  });

  const factcheckSentenceSchema = z.object({
    text: z.string().trim().min(1).max(1000),
    personId: z.string().uuid().optional(),
    speakerName: z.string().trim().min(1).max(120).optional(),
    allowWebSearch: z.boolean().optional(),
  });

  async function retrieveFactcheckHits(text: string, kinds: FactcheckKind[], personId?: string) {
    if (!env.DATABASE_URL) return [];
    const { db, sql } = createDb(env.DATABASE_URL);
    try {
      const ownPosts = kinds.includes('social_post') && Boolean(personId);
      const ownAttendance = kinds.includes('serve_record') && Boolean(personId);
      const kbKinds = kinds.filter(
        (kind) =>
          kind !== 'statement' &&
          !(kind === 'social_post' && ownPosts) &&
          !(kind === 'serve_record' && ownAttendance),
      );
      // Official transcripts and press releases can establish a past public remark.
      if (kinds.includes('statement') && !kbKinds.includes('ministry_doc')) kbKinds.push('ministry_doc');
      if (kinds.includes('statement') && !kbKinds.includes('chamber_session')) kbKinds.push('chamber_session');
      const documents = await searchKb({ query: text, kinds: kbKinds, topK: 5, includeFirecrawl: true }, db);
      const statements =
        kinds.includes('statement') && personId
          ? await findStatements(db, { query: text, personIds: [personId], limit: 3 })
          : [];
      const posts =
        ownPosts && personId ? await findPersonPosts(db, { query: text, personId, limit: 3 }) : [];
      const attendance =
        ownAttendance && personId
          ? await getAttendance({ personId }, db).then((row) => (row ? [attendanceEvidence(row)] : []))
          : [];
      return [...attendance, ...statements, ...posts, ...documents];
    } finally {
      await sql.end({ timeout: 5 });
    }
  }

  app.post('/sentences/factcheck', async (req, reply) => {
    const body = factcheckSentenceSchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Invalid body', details: body.error.flatten() });
    }
    if (!env.DATABASE_URL && !deps.factcheckSpokenSentence) {
      return reply.status(503).send({ error: 'La base de evidencia no está disponible.' });
    }
    const { text, personId, speakerName, allowWebSearch } = body.data;
    const firecrawlKey = env.FIRECRAWL_API_KEY;
    const databaseUrl = env.DATABASE_URL;
    const useWeb = allowWebSearch === true && Boolean(firecrawlKey && databaseUrl);
    const check = async (onWebSearch?: () => void) => {
      const result = deps.factcheckSpokenSentence
        ? await deps.factcheckSpokenSentence(text, personId, onWebSearch, allowWebSearch === true)
        : await factcheckSpokenSentence(
            text,
            (kinds) => retrieveFactcheckHits(text, kinds, personId),
            chat,
            speakerName,
            useWeb ? {
              async search(claim) {
                onWebSearch?.();
                return searchOfficialEvidence(firecrawlKey!, claim, deps.fetch ?? fetch);
              },
              async index(hits) {
                const { db, sql } = createDb(databaseUrl!);
                try {
                  await storeFirecrawlHits(db, hits, { personId, speakerName });
                } catch {
                  req.log.warn('voz: no se pudo indexar toda la evidencia web');
                } finally {
                  await sql.end({ timeout: 5 });
                }
              },
            } : undefined,
          );
      req.log.info(
        {
          checkable: result.checkable,
          label: result.checkable ? result.label : undefined,
          kinds: result.checkable ? result.kinds : undefined,
          webSearch: result.checkable ? result.webSearch : undefined,
        },
        'voz: factcheck',
      );
      return result;
    };
    if (req.headers.accept === SPOKEN_FACTCHECK_STREAM) {
      const stream = new PassThrough();
      const send = (event: SpokenFactcheckEvent) => {
        if (!stream.destroyed) stream.write(`${JSON.stringify(event)}\n`);
      };
      void check(() => send({ type: 'web_search' }))
        .then((result) => send({ type: 'result', result }))
        .catch((err: unknown) => {
          req.log.error({ err }, 'voz: factcheck falló');
          send({ type: 'error' });
        })
        .finally(() => stream.end());
      return reply.type(SPOKEN_FACTCHECK_STREAM).header('Cache-Control', 'no-store').send(stream);
    }
    try {
      return reply.send(await check());
    } catch (err) {
      req.log.error({ err }, 'voz: factcheck falló');
      return reply.status(502).send({ error: 'No se pudo verificar la oración.' });
    }
  });

  app.post('/sentences/source', async (req, reply) => {
    const body = sentenceBodySchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Invalid body', details: body.error.flatten() });
    }
    try {
      const source = await (deps.suggestSentenceSource ?? suggestSentenceSource)(body.data.text);
      return reply.send({ source });
    } catch {
      return reply.status(502).send({ error: 'No se pudo elegir la fuente.' });
    }
  });

  async function storeSpokenDeclaration(input: {
    personId: string;
    nombre: string;
    cargo: string;
    sentences: string[];
  }): Promise<{ id: string; title: string }> {
    const publishedAt = new Date();
    const id = `decl-${randomUUID()}`;
    const title = declarationTitle(input.nombre, publishedAt);
    const embeddings = await createEmbeddingProvider().embed(input.sentences);
    const { db, sql } = createDb(env.DATABASE_URL!);
    try {
      await saveDeclaration(db, { ...input, id, title, embeddings, publishedAt });
      return { id, title };
    } finally {
      await sql.end({ timeout: 5 });
    }
  }

  const declarationBodySchema = z.object({
    personId: z.string().uuid(),
    nombre: z.string().trim().min(1).max(200),
    cargo: z.string().trim().min(1).max(200),
    sentences: z.array(z.string().trim().min(1).max(2000)).min(1).max(200),
  });

  app.post('/declarations', async (req, reply) => {
    const body = declarationBodySchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Invalid body', details: body.error.flatten() });
    }
    if (!env.DATABASE_URL && !deps.saveDeclaration) {
      return reply.status(503).send({ error: 'La base de evidencia no está disponible.' });
    }
    try {
      const saved = deps.saveDeclaration
        ? await deps.saveDeclaration(body.data)
        : await storeSpokenDeclaration(body.data);
      return reply.send(saved);
    } catch {
      return reply.status(502).send({ error: 'No se pudo guardar la declaración.' });
    }
  });

  registerBillRoutes(app, env.DATABASE_URL);

  app.get('/politicos/:id/noticias', async (req, reply) => {
    const params = politicoParamsSchema.safeParse(req.params);
    if (!params.success) return reply.status(400).send({ error: 'Identificador inválido.' });
    if (!env.DATABASE_URL) return reply.status(503).send({ error: 'Las noticias no están disponibles.' });
    const { db, sql } = createDb(env.DATABASE_URL);
    try {
      return await findPersonNews(db, params.data.id);
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

  app.get('/politicos/:id/publicaciones', async (req, reply) => {
    const params = politicoParamsSchema.safeParse(req.params);
    if (!params.success) return reply.status(400).send({ error: 'Identificador inválido.' });
    const posts = await readCuratedXPosts();
    return posts
      .filter((post) => post.personId === params.data.id)
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || b.postId.localeCompare(a.postId));
  });

  app.get('/politicos/:id/encuestas', async (req, reply) => {
    const params = politicoParamsSchema.safeParse(req.params);
    if (!params.success) return reply.status(400).send({ error: 'Identificador inválido.' });
    if (!env.DATABASE_URL) return reply.status(503).send({ error: 'Las encuestas no están disponibles.' });
    const { db, sql } = createDb(env.DATABASE_URL);
    try {
      return await findPersonPolls(db, params.data.id);
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

  app.get('/politicos/:id/asistencias', async (req, reply) => {
    const params = politicoParamsSchema.safeParse(req.params);
    if (!params.success) return reply.status(400).send({ error: 'Identificador inválido.' });
    const attendance = await getAttendance({ personId: params.data.id });
    if (!attendance) return reply.status(404).send({ error: 'No hay asistencia indexada para este perfil.' });
    return attendance;
  });

  app.get('/politicos/:id/patrimonio', async (req, reply) => {
    const params = politicoParamsSchema.safeParse(req.params);
    if (!params.success) return reply.status(400).send({ error: 'Identificador inválido.' });
    const databaseUrl = env.DATABASE_URL;
    if (!databaseUrl && !deps.findPersonPatrimony) {
      return reply.status(503).send({ error: 'La base de evidencia no está disponible.' });
    }
    const connection = databaseUrl && !deps.findPersonPatrimony ? createDb(databaseUrl) : null;
    try {
      const declaration = connection
        ? await findPersonPatrimony(connection.db, params.data.id)
        : await deps.findPersonPatrimony?.(params.data.id);
      if (!declaration) return reply.status(404).send({ error: 'No hay una declaración patrimonial disponible.' });
      return declaration;
    } finally {
      await connection?.sql.end({ timeout: 5 });
    }
  });

  app.post('/chat', async (req, reply) => {
    const body = chatBodySchema.safeParse(req.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Invalid body', details: body.error.flatten() });
    }

    const { message, mode, personId, previousClaim, allowWebSearch } = body.data;
    if (mode === 'general' && isConvergenceQuestion(message)) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      return reply.send({ mode, personId: null, ...convergenceDemoAnswer() });
    }
    if (mode === 'politico' && !personId) {
      return reply.status(400).send({ error: 'Selecciona un perfil para iniciar el chat.' });
    }
    if (!env.DATABASE_URL) {
      return reply.status(503).send({ error: 'La base de evidencia no está disponible.' });
    }
    const firecrawlKey = env.FIRECRAWL_API_KEY;
    const requested = mentionedBulletins(message);
    const requestedBill = requested.length === 1 ? requested[0] : undefined;
    const useWeb = allowWebSearch === true && Boolean(firecrawlKey || requestedBill);
    const { db, sql } = createDb(env.DATABASE_URL);
    try {
      const people = await db
        .select({
          id: persons.id,
          nombre: persons.nombre,
          externalIds: persons.externalIds,
          party: parties.nombre,
          offices: dsql<string | null>`(
            select string_agg(distinct ${terms.cargo}, ' · ' order by ${terms.cargo})
            from ${terms} where ${terms.personId} = ${persons.id}
          )`,
        })
        .from(persons)
        .leftJoin(parties, eq(parties.abbreviation, dsql<string>`${persons.externalIds}->>'partido'`));
      const roster = people.filter((person) => person.externalIds?.pais === 'CL');
      const profile = mode === 'politico' ? roster.find((person) => person.id === personId) : undefined;
      if (mode === 'politico' && !profile) {
        return reply.status(404).send({ error: 'No encontramos ese perfil en la nómina.' });
      }
      const previousPeople = previousClaim ? politicianMentions(previousClaim, roster).ids : [];
      const knownPeople = profile ? [...new Set([profile.id, ...previousPeople])] : [];
      const mentions = profile ? politicianMentions(message, roster, knownPeople) : undefined;
      if (mentions?.ambiguous.length) {
        const { text, ids } = mentions.ambiguous[0]!;
        const names = roster.filter((person) => ids.includes(person.id)).map((person) => person.nombre);
        return reply.send({
          mode,
          personId,
          reply: `¿A quién te refieres con «${text}»? En la nómina aparecen ${new Intl.ListFormat('es-CL', { type: 'disjunction' }).format(names)}.`,
          claim: null,
          verdict: null,
          sources: [],
        });
      }
      const webFallback = !useWeb
        ? undefined
        : {
            async search(claim: { sentence: string; speakerName?: string; pastSpeech: boolean }) {
              const fetcher = deps.fetch ?? fetch;
              const ids = politicianMentions(claim.sentence, roster, knownPeople).ids;
              const subjects = ids.length ? ids : profile ? [profile.id] : [];
              const importBill = async (bulletin: string, confirmTitle = false) => {
                try {
                  const deadline = AbortSignal.timeout(16_000);
                  const bill = await storeMissingWebBill(bulletin, {
                    find: (id) => readBill(db, id),
                    load: async (id) => {
                      const importer = await createBillImporter({
                        fetchDocument: (url) => fetchLegislativeDocument(url, fetcher, deadline),
                      });
                      const snapshot = await importer.read(id);
                      return importer.editorialIds.includes(id) ? snapshot : summarizeWebBill(snapshot);
                    },
                    save: (snapshot) => storeBill(db, snapshot),
                  }, confirmTitle ? (snapshot) => confirmsBillTitle(snapshot, `${message} ${claim.sentence}`) : undefined);
                  return bill ? billEvidence([bill], `${bulletin} ${message} ${claim.sentence}`, subjects) : [];
                } catch (error) {
                  req.log.warn({ bulletin, message: formatError(error) }, 'chat: no se pudo cargar el proyecto desde la fuente oficial');
                  return [];
                }
              };

              if (requestedBill) {
                const legislation = await importBill(requestedBill);
                if (legislation.length) return legislation;
              }
              if (!firecrawlKey) return [];
              const external = await searchOfficialEvidence(firecrawlKey, claim, fetcher);
              if (!requested.length && /\b(?:proyecto de ley|moci[oó]n|bolet[ií]n)\b/i.test(`${message} ${claim.sentence}`)) {
                const candidates = officialBillCandidates(external);
                if (candidates.length === 1) {
                  return [...await importBill(candidates[0]!, true), ...external];
                }
              }
              return external;
            },
            async index(hits: SearchKbHit[]) {
              try {
                await storeFirecrawlHits(db, hits.filter((hit) => hit.sourceId.startsWith('firecrawl-')), {
                  personId: profile?.id ?? personId,
                  speakerName: profile?.nombre,
                });
              } catch {
                req.log.warn('chat: no se pudo indexar toda la evidencia web');
              }
            },
          };

      if (mode === 'general') {
        const answer = await answerGeneralChat(
          { message, history: body.data.history },
          (calls) => runGeneralTools(db, calls, roster, message),
          chat,
          webFallback,
        );
        req.log.info(
          { mode, verdict: answer.verdict, webSearch: answer.webSearch, claim: answer.claim },
          'chat: general',
        );
        return reply.send({ mode, personId: null, ...answer });
      }

      const candidates = [...new Set([...(mentions?.ids ?? []), ...previousPeople])];
      const answer = await verifyChatMessage(
        {
          message,
          ...(previousClaim ? { previousClaim } : {}),
          ...(profile
            ? {
                profile: profile.nombre,
                namedPeople: roster.filter((person) => candidates.includes(person.id)).map((person) => person.nombre),
              }
            : {}),
        },
        async (query) => {
          if (useWeb && requestedBill && !await readBill(db, requestedBill)) return [];
          const asked = `${message}\n${query}`;
          const wantsPatrimony = patrimonyQuestion.test(asked);
          const attendanceRank = wantsAttendanceData(asked)
            ? await loadAttendanceRankingEvidence(asked)
            : [];
          const wantsPolls = /encuest|sondeo|criteria|cadem|pulso ciudadano|\bcep\b|aprobaci[oó]n|desaprob|aprueba|credibil|popularidad|evaluaci[oó]n|imagen (?:positiva|negativa)|conocimiento|lo conoce|la conoce/i.test(
            `${message} ${query}`,
          );
          const pollSearch = (ids: string[]) => wantsPolls && ids.length
            ? searchKb({ query: `${query} ${message}`, kbId: POLLS_KB_ID, personIds: ids, topK: 6 }, db)
            : [];
          const wantsBills = /bolet[ií]n|\d{4,6}-\d{2}|proyecto|vot[oóe]|votaci[oó]n|legisl[ao]|moci[oó]n|ley del mono|tramitaci[oó]n/i.test(asked);
          const retrieveBills = async (ids: string[]) => wantsBills ? billEvidence(await readBills(db), asked, ids) : [];
          const askingNews = /notici|prensa|titulares|reportaje/i.test(asked);
          const retrievePersonNews = async (ids: string[]) => {
            if (!ids.length) return [];
            const hits = await searchKb({ query, kinds: ['news'], personIds: ids, topK: 5 }, db);
            return askingNews && !hits.length ? recentPersonNewsEvidence(db, ids) : hits;
          };
          if (!profile) {
            const speakerIds = personIdsNamed(asked, people);
            const subjects = wantsPatrimony ? politicianMentions(asked, roster).ids : [];
            const named = wantsPolls || wantsBills ? politicianMentions(message, roster, previousPeople) : undefined;
            const pollIds = named?.ids.length ? named.ids : named?.ambiguous.length ? [] : previousPeople;
            const newsIds = askingNews
              ? politicianMentions(message, roster, previousPeople).ids
              : [];
            const [statements, news, ownAttendance, patrimony, polls, legislation, personNews] = await Promise.all([
              speakerIds.length ? loadStatements(db, { query, personIds: speakerIds }) : [],
              searchKb({ query, includeFirecrawl: true }, db),
              speakerIds.length && wantsAttendanceData(asked) && !attendanceRank.length
                ? Promise.all(
                    speakerIds.map(async (id) => {
                      const row = await getAttendance({ personId: id }, db);
                      return row ? attendanceEvidence(row) : null;
                    }),
                  )
                : Promise.resolve([]),
              Promise.all(subjects.map((id) => findPatrimonyEvidence(db, query, id))),
              pollSearch(pollIds),
              retrieveBills(pollIds),
              retrievePersonNews(newsIds),
            ]);
            const assembled = assembleChatEvidence({
              mode,
              statements: [
                ...ownAttendance.filter((hit): hit is NonNullable<typeof hit> => hit !== null),
                ...statements,
              ],
              news: [...legislation, ...polls, ...patrimony.flat(), ...personNews, ...news],
            });
            // Rankings answer comparative questions; keep them ahead of generic news hits.
            return attendanceRank.length
              ? [
                  ...attendanceRank,
                  ...assembled.filter(
                    (hit) => !attendanceRank.some((rank) => rank.chunkId === hit.chunkId),
                  ),
                ]
              : assembled;
          }

          // A reformulated query can keep an earlier subject, but cannot introduce new speakers.
          const queryIds = politicianMentions(query, roster, knownPeople).ids;
          const speakerIds = new Set([
            profile.id,
            ...(mentions?.ids ?? []),
            ...previousPeople.filter((id) => queryIds.includes(id)),
          ]);
          const profiles = roster.filter((person) => speakerIds.has(person.id));
          const [statements, posts, attendance, news, patrimony, polls, legislation, personNews] = await Promise.all([
            loadStatements(db, { query, personIds: [...speakerIds], recentPersonId: profile.id }),
            Promise.all(profiles.map((person) => searchKb(
              { query, scope: { socialBy: person.id }, topK: 4 },
              db,
            ))),
            wantsAttendanceData(asked) && !attendanceRank.length
              ? Promise.all(profiles.map(async (person) => {
                  const row = await getAttendance({ personId: person.id }, db);
                  return row ? attendanceEvidence(row) : null;
                }))
              : Promise.resolve([]),
            searchKb({ query, scope: 'independent', includeFirecrawl: true }, db),
            wantsPatrimony
              ? Promise.all(profiles.map(({ id }) => findPatrimonyEvidence(db, query, id)))
              : [],
            pollSearch(mentions?.ids.length ? mentions.ids : [...speakerIds]),
            retrieveBills(mentions?.ids.length ? mentions.ids : [...speakerIds]),
            retrievePersonNews([...speakerIds]),
          ]);
          const assembled = assembleChatEvidence({
            mode,
            statements: [
              ...legislation,
              ...patrimony.flat(),
              ...polls,
              ...profiles.map(profileEvidence),
              ...statements,
              ...posts.flat(),
              ...attendance.filter((hit): hit is NonNullable<typeof hit> => hit !== null),
            ],
            news: [...personNews, ...news],
          });
          return attendanceRank.length
            ? [
                ...attendanceRank,
                ...assembled.filter(
                  (hit) => !attendanceRank.some((rank) => rank.chunkId === hit.chunkId),
                ),
              ]
            : assembled;
        },
        chat,
        webFallback,
      );
      req.log.info(
        { mode, personId, verdict: answer.verdict, webSearch: answer.webSearch },
        'chat: verify',
      );
      return reply.send({ mode, personId: personId ?? null, ...answer });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'unknown';
      req.log.error({ message }, 'chat failed');
      return reply.status(502).send({ error: 'No se pudo verificar la información. Intenta de nuevo.' });
    } finally {
      await sql.end({ timeout: 5 });
    }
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

    const { text, speakerId, kbId = CHILE_NEWS_KB_ID } = body.data;
    const claim = { id: randomUUID(), text, speakerId, sourceIds: [] };
    send('step', { type: 'extract', status: 'started', text });
    send('step', { type: 'extract', status: 'done', claims: [claim] });
    const connection = env.DATABASE_URL ? createDb(env.DATABASE_URL) : null;
    try {
      const evidence = connection ? await searchKb({ query: text, kbId }, connection.db) : [];
      send('step', {
        type: 'evidence',
        status: 'done',
        claimId: claim.id,
        sourceIds: [...new Set(evidence.map((hit) => hit.sourceId))],
        sources: evidence,
        kbId,
      });
      send('step', { type: 'verdict', status: 'done', verdict: await judgeEvidence(claim, evidence) });
      send('done', { ok: true });
    } catch {
      send('done', { ok: false, error: 'No fue posible consultar o evaluar la evidencia.' });
    } finally {
      reply.raw.end();
      await connection?.sql.end({ timeout: 5 });
    }
  });

  return app;
}

async function loadStatements(
  db: ReturnType<typeof createDb>['db'],
  args: { query: string; personIds: string[]; recentPersonId?: string },
) {
  let embedding: number[] | undefined;
  try {
    const [vector] = await createEmbeddingProvider().embed([args.query]);
    embedding = vector;
  } catch {
    embedding = undefined;
  }
  const found = await findStatements(db, {
    query: args.query,
    personIds: args.personIds,
    ...(embedding ? { embedding } : {}),
    limit: 5,
  });
  if (!args.recentPersonId) return found;
  const recent = await recentStatements(db, args.recentPersonId, 6);
  return mergeHits(found, recent, 8);
}
