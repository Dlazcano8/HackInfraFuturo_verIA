/** Human-readable message from postgres.js / AggregateError / plain Error. */
export function formatError(err: unknown): string {
  if (err instanceof AggregateError) {
    const parts = (err.errors ?? [])
      .map((e) => (e instanceof Error ? e.message || e.name : String(e)))
      .filter(Boolean);
    if (parts.length > 0) return parts.join('; ');
    if (err.message) return err.message;
    return 'AggregateError (connection failed?)';
  }
  if (err instanceof Error) {
    return err.message || err.name || 'Unknown error';
  }
  return String(err);
}
