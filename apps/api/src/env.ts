import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3001),
  DATABASE_URL: z.string().min(1).optional(),
  /**
   * Where /dev (and local browsing) reads data from:
   * - auto: try Postgres, fall back to data/processed JSON (default in development)
   * - postgres: require DATABASE_URL
   * - files: always read data/processed (no Docker needed)
   */
  VERIA_DATA_SOURCE: z.enum(['auto', 'postgres', 'files']).default('auto'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  LLM_PROVIDER: z.enum(['mistral', 'anthropic', 'velum']).default('mistral'),
  MISTRAL_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  VELUM_API_KEY: z.string().optional(),
  VELUM_BASE_URL: z.string().optional(),
  VERIA_MODEL_JUDGE: z.string().optional(),
  VERIA_MODEL_FAST: z.string().optional(),
  EMBEDDING_PROVIDER: z.string().default('placeholder'),
  EMBEDDING_API_KEY: z.string().optional(),
  /** ElevenLabs speech-to-text. Vacío = POST /stt/token responde 503. */
  ELEVENLABS_API_KEY: z.string().optional(),
  FIRECRAWL_API_KEY: z.string().trim().optional(),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  const env = parsed.data;

  if (env.NODE_ENV === 'production') {
    if (env.LLM_PROVIDER === 'mistral' && !env.MISTRAL_API_KEY) {
      console.warn(
        'WARN: MISTRAL_API_KEY is not set. API will start, but LLM agents will fail until you add it in Render.',
      );
    }
    if (env.LLM_PROVIDER === 'anthropic' && !env.ANTHROPIC_API_KEY) {
      console.warn(
        'WARN: ANTHROPIC_API_KEY is not set. API will start, but LLM agents will fail until you add it in Render.',
      );
    }
    if (env.LLM_PROVIDER === 'velum' && !env.VELUM_API_KEY) {
      console.warn(
        'WARN: VELUM_API_KEY is not set. API will start, but LLM agents will fail until you add it in Render.',
      );
    }
    if (!env.ELEVENLABS_API_KEY?.trim()) {
      console.warn(
        'WARN: ELEVENLABS_API_KEY is not set. POST /stt/token will return 503 until you add it in Render.',
      );
    }
  }

  return env;
}
