import { useCallback, useEffect, useState } from 'react';

type Counter = {
  id: string;
  value: number;
  updatedAt: string | null;
};

type DeployInfo = {
  branch: string;
  commit: string | null;
  commitMessage: string | null;
  deployedAt: string;
  service: string;
};

type SanityPayload = {
  ok: boolean;
  databaseConnected: boolean;
  checkedAt?: string;
  error?: string;
  deploy?: DeployInfo;
  counter?: Counter;
  probe?: { id: string; nombre: string };
  counts?: { kbs: number; persons: number; sources: number };
  samples?: {
    kbs: Array<{ id: string; nombre: string; descripcion: string | null }>;
    persons: Array<{ id: string; nombre: string; externalIds: Record<string, string> | null }>;
  };
};

const apiBase = (import.meta.env.VITE_API_URL ?? 'http://localhost:3001').replace(/\/$/, '');
const isLocalApi = /localhost|127\.0\.0\.1/.test(apiBase);

function formatDeployedAt(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      dateStyle: 'full',
      timeStyle: 'medium',
    });
  } catch {
    return iso;
  }
}

export function SanityCheckPage() {
  const [data, setData] = useState<SanityPayload | null>(null);
  const [counter, setCounter] = useState<Counter | null>(null);
  const [loading, setLoading] = useState(true);
  const [bumping, setBumping] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const res = await fetch(`${apiBase}/sanity-check`);
      const json = (await res.json()) as SanityPayload;
      setData(json);
      setCounter(json.counter ?? null);
    } catch (err: unknown) {
      setFetchError(err instanceof Error ? err.message : String(err));
      setData(null);
      setCounter(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function increment() {
    setBumping(true);
    setWriteError(null);
    try {
      const res = await fetch(`${apiBase}/sanity-check/increment`, { method: 'POST' });
      const json = (await res.json()) as { ok: boolean; counter?: Counter; error?: string };
      if (!res.ok || !json.ok || !json.counter) {
        throw new Error(json.error ?? `HTTP ${res.status}`);
      }
      setCounter(json.counter);
    } catch (err: unknown) {
      setWriteError(err instanceof Error ? err.message : String(err));
    } finally {
      setBumping(false);
    }
  }

  return (
    <section className="page">
      <h1>Sanity check</h1>
      <p className="lede">Read + write contra Postgres (API → BD).</p>
      <p className="muted">
        API: {apiBase}/sanity-check{' '}
        <strong>({isLocalApi ? 'LOCAL' : 'RENDER / remoto'})</strong>
      </p>

      {loading && <p>Consultando…</p>}
      {fetchError && (
        <pre className="sanity-box fail">
          Fetch falló: {fetchError}
          {'\n'}
          Revisá VITE_API_URL y CORS_ORIGIN.
        </pre>
      )}

      {data && (
        <div className="sanity-stack">
          <div className="deploy-panel">
            <p className="counter-label">Último deploy del API</p>
            {data.deploy ? (
              <>
                <p className="deploy-branch">
                  rama <strong>{data.deploy.branch}</strong>
                </p>
                {data.deploy.commitMessage && (
                  <p className="deploy-message">“{data.deploy.commitMessage}”</p>
                )}
                <p className="deploy-meta">
                  commit <code>{data.deploy.commit ?? '—'}</code>
                </p>
                <p className="deploy-meta">
                  fecha/hora: <strong>{formatDeployedAt(data.deploy.deployedAt)}</strong>
                </p>
                <p className="muted">service: {data.deploy.service}</p>
              </>
            ) : (
              <p className="muted">El API aún no envía `deploy` (build viejo).</p>
            )}
          </div>

          <pre className={data.ok && data.databaseConnected ? 'sanity-box ok' : 'sanity-box fail'}>
            {data.ok && data.databaseConnected
              ? 'OK — READ: base de datos conectada'
              : `FAIL — ${data.error || 'sin detalle (¿Postgres apagado?)'}`}
          </pre>

          <div className="counter-panel">
            <div>
              <p className="counter-label">Counter mock (`sanity_counters.demo`)</p>
              <p className="counter-value">{counter?.value ?? '—'}</p>
              {counter?.updatedAt && (
                <p className="muted">updatedAt: {new Date(counter.updatedAt).toLocaleString()}</p>
              )}
            </div>
            <div className="counter-actions">
              <button
                type="button"
                className="counter-btn"
                disabled={bumping || !data.ok}
                onClick={() => void increment()}
              >
                {bumping ? 'Escribiendo…' : '+1 (WRITE)'}
              </button>
              <button
                type="button"
                className="counter-btn secondary"
                disabled={loading}
                onClick={() => void load()}
              >
                Refrescar READ
              </button>
            </div>
            {writeError && <pre className="sanity-box fail">WRITE falló: {writeError}</pre>}
          </div>

          <pre className="sanity-box">{JSON.stringify(data, null, 2)}</pre>
        </div>
      )}
    </section>
  );
}
