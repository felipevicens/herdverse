// Servidor HTTP local del puente. Seguridad (una pagina web cualquiera puede lanzar
// peticiones a localhost): solo 127.0.0.1, token obligatorio en /state y /events,
// comprobacion de Host (contra DNS rebinding) y de Origin. No envia cabeceras CORS.
// Las acciones (POST) son mas estrictas: Origin obligatorio y propio, token solo por cabecera,
// cuerpo JSON de menos de 2 KB. Estan desactivadas salvo que el puente se arranque con ellas.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ActionError } from './actions.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

export const newToken = () => crypto.randomBytes(16).toString('hex');

function sameToken(given, expected) {
  const a = Buffer.from(String(given ?? ''));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const MAX_BODY = 4096;
const NO_CAPS = { read: false, actions: false, input: false, mode: false, launch: false };
const BOOTSTRAP_TTL_MS = 60_000;
const SEC_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooBig = false;
    const chunks = [];
    req.on('data', (c) => {
      if (tooBig) return; // se sigue leyendo (y tirando) para poder contestar 413 sin cortar la conexion
      size += c.length;
      if (size > MAX_BODY) { tooBig = true; chunks.length = 0; reject(new ActionError(413, 'too_large', 'request body too large')); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (tooBig) return;
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new ActionError(400, 'bad_json', 'invalid JSON object'));
          return;
        }
        resolve(parsed);
      } catch { reject(new ActionError(400, 'bad_json', 'invalid JSON')); }
    });
    req.on('error', reject);
  });
}

export function createBridgeServer({ state, token, webRoot = null, host = '127.0.0.1', port = 0, actions = null, history = null, config = null }) {
  const caps = { ...(actions?.caps ?? NO_CAPS), history: Boolean(history) };
  const withCaps = (view) => ({ ...view, caps });
  const realWebRoot = webRoot ? (() => { try { return fs.realpathSync(webRoot); } catch { return path.resolve(webRoot); } })() : null;
  const bootstrapCodes = new Map(); // code -> expiresAt (un solo uso para abrir el navegador sin exponer el token reutilizable)
  const issueBootstrapCode = () => {
    const now = Date.now();
    for (const [k, exp] of bootstrapCodes) if (exp <= now) bootstrapCodes.delete(k);
    const code = newToken();
    bootstrapCodes.set(code, now + BOOTSTRAP_TTL_MS);
    return code;
  };
  const consumeBootstrapCode = (given) => {
    if (typeof given !== 'string' || !given) return false;
    const now = Date.now();
    for (const [code, exp] of bootstrapCodes) {
      if (exp <= now) { bootstrapCodes.delete(code); continue; }
      if (sameToken(given, code)) { bootstrapCodes.delete(code); return true; }
    }
    return false;
  };
  const server = http.createServer((req, res) => {
    const addr = server.address();
    if (!addr || typeof addr === 'string') { res.destroy(); return undefined; }
    const actualPort = addr.port;
    const allowedHosts = new Set([`127.0.0.1:${actualPort}`, `localhost:${actualPort}`]);
    const deny = (code, msg) => {
      res.writeHead(code, { ...SEC_HEADERS, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      res.end(msg);
    };

    if (!allowedHosts.has(req.headers.host ?? '')) return deny(403, 'host not allowed');
    const origin = req.headers.origin;
    if (origin && ![...allowedHosts].some((h) => origin === `http://${h}`)) return deny(403, 'origin not allowed');
    if (typeof req.url !== 'string' || !req.url.startsWith('/') || req.url.startsWith('//')) return deny(400, 'invalid url');
    let url;
    try {
      url = new URL(req.url, `http://127.0.0.1:${actualPort}`);
    } catch {
      return deny(400, 'invalid url');
    }
    const json = (code, body) => {
      res.writeHead(code, { ...SEC_HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    const fail = (err) => {
      if (err instanceof ActionError) return json(err.status, { error: err.code, message: err.message });
      return json(502, { error: 'herdr', message: err?.message ?? 'could not talk to herdr' });
    };

    if (req.method === 'POST') {
      if (url.pathname === '/auth/exchange') {
        if (!origin) return deny(403, 'origin required');
        if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return deny(415, 'application/json expected');
        readJson(req)
          .then((body) => {
            if (!consumeBootstrapCode(body.code)) return deny(401, 'invalid code');
            return json(200, { token });
          }, fail);
        return undefined;
      }
      const route = { '/actions/answer': 'answer', '/actions/focus': 'focus', '/actions/prompt': 'prompt', '/actions/trust': 'trust', '/actions/choose': 'choose', '/actions/launch': 'launch', '/actions/context': 'context', '/actions/close': 'close', '/actions/mode': 'setMode', '/actions/models': 'models', '/actions/model': 'setModel' }[url.pathname];
      if (!route) return deny(405, 'method not allowed');
      if (!actions) return deny(404, 'not found');
      // un POST legitimo viene siempre del propio visor: el Origin tiene que estar y ser el nuestro
      if (!origin) return deny(403, 'origin required');
      if (!sameToken(req.headers['x-herdverse-token'], token)) return deny(401, 'invalid token');
      if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return deny(415, 'application/json expected');
      readJson(req)
        .then((body) => (route === 'focus' ? actions.focus(body?.pane_id) : actions[route](body)))
        .then((out) => json(200, out), fail);
      return undefined;
    }
    if (req.method !== 'GET') return deny(405, 'method not allowed');

    if (url.pathname === '/config') {
      const given = req.headers['x-herdverse-token'] ?? url.searchParams.get('token');
      if (!sameToken(given, token)) return deny(401, 'invalid token');
      return json(200, config ?? {});
    }

    if (url.pathname === '/history') {
      if (!history) return deny(404, 'not found');
      const given = req.headers['x-herdverse-token'] ?? url.searchParams.get('token');
      if (!sameToken(given, token)) return deny(401, 'invalid token');
      history.read(url.searchParams.get('pane'), url.searchParams.get('limit')).then((out) => json(200, out), fail);
      return undefined;
    }

    if (url.pathname === '/screen' || url.pathname === '/question') {
      if (!actions) return deny(404, 'not found');
      const given = req.headers['x-herdverse-token'] ?? url.searchParams.get('token');
      if (!sameToken(given, token)) return deny(401, 'invalid token');
      const pane = url.searchParams.get('pane');
      const job = url.pathname === '/screen' ? actions.screen(pane, url.searchParams.get('lines'), url.searchParams.get('full') === '1', url.searchParams.get('ansi') === '1') : actions.question(pane);
      job.then((out) => json(200, out), fail);
      return undefined;
    }

    if (url.pathname === '/dirs') {
      if (!actions) return deny(404, 'not found');
      if (!sameToken(req.headers['x-herdverse-token'], token)) return deny(401, 'invalid token');
      actions.dirs(url.searchParams.get('path'), url.searchParams.get('hidden') === '1').then((out) => json(200, out), fail);
      return undefined;
    }

    if (url.pathname === '/state' || url.pathname === '/events') {
      const given = req.headers['x-herdverse-token'] ?? url.searchParams.get('token');
      if (!sameToken(given, token)) return deny(401, 'invalid token');

      if (url.pathname === '/state') {
        res.writeHead(200, { ...SEC_HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(JSON.stringify(withCaps(state.view())));
      }

      res.writeHead(200, {
        ...SEC_HEADERS,
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      const send = (view) => res.write(`event: state\ndata: ${JSON.stringify(withCaps(view))}\n\n`);
      send(state.view());
      state.on('change', send);
      const heartbeat = setInterval(() => res.write(': hb\n\n'), 15000);
      const cleanup = () => {
        clearInterval(heartbeat);
        state.off('change', send);
      };
      req.on('close', cleanup);
      res.on('close', cleanup);
      return undefined;
    }

    if (!webRoot || !realWebRoot) return deny(404, 'not found');
    let decoded;
    try {
      decoded = decodeURIComponent(url.pathname);
    } catch {
      return deny(400, 'invalid path');
    }
    if (decoded.includes('\0')) return deny(400, 'invalid path');
    const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
    const file = path.resolve(realWebRoot, rel);
    if (file !== realWebRoot && !file.startsWith(realWebRoot + path.sep)) return deny(403, 'path not allowed');
    fs.realpath(file, (rErr, realFile) => {
      if (rErr) return deny(404, 'not found');
      if (realFile !== realWebRoot && !realFile.startsWith(realWebRoot + path.sep)) return deny(403, 'path not allowed');
      fs.readFile(realFile, (err, data) => {
        if (err) return deny(404, 'not found');
        res.writeHead(200, {
          ...SEC_HEADERS,
          'content-type': TYPES[path.extname(realFile)] ?? 'application/octet-stream',
          'cache-control': 'no-store',
        });
        return res.end(data);
      });
      return undefined;
    });
    return undefined;
  });

  return {
    server,
    issueBootstrapCode,
    listen: () => new Promise((resolve) => server.listen(port, host, () => resolve(server.address().port))),
    close: () => new Promise((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    }),
  };
}
