// Cliente del socket de herdr. Protocolo (verificado con herdr 0.9.0, protocolo 22):
// JSON por lineas. Peticion {id, method, params}; respuesta {id, result} o {id, error}.
// Las peticiones usan una conexion por peticion. events.subscribe mantiene la conexion
// abierta, responde {result:{type:'subscription_started'}} y luego emite {event, data}.
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

export const defaultSocketPath = () =>
  process.env.HERDR_SOCKET || process.env.HERDR_SOCKET_PATH || path.join(os.homedir(), '.config', 'herdr', 'herdr.sock');

export const defaultHerdrBin = (env = process.env) => env.HERDR_BIN_PATH || 'herdr';

export class HerdrError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'HerdrError';
    this.code = code;
  }
}

let counter = 0;

export function request(method, params = {}, { socket = defaultSocketPath(), timeoutMs = 4000 } = {}) {
  return new Promise((resolve, reject) => {
    const id = `herdverse:${++counter}`;
    const conn = net.createConnection({ path: socket });
    let buf = '';
    let done = false;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      conn.destroy();
      fn(value);
    };
    const timer = setTimeout(() => finish(reject, new HerdrError('timeout', `${method}: sin respuesta`)), timeoutMs);
    conn.on('connect', () => conn.write(`${JSON.stringify({ id, method, params })}\n`));
    conn.on('data', (chunk) => {
      buf += chunk;
      const end = buf.indexOf('\n');
      if (end < 0) return;
      try {
        const msg = JSON.parse(buf.slice(0, end));
        if (msg.error) finish(reject, new HerdrError(msg.error.code, msg.error.message));
        else finish(resolve, msg.result);
      } catch (err) {
        finish(reject, new HerdrError('bad_json', err.message));
      }
    });
    conn.on('error', (err) => finish(reject, new HerdrError(err.code || 'socket_error', err.message)));
    conn.on('close', () => finish(reject, new HerdrError('closed', `${method}: conexion cerrada`)));
  });
}

// Suscripcion con reconexion y backoff exponencial. onEvent(nombre, datos).
// onState('started' | 'disconnected' | 'error', detalle) es opcional.
export function subscribe(subscriptions, onEvent, opts = {}) {
  const { socket = defaultSocketPath(), onState = () => {}, minBackoff = 500, maxBackoff = 8000 } = opts;
  let conn = null;
  let closed = false;
  let timer = null;
  let backoff = minBackoff;

  const connect = () => {
    if (closed) return;
    let buf = '';
    conn = net.createConnection({ path: socket });
    conn.on('connect', () => {
      conn.write(`${JSON.stringify({ id: 'herdverse:sub', method: 'events.subscribe', params: { subscriptions } })}\n`);
    });
    conn.on('data', (chunk) => {
      buf += chunk;
      let end;
      while ((end = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, end);
        buf = buf.slice(end + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (msg.error) { onState('error', msg.error); continue; }
        if (msg.result?.type === 'subscription_started') { backoff = minBackoff; onState('started'); continue; }
        if (msg.event) onEvent(msg.event, msg.data);
      }
    });
    conn.on('error', () => {});
    conn.on('close', () => {
      if (closed) return;
      onState('disconnected');
      timer = setTimeout(connect, backoff);
      backoff = Math.min(maxBackoff, backoff * 2);
    });
  };

  connect();
  return {
    close() {
      closed = true;
      clearTimeout(timer);
      conn?.destroy();
    },
  };
}

// Respaldo si el socket falla: usa la CLI, que habla con el mismo servidor.
export function cliSnapshot({ socket = defaultSocketPath(), bin = defaultHerdrBin(), env = process.env } = {}) {
  const childEnv = socket ? { ...env, HERDR_SOCKET: socket, HERDR_SOCKET_PATH: socket } : env;
  return new Promise((resolve, reject) => {
    execFile(bin, ['api', 'snapshot'], { timeout: 5000, maxBuffer: 8 * 1024 * 1024, env: childEnv }, (err, out) => {
      if (err) return reject(new HerdrError('cli_failed', err.message));
      try { resolve(JSON.parse(out).result.snapshot); } catch (e) { reject(new HerdrError('bad_json', e.message)); }
    });
  });
}
