/**
 * Usage: pnpm sanity:llm
 * Does not print API keys.
 */

const provider = (process.env.LLM_PROVIDER ?? 'mistral').toLowerCase();

function requireKey(name) {
  const key = process.env[name];
  if (!key) {
    console.error(`FAIL: ${name} vacío en .env (LLM_PROVIDER=${provider})`);
    process.exit(1);
  }
  console.log(`OK env: ${name} presente (len=${key.length})`);
  return key;
}

if (provider === 'velum') {
  requireKey('VELUM_API_KEY');
  console.log(`VELUM_BASE_URL=${process.env.VELUM_BASE_URL ?? '(default inkling.velum.sh/v1)'}`);
} else if (provider === 'anthropic') {
  requireKey('ANTHROPIC_API_KEY');
} else {
  requireKey('MISTRAL_API_KEY');
}

console.log(`LLM_PROVIDER=${provider}`);

const { chat, models } = await import('../packages/agents/dist/index.js');
console.log('resolved models:', models());

const reply = await chat(
  [
    { role: 'system', content: 'Respondé en una sola frase corta en español.' },
    { role: 'user', content: 'Decí solo: VerIA LLM OK' },
  ],
  // Inkling usa muchos tokens en reasoning interno; 64 suele dejar content vacío.
  { model: 'fast', maxTokens: 512 },
);

console.log('REPLY:', reply);
console.log('SANITY LLM: PASS');
