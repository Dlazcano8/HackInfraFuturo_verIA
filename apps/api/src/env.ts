import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3001),
  DATABASE_URL: z.string().min(1).optional(),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  ANTHROPIC_API_KEY: z.string().optional(),
  VERIA_MODEL_JUDGE: z.string().optional(),
  VERIA_MODEL_FAST: z.string().optional(),
  EMBEDDING_PROVIDER: z.string().default('placeholder'),
  EMBEDDING_API_KEY: z.string().optional(),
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

  if (env.NODE_ENV === 'production' && !env.ANTHROPIC_API_KEY) {
    // Soft warn: hello-world / stubs boot without Anthropic. Set the key before demo day.
    console.warn(
      'WARN: ANTHROPIC_API_KEY is not set. API will start, but LLM agents will fail until you add it in Render.',
    );
  }

  return env;
}
