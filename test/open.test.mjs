import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openBrowser, openCommands, shouldOpen } from '../bridge/open.mjs';

const URL_ = 'http://127.0.0.1:1/?token=abc';

test('cada sistema usa su comando para abrir el navegador', () => {
  assert.deepEqual(openCommands(URL_, { platform: 'darwin', env: {} }), [['open', URL_]]);
  assert.deepEqual(openCommands(URL_, { platform: 'win32', env: {} }), [['cmd', '/c', 'start', '', URL_]]);
  assert.deepEqual(openCommands(URL_, { platform: 'linux', env: {} }), [['xdg-open', URL_]]);
  assert.deepEqual(openCommands(URL_, { platform: 'linux', env: { WSL_DISTRO_NAME: 'Ubuntu' } }), [['wslview', URL_], ['xdg-open', URL_]]);
});

test('solo se abre con terminal delante y fuera de CI', () => {
  assert.equal(shouldOpen({ isTTY: true, env: {} }), true);
  assert.equal(shouldOpen({ isTTY: false, env: {} }), false);
  assert.equal(shouldOpen({ isTTY: true, env: { CI: 'true' } }), false);
});

test('seguridad: openBrowser rechaza URLs no locales o con metacaracteres', () => {
  assert.throws(() => openBrowser('https://evil.example.com/'));
  assert.throws(() => openBrowser('http://127.0.0.1:1/?a=1&b=$(id)'));
});

test('plugin herdr: openBrowser usa HERDR_PLUGIN_STATE_DIR para el HTML temporal y limpia al salir', () => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'herdverse-state-'));
  let spawned = null;
  const fakeSpawn = (cmd, args) => {
    spawned = { cmd, args };
    return { on() {}, unref() {} };
  };
  let cleanup = () => {};
  try {
    cleanup = openBrowser('http://127.0.0.1:4321/?code=abc123', {
      platform: 'linux',
      env: { HERDR_PLUGIN_STATE_DIR: stateDir },
      spawn: fakeSpawn,
    });
    assert.equal(spawned.cmd, 'xdg-open');
    assert.match(spawned.args[0], /^file:\/\//);
    const htmlPath = fileURLToPath(spawned.args[0]);
    assert.ok(htmlPath.startsWith(stateDir + path.sep), 'crea el archivo dentro de HERDR_PLUGIN_STATE_DIR');
    const stat = fs.statSync(htmlPath);
    assert.equal(stat.mode & 0o777, 0o600);
    cleanup();
    assert.equal(fs.existsSync(htmlPath), false, 'cleanup elimina el archivo temporal');
  } finally {
    cleanup();
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});
