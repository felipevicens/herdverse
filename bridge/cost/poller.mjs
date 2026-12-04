// Cada pocos segundos pregunta a la fuente por los agentes que tiene el estado y le pasa los totales.
export function startTokens({ state, source, intervalMs = 4000, onError = () => {} }) {
  let stopped = false;
  let running = false;
  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      const out = new Map();
      for (const a of state.view().agents) {
        const t = await source.read(a);
        if (t) out.set(a.id, t);
      }
      if (!stopped) state.setTokens(out);
    } catch (err) {
      onError(err);
    } finally { running = false; }
  };
  tick();
  const handle = setInterval(tick, intervalMs);
  handle.unref?.();
  return { stop: () => { stopped = true; clearInterval(handle); }, tick };
}
