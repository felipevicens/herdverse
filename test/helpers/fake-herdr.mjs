// Simulador del socket de herdr para las pruebas. Habla el mismo protocolo de lineas JSON.
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export async function startFakeHerdr({ snapshot }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-herdr-'));
  const sock = path.join(dir, 'herdr.sock');
  const subs = new Set();
  const requests = [];
  let snap = snapshot;

  const server = net.createServer((conn) => {
    let buf = '';
    conn.on('error', () => {});
    conn.on('data', (chunk) => {
      buf += chunk;
      let end;
      while ((end = buf.indexOf('\n')) >= 0) {
        const req = JSON.parse(buf.slice(0, end));
        buf = buf.slice(end + 1);
        requests.push(req);
        const reply = (msg, close = true) => {
          conn.write(`${JSON.stringify({ id: req.id, ...msg })}\n`);
          if (close) conn.end();
        };
        if (req.method === 'ping') reply({ result: { type: 'pong', version: '0.9.0', protocol: 22 } });
        else if (req.method === 'session.snapshot') reply({ result: { type: 'session_snapshot', snapshot: snap } });
        else if (req.method === 'events.subscribe') {
          subs.add(conn);
          conn.on('close', () => subs.delete(conn));
          reply({ result: { type: 'subscription_started' } }, false);
        } else if (req.method === 'boom') reply({ error: { code: 'invalid_request', message: 'nope' } });
        // 'silent': no responde (para probar el timeout)
      }
    });
  });
  await new Promise((resolve) => server.listen(sock, resolve));

  return {
    sock,
    requests,
    setSnapshot: (s) => { snap = s; },
    emit: (event, data = {}) => { for (const c of subs) c.write(`${JSON.stringify({ event, data })}\n`); },
    dropSubscribers: () => { for (const c of subs) c.destroy(); },
    subscriberCount: () => subs.size,
    async close() {
      for (const c of subs) c.destroy();
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function waitFor(fn, { timeout = 2000, step = 15 } = {}) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error('waitFor: tiempo agotado');
    await sleep(step);
  }
}
