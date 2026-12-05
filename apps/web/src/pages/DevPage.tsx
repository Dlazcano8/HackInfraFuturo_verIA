import { useCallback, useEffect, useState } from 'react';

const apiBase = (import.meta.env.VITE_API_URL ?? 'http://localhost:3001').replace(/\/$/, '');
const PAGE_SIZE = 5;

type TableSummary = { name: string; total: number };

type TablePayload = {
  ok: boolean;
  name: string;
  total: number;
  limit: number;
  offset: number;
  rows: Record<string, unknown>[];
  hasMore: boolean;
  error?: string;
};

type TableState = {
  loaded: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  total: number;
  rows: Record<string, unknown>[];
  hasMore: boolean;
};

const emptyState = (total = 0): TableState => ({
  loaded: false,
  loading: false,
  loadingMore: false,
  error: null,
  total,
  rows: [],
  hasMore: total > 0,
});

export function DevPage() {
  const [tables, setTables] = useState<TableSummary[]>([]);
  const [states, setStates] = useState<Record<string, TableState>>({});
  const [bootError, setBootError] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const [source, setSource] = useState<'postgres' | 'files' | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setBooting(true);
      setBootError(null);
      try {
        const res = await fetch(`${apiBase}/dev/tables`);
        const data = (await res.json()) as {
          ok?: boolean;
          tables?: TableSummary[];
          error?: string;
          source?: 'postgres' | 'files';
          note?: string;
        };
        if (!res.ok || !data.ok || !data.tables) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        if (cancelled) return;
        setTables(data.tables);
        setSource(data.source ?? null);
        setNote(data.note ?? null);
        setStates(
          Object.fromEntries(data.tables.map((t) => [t.name, emptyState(t.total)])),
        );
      } catch (err: unknown) {
        if (!cancelled) {
          setBootError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const loadRows = useCallback(async (name: string, offset: number, append: boolean) => {
    setStates((prev) => {
      const cur = prev[name] ?? emptyState();
      return {
        ...prev,
        [name]: {
          ...cur,
          loading: !append,
          loadingMore: append,
          error: null,
        },
      };
    });

    try {
      const res = await fetch(
        `${apiBase}/dev/tables/${encodeURIComponent(name)}?limit=${PAGE_SIZE}&offset=${offset}`,
      );
      const data = (await res.json()) as TablePayload;
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      setStates((prev) => {
        const cur = prev[name] ?? emptyState();
        const rows = append ? [...cur.rows, ...data.rows] : data.rows;
        return {
          ...prev,
          [name]: {
            ...cur,
            loaded: true,
            loading: false,
            loadingMore: false,
            error: null,
            total: data.total,
            rows,
            hasMore: data.hasMore,
          },
        };
      });
      setTables((prev) =>
        prev.map((t) => (t.name === name ? { ...t, total: data.total } : t)),
      );
    } catch (err: unknown) {
      setStates((prev) => {
        const cur = prev[name] ?? emptyState();
        return {
          ...prev,
          [name]: {
            ...cur,
            loaded: true,
            loading: false,
            loadingMore: false,
            error: err instanceof Error ? err.message : String(err),
          },
        };
      });
    }
  }, []);

  const onToggle = (name: string, open: boolean) => {
    if (!open) return;
    const cur = states[name] ?? emptyState();
    if (cur.loaded || cur.loading) return;
    void loadRows(name, 0, false);
  };

  return (
    <section className="page">
      <h1>Dev · Knowledge base</h1>
      <p className="lede">
        Tablas de la base de datos. Expandí cada una para ver los primeros {PAGE_SIZE} registros y
        cargá más si hace falta.
      </p>

      {source === 'files' && (
        <p className="dev-banner">
          Modo <code>files</code>: leyendo <code>data/processed/</code>
          {note ? ` — ${note}` : ''}. No hace falta Docker/Postgres para browsear el seed.
        </p>
      )}
      {source === 'postgres' && (
        <p className="dev-banner ok">Modo <code>postgres</code>: datos vivos de la BD.</p>
      )}

      {booting && <p className="muted">Cargando tablas…</p>}
      {bootError && (
        <pre className="sanity-box fail">
          {bootError || '(error vacío — suele ser Postgres caído / sin Docker)'}
          {'\n'}
          Sin Docker: poné VERIA_DATA_SOURCE=files (o auto) en .env. Con Docker:{' '}
          docker compose up -d && pnpm db:migrate && pnpm db:seed.
        </pre>
      )}

      {!booting && !bootError && (
        <div className="dev-tables">
          {tables.map((table) => {
            const state = states[table.name] ?? emptyState(table.total);
            return (
              <details
                key={table.name}
                className="dev-table"
                onToggle={(e) => onToggle(table.name, e.currentTarget.open)}
              >
                <summary className="dev-table-summary">
                  <span className="dev-table-name">{table.name}</span>
                  <span className="dev-table-count">{table.total} filas</span>
                </summary>
                <div className="dev-table-body">
                  {state.loading && <p className="muted">Cargando…</p>}
                  {state.error && <pre className="sanity-box fail">{state.error}</pre>}
                  {!state.loading && state.loaded && !state.error && state.rows.length === 0 && (
                    <p className="muted">Sin filas.</p>
                  )}
                  {state.rows.length > 0 && (
                    <div className="dev-rows">
                      {state.rows.map((row, idx) => (
                        <pre key={`${table.name}-${idx}`} className="dev-row">
                          {JSON.stringify(row, null, 2)}
                        </pre>
                      ))}
                    </div>
                  )}
                  {state.hasMore && state.loaded && !state.loading && (
                    <button
                      type="button"
                      className="counter-btn secondary"
                      disabled={state.loadingMore}
                      onClick={() => void loadRows(table.name, state.rows.length, true)}
                    >
                      {state.loadingMore ? 'Cargando…' : `Cargar ${PAGE_SIZE} más`}
                    </button>
                  )}
                  {!state.hasMore && state.rows.length > 0 && (
                    <p className="muted">Fin de la tabla ({state.total} filas).</p>
                  )}
                </div>
              </details>
            );
          })}
        </div>
      )}
    </section>
  );
}
