import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildOpenArgs } from '../bridge/plugin-open.mjs';

const manifest = fs.readFileSync(new URL('../herdr-plugin.toml', import.meta.url), 'utf8');
const plugin = fs.readFileSync(new URL('../bridge/plugin-open.mjs', import.meta.url), 'utf8');

test('el manifiesto del plugin declara lo que herdr exige', () => {
  for (const key of ['id', 'name', 'version', 'min_herdr_version']) assert.match(manifest, new RegExp(`^${key} = "[^"]+"`, 'm'), key);
  assert.match(manifest, /^id = "herdverse"$/m);
});

test('cada accion abre un panel que existe, y plugin-open.mjs conoce esos paneles', () => {
  const panes = [...manifest.matchAll(/\[\[panes\]\]\s+id = "([^"]+)"/g)].map((m) => m[1]);
  const opened = [...manifest.matchAll(/"bridge\/plugin-open\.mjs", "([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(panes.sort(), ['viewer', 'viewer-controls', 'viewer-demo']);
  assert.deepEqual(opened.sort(), panes);
  for (const p of panes) assert.ok(plugin.includes(`'${p}'`), p);
});

test('la accion por defecto es solo lectura y solo el panel de controles pide permisos', () => {
  const block = (id) => manifest.split('[[panes]]').find((b) => b.includes(`id = "${id}"`));
  assert.doesNotMatch(block('viewer'), /--allow/);
  assert.match(block('viewer-controls'), /--allow-launch/);
  assert.match(block('viewer-demo'), /--demo/);
});

test('plugin-open pasa --no-focus, respeta HERDR_PLUGIN_ID y HERDR_WORKSPACE_ID, y rechaza paneles desconocidos', () => {
  assert.deepEqual(buildOpenArgs('viewer', {}), [
    'plugin', 'pane', 'open', '--plugin', 'herdverse', '--entrypoint', 'viewer', '--no-focus',
  ]);
  assert.deepEqual(
    buildOpenArgs('viewer-controls', { HERDR_PLUGIN_ID: 'custom', HERDR_WORKSPACE_ID: 'ws-42' }),
    ['plugin', 'pane', 'open', '--plugin', 'custom', '--entrypoint', 'viewer-controls', '--no-focus', '--workspace', 'ws-42'],
  );
  assert.equal(buildOpenArgs('nope', {}), null);
});
