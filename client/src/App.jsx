import { useEffect, useState } from 'react';

async function fetchHealth(signal) {
  try {
    const response = await fetch('/api/health', { signal });
    const data = await response.json();
    return { health: data, unreachable: false };
  } catch (error) {
    if (error.name === 'AbortError') {
      return null;
    }
    return { health: null, unreachable: true };
  }
}

export default function App() {
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [unreachable, setUnreachable] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    fetchHealth(controller.signal).then((result) => {
      if (result) {
        setHealth(result.health);
        setUnreachable(result.unreachable);
        setLoading(false);
      }
    });

    return () => controller.abort();
  }, []);

  async function handleRefresh() {
    setLoading(true);
    setUnreachable(false);
    const result = await fetchHealth();
    if (result) {
      setHealth(result.health);
      setUnreachable(result.unreachable);
      setLoading(false);
    }
  }

  return (
    <main className="page">
      <section className="card" aria-labelledby="app-title">
        <h1 id="app-title">TuitionOS</h1>
        <p className="subtitle">Monorepo health check</p>

        <dl className="status-list" aria-live="polite">
          <div className="status-row">
            <dt>API</dt>
            <dd>
              {loading
                ? 'checking...'
                : unreachable
                  ? 'unreachable'
                  : health?.api ?? 'unknown'}
            </dd>
          </div>
          <div className="status-row">
            <dt>Database</dt>
            <dd>
              {loading
                ? 'checking...'
                : unreachable
                  ? 'unknown'
                  : health?.db ?? 'disconnected'}
            </dd>
          </div>
        </dl>

        <button
          type="button"
          className="refresh-btn"
          onClick={handleRefresh}
          disabled={loading}
        >
          {loading ? 'Checking...' : 'Check again'}
        </button>
      </section>
    </main>
  );
}
