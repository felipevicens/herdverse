// Fuente de tokens (CostSource) para Claude: suma el campo `usage` de las transcripciones.
// Nunca se guarda ni se devuelve contenido de la conversacion: solo cuatro numeros por mensaje.
//
// Interfaz CostSource: read(agent) -> Promise<{up, down, cache, cacheWrite} | null>, donde
//   up = input_tokens, down = output_tokens, cache = cache_read_input_tokens (lectura de cache),
//   cacheWrite = cache_creation_input_tokens. Otras fuentes (p. ej. un gateway) cumplirian lo mismo.
//
// Detalles verificados con transcripciones reales:
//  - cada mensaje del asistente aparece repetido (una vez por bloque de contenido) con el mismo
//    message.id: sumar linea a linea multiplica el total por 2 o 3; se deduplica por id y se
//    toma el maximo de cada campo (la salida crece mientras se transmite);
//  - los subagentes viven en <sesion>/subagents/*.jsonl y tambien gastan tokens.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findTranscript } from '../history.mjs';

const CHUNK = 4 * 1024 * 1024;
const FIELDS = ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'];
const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);

// Limite de contexto para el porcentaje. La transcripcion no lo trae; el que enseña /context ("Auto-compact window")
// es el ajuste `autoCompactWindow` de Claude, asi que se lee de sus settings (local del proyecto, del proyecto y del
// usuario, en ese orden). Orden final: contextWindow[modelo] de herdverse, ese ajuste, contextWindow.default y, si no
// hay nada, null: sin limite no se inventa un porcentaje.
const MAX_SETTINGS = 256 * 1024;
export function autoCompactWindow({ home = os.homedir(), cwd = null } = {}) {
  const files = [
    ...(cwd && path.isAbsolute(cwd) ? [path.join(cwd, '.claude', 'settings.local.json'), path.join(cwd, '.claude', 'settings.json')] : []),
    path.join(home, '.claude', 'settings.json'),
  ];
  for (const f of files) {
    try {
      if (fs.statSync(f).size > MAX_SETTINGS) continue;
      const n = JSON.parse(fs.readFileSync(f, 'utf8'))?.autoCompactWindow;
      if (Number.isInteger(n) && n >= 1000 && n <= 100_000_000) return n;
    } catch { /* sin archivo o sin JSON valido: se sigue con el siguiente */ }
  }
  return null;
}
const windowFor = (model, windows, compact) => windows?.[model] ?? compact ?? windows?.default ?? null;

// Lee lo nuevo de un archivo (desde `st.offset`, solo lineas completas) y actualiza st.byId.
function scan(file, st) {
  let size;
  try { size = fs.statSync(file).size; } catch { return false; }
  if (size < st.offset) { st.offset = 0; st.byId.clear(); st.carry = ''; } // archivo rehecho
  if (size === st.offset) return false;
  const fd = fs.openSync(file, 'r');
  try {
    while (st.offset < size) {
      const len = Math.min(CHUNK, size - st.offset);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, st.offset);
      st.offset += len;
      const lines = (st.carry + buf.toString('utf8')).split('\n');
      st.carry = lines.pop(); // la ultima puede estar a medias
      for (const line of lines) {
        // un compact deja una linea del sistema al instante (subtype compact_boundary), con los tokens que quedan.
        // La caida del contexto solo se veria en la siguiente respuesta del agente, que con un /compact manual puede tardar.
        if (st.track && line.includes('"compact_boundary"')) {
          let b;
          try { b = JSON.parse(line); } catch { continue; }
          if (b?.type !== 'system' || b?.subtype !== 'compact_boundary') continue;
          st.compactions = (st.compactions ?? 0) + 1;
          const post = b.compactMetadata?.postTokens;
          if (st.last && Number.isFinite(post) && post > 0) st.last = { ...st.last, used: post };
          st.skipDrop = true; // la proxima respuesta ya baja por este compact: no se cuenta otra vez
          continue;
        }
        // se evita parsear lo que no lleva uso: la gran mayoria de las lineas
        if (!line.includes('"usage"') || !line.includes('"assistant"')) continue;
        let o;
        try { o = JSON.parse(line); } catch { continue; }
        const m = o?.message;
        if (o?.type !== 'assistant' || !m?.usage) continue;
        const id = m.id ?? o.requestId ?? o.uuid;
        if (!id) continue;
        // los mensajes de error que Claude escribe el mismo (modelo <synthetic>, sin uso) no son respuestas del modelo
        const synthetic = o.isApiErrorMessage === true || m.model === '<synthetic>';
        if (st.track && !synthetic) { // transcripcion principal: el contexto es lo que se envio en la ultima respuesta
          const used = num(m.usage.input_tokens) + num(m.usage.cache_read_input_tokens) + num(m.usage.cache_creation_input_tokens);
          // una respuesta cortada o sin uso (0) no es un punto de referencia
          if (used > 0) {
            // sin linea de compact (versiones anteriores de Claude), la caida del contexto entre dos respuestas seguidas
            // tambien lo delata; si no, solo crece
            if (st.last && used < st.last.used && !st.skipDrop) st.compactions = (st.compactions ?? 0) + 1;
            st.skipDrop = false;
            st.last = { used, model: typeof m.model === 'string' ? m.model.slice(0, 80) : null };
          }
        }
        const prev = st.byId.get(id) ?? [0, 0, 0, 0];
        st.byId.set(id, FIELDS.map((f, i) => Math.max(prev[i], num(m.usage[f]))));
      }
    }
  } finally { fs.closeSync(fd); }
  return true;
}

export function createTranscriptSource({ home = os.homedir(), windows = {} } = {}) {
  const sessions = new Map(); // id de sesion -> {files: Map(ruta -> estado), totals}

  return {
    async read(agent) {
      if (agent?.kind !== 'claude' || !agent.session) return null;
      const main = findTranscript(agent.session, { home });
      if (!main) return null;
      let s = sessions.get(agent.session);
      if (!s) { s = { files: new Map(), totals: null }; sessions.set(agent.session, s); }
      const files = [main];
      const subdir = path.join(main.slice(0, -'.jsonl'.length), 'subagents');
      try { for (const f of fs.readdirSync(subdir)) if (f.endsWith('.jsonl')) files.push(path.join(subdir, f)); } catch { /* sin subagentes */ }
      let changed = s.totals === null;
      for (const f of files) {
        let st = s.files.get(f);
        if (!st) { st = { offset: 0, carry: '', byId: new Map(), track: f === main, last: null }; s.files.set(f, st); }
        if (scan(f, st)) changed = true;
      }
      if (changed) {
        const t = [0, 0, 0, 0];
        for (const st of s.files.values()) for (const v of st.byId.values()) for (let i = 0; i < 4; i++) t[i] += v[i];
        const last = s.files.get(main)?.last;
        s.totals = { up: t[0], down: t[1], cache: t[2], cacheWrite: t[3] };
        s.last = last?.used ? last : null;
        s.compactions = s.files.get(main)?.compactions ?? 0;
      }
      // el limite puede cambiar sin que cambie la transcripcion (se edita el ajuste), asi que se calcula en cada lectura
      return s.last ? { ...s.totals, context: { used: s.last.used, model: s.last.model, compactions: s.compactions, window: windowFor(s.last.model, windows, autoCompactWindow({ home, cwd: agent.cwd })) } } : s.totals;
    },
  };
}
