import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { request, subscribe, cliSnapshot, defaultHerdrBin, HerdrError } from '../bridge/herdr-client.mjs';
import { startFakeHerdr, waitFor } from './helpers/fake-herdr.mjs';

const snapshot = JSON.parse(fs.readFileSync(new URL('./fixtures/snapshot.json', import.meta.url)));

test('request devuelve el result y envia id, method y params', async () => {
  const fake = await startFakeHerdr({ snapshot });
  try {
    const result = await request('ping', {}, { socket: fake.sock });
    assert.equal(result.type, 'pong');
    assert.equal(fake.requests[0].method, 'ping');
    assert.match(fake.requests[0].id, /^herdverse:/);
    assert.deepEqual(fake.requests[0].params, {});
  } finally { await fake.close(); }
});

test('request rechaza con HerdrError cuando herdr responde un error', async () => {
  const fake = await startFakeHerdr({ snapshot });
  try {
    await assert.rejects(request('boom', {}, { socket: fake.sock }), (err) => {
      assert.ok(err instanceof HerdrError);
      assert.equal(err.code, 'invalid_request');
      return true;
    });
  } finally { await fake.close(); }
});

test('request rechaza por tiempo agotado si herdr no responde', async () => {
  const fake = await startFakeHerdr({ snapshot });
  try {
    await assert.rejects(request('silent', {}, { socket: fake.sock, timeoutMs: 80 }), { code: 'timeout' });
  } finally { await fake.close(); }
});

test('request rechaza si el socket no existe', async () => {
  await assert.rejects(request('ping', {}, { socket: '/tmp/no-existe-herdr.sock' }), { code: 'ENOENT' });
});

test('subscribe recibe eventos tras el acuse', async () => {
  const fake = await startFakeHerdr({ snapshot });
  const events = [];
  const sub = subscribe([{ type: 'tab.created' }], (name, data) => events.push([name, data]), { socket: fake.sock });
  try {
    await waitFor(() => fake.subscriberCount() === 1);
    fake.emit('tab_created', { tab: { tab_id: 'w1:t9' } });
    await waitFor(() => events.length === 1);
    assert.equal(events[0][0], 'tab_created');
    assert.equal(events[0][1].tab.tab_id, 'w1:t9');
    const req = fake.requests.find((r) => r.method === 'events.subscribe');
    assert.deepEqual(req.params.subscriptions, [{ type: 'tab.created' }]);
  } finally { sub.close(); await fake.close(); }
});

test('subscribe se reconecta si el servidor corta la conexion', async () => {
  const fake = await startFakeHerdr({ snapshot });
  const states = [];
  const sub = subscribe([{ type: 'tab.created' }], () => {}, {
    socket: fake.sock, minBackoff: 20, maxBackoff: 40, onState: (s) => states.push(s),
  });
  try {
    await waitFor(() => fake.subscriberCount() === 1);
    fake.dropSubscribers();
    await waitFor(() => states.includes('disconnected'));
    await waitFor(() => fake.subscriberCount() === 1);
    assert.ok(states.filter((s) => s === 'started').length >= 2);
  } finally { sub.close(); await fake.close(); }
});

test('plugin herdr: defaultHerdrBin y cliSnapshot respetan HERDR_BIN_PATH y el socket', async () => {
  assert.equal(defaultHerdrBin({}), 'herdr');
  assert.equal(defaultHerdrBin({ HERDR_BIN_PATH: '/opt/herdr/bin/herdr' }), '/opt/herdr/bin/herdr');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'herdverse-herdr-bin-'));
  const fakeBin = path.join(dir, 'herdr');
  fs.writeFileSync(
    fakeBin,
    `#!/usr/bin/env node
const out = { result: { snapshot: { sock: process.env.HERDR_SOCKET, sockPath: process.env.HERDR_SOCKET_PATH, argv: process.argv.slice(2) } } };
process.stdout.write(JSON.stringify(out));
`,
    { mode: 0o755 },
  );
  try {
    const snap = await cliSnapshot({ socket: '/tmp/custom-herdr.sock', bin: fakeBin });
    assert.deepEqual(snap.argv, ['api', 'snapshot']);
    assert.equal(snap.sock, '/tmp/custom-herdr.sock');
    assert.equal(snap.sockPath, '/tmp/custom-herdr.sock');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
