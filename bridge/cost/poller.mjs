// Cada pocos segundos pregunta a la fuente por los agentes que tiene el estado y le pasa los totales.
// Un /clear no deja nada en la transcripcion que ya se lee: Claude abre una sesion nueva (otro archivo). Se nota porque
// la sesion del mismo panel cambia. El contador de compacts de un panel tiene que ir siempre hacia arriba para que el
// visor reaccione, asi que se acumula lo que llevaba la sesion anterior mas el propio clear.
function withCarried(t, carried) {
  const base = t ?? { up: 0, down: 0, cache: 0, cacheWrite: 0 };
  const ctx = base.context ?? { used: 0, model: null, window: null, compactions: 0 };
  return { ...base, context: { ...ctx, compactions: (ctx.compactions ?? 0) + carried } };
}

export function startTokens({ state, source, intervalMs = 4000, onError = () => {} }) {
  let stopped = false;
  let running = false;
  const panes = new Map(); // panel -> {session, carried, seen}: compacts de sesiones anteriores y los de la sesion actual
  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      const out = new Map();
      const live = new Set();
      for (const a of state.view().agents) {
        live.add(a.id);
        let p = panes.get(a.id);
        if (!p) { p = { session: a.session ?? null, carried: 0, seen: 0 }; panes.set(a.id, p); }
        else if (a.session && p.session && a.session !== p.session) { p.carried += p.seen + 1; p.seen = 0; }
        if (a.session) p.session = a.session;
        const t = await source.read(a);
        p.seen = t?.context?.compactions ?? p.seen;
        if (p.carried > 0 && a.kind === 'claude') out.set(a.id, withCarried(t, p.carried));
        else if (t) out.set(a.id, t);
      }
      for (const id of panes.keys()) if (!live.has(id)) panes.delete(id);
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
