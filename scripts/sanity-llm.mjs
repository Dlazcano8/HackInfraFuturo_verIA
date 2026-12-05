/**
 * Usage: node --env-file=.env scripts/sanity-llm.mjs
 * Does not print API keys.
 */

const key = process.env.MISTRAL_API_KEY;
if (!key) {
  console.error('FAIL: MISTRAL_API_KEY vacío en .env');
  process.exit(1);
}

console.log(`OK env: MISTRAL_API_KEY presente (len=${key.length})`);
console.log(`LLM_PROVIDER=${process.env.LLM_PROVIDER ?? '(default mistral)'}`);

const { chat, models } = await import('../packages/agents/dist/index.js');
console.log('resolved models:', models());

const reply = await chat(
  [
    { role: 'system', content: 'Respondé en una sola frase corta en español.' },
    { role: 'user', content: 'Decí solo: VerIA LLM OK' },
  ],
  { model: 'fast', maxTokens: 64 },
);

console.log('REPLY:', reply);
console.log('SANITY LLM: PASS');
