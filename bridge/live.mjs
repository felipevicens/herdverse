// Fuente en vivo: mantiene el estado al dia leyendo de herdr.
// Cualquier evento dispara una relectura del snapshot (con debounce), mas un sondeo de
// seguridad. Los cambios de estado de cada agente llegan por una suscripcion por panel.
import { request, subscribe, cliSnapshot, defaultSocketPath } from './herdr-client.mjs';

const STRUCTURAL = [
  'workspace.created', 'workspace.updated', 'workspace.closed', 'workspace.renamed',
  'workspace.moved', 'workspace.reordered', 'tab.created', 'tab.closed', 'tab.renamed',
  'tab.moved', 'pane.created', 'pane.closed', 'pane.exited', 'pane.agent_detected', 'layout.updated',
];

export function startLive(state, opts = {}) {
  const {
    socket = defaultSocketPath(), pollMs = 2000, debounceMs = 100, onError = () => {}, fallback = cliSnapshot,
  } = opts;
  let stopped = false;
  let debounce = null;
  let structural = null;
  let paneSub = null;
  let paneKey = '';

  async function readSnapshot() {
    try {
      return (await request('session.snapshot', {}, { socket })).snapshot;
    } catch (err) {
      onError(err);
      return fallback({ socket });
    }
  }

  async function refresh() {
    if (stopped) return;
    try {
      state.applySnapshot(await readSnapshot());
      syncPaneSubscription();
    } catch (err) {
      onError(err);
    }
  }

  const schedule = () => {
    if (stopped) return;
    clearTimeout(debounce);
    debounce = setTimeout(refresh, debounceMs);
  };

  // una suscripcion de estado por cada panel con agente; se recrea si cambia el conjunto
  function syncPaneSubscription() {
    const ids = state.view().agents.map((a) => a.id);
    const key = [...ids].sort().join('|');
    if (key === paneKey) return;
    paneKey = key;
    paneSub?.close();
    // al quedar lista la suscripcion se relee el estado: cubre los cambios ocurridos
    // entre el refresco y el momento en que la suscripcion empezo a escuchar
    paneSub = ids.length
      ? subscribe(ids.map((id) => ({ type: 'pane.agent_status_changed', pane_id: id })), schedule, {
        socket,
        onState: (s) => { if (s === 'started') schedule(); },
      })
      : null;
  }

  structural = subscribe(STRUCTURAL.map((type) => ({ type })), schedule, {
    socket,
    onState: (s) => { if (s === 'started') schedule(); },
  });
  const poll = setInterval(refresh, pollMs);
  // se resuelve tras la primera lectura (con exito o no), para no servir un estado vacio
  const ready = refresh();

  return {
    ready,
    stop() {
      stopped = true;
      clearTimeout(debounce);
      clearInterval(poll);
      structural?.close();
      paneSub?.close();
    },
  };
}
