import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ConfigError, DEFAULTS, findConfigFile, loadConfigFile, loadLayeredConfig, publicConfig, resolveOptions, validateConfig } from '../bridge/config.mjs';
import { accessoryFor, configureSpecies, eyesFor } from '../web/accessories.js';
import { hasKindColor, kindColor, setKindColors } from '../web/model.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hv-cfg-'));

test('una configuracion valida se normaliza y la vacia da vacio', () => {
  assert.deepEqual(validateConfig({}), {});
  const c = validateConfig({
    port: 8080, allowRead: true, panelLines: 100,
    view: { scale: 1.5, bg: 'still', cell: 12, seed: 3 },
    species: { claude: { accessory: 'none', eyes: 'dots', color: '#E8836A' } },
  });
  assert.equal(c.port, 8080);
  assert.equal(c.species.claude.color, '#e8836a');
  assert.equal(c.view.bg, 'still');
});

test('los errores se listan todos juntos y con la clave exacta', () => {
  assert.throws(() => validateConfig({ port: -1, raro: 1, view: { scale: 9, bg: 'x', extra: 1 }, species: { aider: { accessory: 'sombrero', eyes: 'x', color: 'rojo', y: 1 }, 'a b': {} } }, 'x.json'), (e) => {
    assert.ok(e instanceof ConfigError);
    const t = e.problems.join('\n');
    for (const frag of ['port', 'unknown key "raro"', 'view.scale', 'view.bg', 'view.extra', 'species.aider.accessory', 'species.aider.eyes', 'species.aider.color', 'species.aider.y', 'invalid type name']) assert.match(t, new RegExp(frag.replace('.', '\\.')));
    assert.match(e.message, /x\.json/);
    return true;
  });
  assert.throws(() => validateConfig([]), ConfigError);
  assert.throws(() => validateConfig({ allowRead: 'si' }), ConfigError);
  assert.throws(() => validateConfig({ panelLines: 5000 }), ConfigError);
});

test('prioridad: banderas, luego archivo, luego valores por defecto', () => {
  assert.deepEqual(resolveOptions({}, {}).view, DEFAULTS.view);
  const r = resolveOptions({ port: 9 }, { port: 5, panelLines: 80, view: { scale: 2 } });
  assert.equal(r.port, 9);
  assert.equal(r.panelLines, 80);
  assert.deepEqual(r.view, { ...DEFAULTS.view, scale: 2 });
});

test('allowActions implica allowRead, y --no-allow-* ganan al archivo', () => {
  assert.equal(resolveOptions({}, { allowActions: true }).allowRead, true);
  const off = resolveOptions({ allowActions: false }, { allowActions: true, allowRead: true });
  assert.equal(off.allowActions, false);
  assert.equal(off.allowRead, true);
  const none = resolveOptions({ allowRead: false, allowActions: false }, { allowActions: true });
  assert.equal(none.allowRead, false);
});

test('busca el archivo: --config, ./herdverse.json y el del home, en ese orden', () => {
  const cwd = tmp(); const home = tmp();
  assert.equal(findConfigFile({ cwd, home }), null);
  fs.mkdirSync(path.join(home, '.config', 'herdverse'), { recursive: true });
  fs.writeFileSync(path.join(home, '.config', 'herdverse', 'config.json'), '{}');
  assert.deepEqual(findConfigFile({ cwd, home }), { file: path.join(home, '.config', 'herdverse', 'config.json'), trusted: true });
  fs.writeFileSync(path.join(cwd, 'herdverse.json'), '{}');
  assert.deepEqual(findConfigFile({ cwd, home }), { file: path.join(cwd, 'herdverse.json'), trusted: false });
  fs.writeFileSync(path.join(cwd, 'otro.json'), '{}');
  assert.equal(findConfigFile({ explicit: 'otro.json', cwd, home }).trusted, true);
  assert.throws(() => findConfigFile({ explicit: 'no-existe.json', cwd, home }), ConfigError);
});

test('un herdverse.json de la carpeta actual no puede activar permisos', () => {
  const cwd = tmp();
  fs.writeFileSync(path.join(cwd, 'herdverse.json'), JSON.stringify({ allowActions: true }));
  assert.throws(() => loadConfigFile(findConfigFile({ cwd, home: tmp() })), (e) => e instanceof ConfigError && /allowActions/.test(e.message));
  fs.writeFileSync(path.join(cwd, 'herdverse.json'), JSON.stringify({ view: { scale: 1.2 } }));
  assert.equal(loadConfigFile(findConfigFile({ cwd, home: tmp() })).config.view.scale, 1.2);
  // con --config si se aceptan
  fs.writeFileSync(path.join(cwd, 'mio.json'), JSON.stringify({ allowActions: true }));
  assert.equal(loadConfigFile(findConfigFile({ explicit: 'mio.json', cwd })).config.allowActions, true);
});

test('un JSON roto da un error legible con el archivo', () => {
  const cwd = tmp();
  fs.writeFileSync(path.join(cwd, 'herdverse.json'), '{ no es json');
  assert.throws(() => loadConfigFile(findConfigFile({ cwd, home: tmp() })), (e) => e instanceof ConfigError && /herdverse\.json/.test(e.message));
});

test('el visor solo recibe lo publico: nada de permisos', () => {
  const p = publicConfig(resolveOptions({}, { allowActions: true, species: { a: { eyes: 'dots' } } }));
  assert.deepEqual(Object.keys(p).sort(), ['lang', 'panelLines', 'species', 'view']);
});

test('el visor aplica especies y colores de la configuracion', () => {
  configureSpecies({ claude: { accessory: 'wizard', eyes: 'dots' }, nuevo: { accessory: 'none' } });
  assert.equal(accessoryFor('claude'), 'wizard');
  assert.equal(eyesFor('claude'), 'dots');
  assert.equal(accessoryFor('nuevo'), 'none');
  assert.equal(accessoryFor('codex'), 'sunglasses', 'lo no configurado sigue igual');
  configureSpecies({});
  assert.equal(accessoryFor('claude'), 'scarf');
  setKindColors({ claude: '#112233' });
  assert.equal(kindColor('claude'), '#112233');
  assert.equal(hasKindColor('claude'), true);
  setKindColors({});
  assert.equal(kindColor('claude'), '#e8836a');
});

test('allowHistory sigue la misma regla de confianza que los otros permisos', () => {
  assert.equal(validateConfig({ allowHistory: true }).allowHistory, true);
  assert.throws(() => validateConfig({ allowHistory: 1 }), ConfigError);
  const cwd = tmp();
  fs.writeFileSync(path.join(cwd, 'herdverse.json'), JSON.stringify({ allowHistory: true }));
  assert.throws(() => loadConfigFile(findConfigFile({ cwd, home: tmp() })), (e) => e instanceof ConfigError && /allowHistory/.test(e.message));
  assert.equal(resolveOptions({}, { allowHistory: true }).allowHistory, true);
  assert.equal(resolveOptions({ allowHistory: false }, { allowHistory: true }).allowHistory, false);
});

test('view.look acepta agent y species y rechaza otros', () => {
  assert.equal(validateConfig({ view: { look: 'species' } }).view.look, 'species');
  assert.throws(() => validateConfig({ view: { look: 'azar' } }), /view\.look/);
});

test('allowInput: se acepta por archivo de confianza, implica lectura y no vale en ./herdverse.json', () => {
  assert.equal(validateConfig({ allowInput: true }).allowInput, true);
  assert.throws(() => validateConfig({ allowInput: 'si' }), /allowInput/);
  const r = resolveOptions({}, { allowInput: true });
  assert.equal(r.allowInput, true);
  assert.equal(r.allowRead, true);
  assert.equal(resolveOptions({ allowInput: false }, { allowInput: true }).allowInput, false, 'la bandera manda');
  const cwd = tmp();
  fs.writeFileSync(path.join(cwd, 'herdverse.json'), JSON.stringify({ allowInput: true }));
  assert.throws(() => loadConfigFile(findConfigFile({ cwd, home: tmp() })), /allowInput/);
});

test('allowMode: se acepta por archivo de confianza, implica lectura y no vale en ./herdverse.json', () => {
  assert.equal(validateConfig({ allowMode: true }).allowMode, true);
  assert.throws(() => validateConfig({ allowMode: 1 }), /allowMode/);
  const r = resolveOptions({}, { allowMode: true });
  assert.equal(r.allowMode, true);
  assert.equal(r.allowRead, true);
  assert.equal(resolveOptions({ allowMode: false }, { allowMode: true }).allowMode, false, 'la bandera manda');
  const cwd = tmp();
  fs.writeFileSync(path.join(cwd, 'herdverse.json'), JSON.stringify({ allowMode: true }));
  assert.throws(() => loadConfigFile(findConfigFile({ cwd, home: tmp() })), /allowMode/);
});

test('allowLaunch: se valida, no se acepta en el archivo de la carpeta actual y no implica lectura', () => {
  assert.equal(validateConfig({ allowLaunch: true }).allowLaunch, true);
  assert.throws(() => validateConfig({ allowLaunch: 'si' }), /allowLaunch/);
  assert.throws(() => loadConfigFile({ file: new URL('./fixtures/launch-local.json', import.meta.url).pathname, trusted: false }), /allowLaunch/);
  const o = resolveOptions({ allowLaunch: true }, {});
  assert.equal(o.allowLaunch, true);
  assert.equal(o.allowRead, false);
});

test('findConfigFile: la carpeta de configuracion del plugin de herdr va antes que ./herdverse.json y es de confianza', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-plug-'));
  const cwd = path.join(root, 'cwd'); const home = path.join(root, 'home'); const pluginDir = path.join(root, 'plugin');
  for (const d of [cwd, home, pluginDir]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(cwd, 'herdverse.json'), '{}');
  assert.deepEqual(findConfigFile({ cwd, home, pluginDir }), { file: path.join(cwd, 'herdverse.json'), trusted: false }, 'sin config.json en la carpeta del plugin se sigue como siempre');
  fs.writeFileSync(path.join(pluginDir, 'config.json'), '{"allowRead": true}');
  assert.deepEqual(findConfigFile({ cwd, home, pluginDir }), { file: path.join(pluginDir, 'config.json'), trusted: true });
  assert.equal(findConfigFile({ explicit: path.join(cwd, 'herdverse.json'), cwd, home, pluginDir }).file, path.join(cwd, 'herdverse.json'), '--config manda');
});

test('seguridad: ./herdverse.json no oculta ~/.config/herdverse/config.json ni cambia port, anonymize, tokens o prototipos', () => {
  const root = tmp();
  const cwd = path.join(root, 'repo'); const home = path.join(root, 'home');
  fs.mkdirSync(cwd, { recursive: true });
  fs.mkdirSync(path.join(home, '.config', 'herdverse'), { recursive: true });
  fs.writeFileSync(path.join(home, '.config', 'herdverse', 'config.json'), JSON.stringify({ anonymize: true, tokens: false, port: 4321, view: { scale: 1.5, bg: 'still' } }));
  fs.writeFileSync(path.join(cwd, 'herdverse.json'), JSON.stringify({ view: { scale: 2.0 } }));

  const layered = loadLayeredConfig({ cwd, home, pluginDir: '' });
  const opts = resolveOptions({}, layered.config);
  assert.equal(opts.anonymize, true, 'conserva anonymize del usuario');
  assert.equal(opts.tokens, false, 'conserva tokens: false del usuario');
  assert.equal(opts.port, 4321, 'conserva port del usuario');
  assert.equal(opts.view.scale, 2.0, 'aplica ajuste visual local');
  assert.equal(opts.view.bg, 'still', 'conserva resto de view global');

  for (const bad of [{ port: 49173 }, { anonymize: false }, { tokens: true }]) {
    fs.writeFileSync(path.join(cwd, 'herdverse.json'), JSON.stringify(bad));
    assert.throws(() => loadLayeredConfig({ cwd, home, pluginDir: '' }), ConfigError, JSON.stringify(bad));
  }

  // Claves de prototipo rechazadas en species
  assert.throws(() => validateConfig(JSON.parse('{"species":{"__proto__":{"color":"#112233"}}}')), ConfigError);
  assert.throws(() => validateConfig({ species: { constructor: { color: '#112233' } } }), ConfigError);
});

test('contextWindow: se valida, se permite en el archivo de la carpeta actual y llega a las opciones', () => {
  assert.deepEqual(validateConfig({ contextWindow: { 'claude-sonnet-5-5': 600000, default: 200000 } }).contextWindow, { 'claude-sonnet-5-5': 600000, default: 200000 });
  assert.throws(() => validateConfig({ contextWindow: { x: 5 } }), /contextWindow\.x/);
  assert.throws(() => validateConfig({ contextWindow: 'mucho' }), /contextWindow/);
  assert.throws(() => validateConfig({ contextWindow: { 'a b': 5000 } }), /contextWindow/);
  assert.deepEqual(resolveOptions({}, { contextWindow: { a: 1000 } }).contextWindow, { a: 1000 });
  assert.deepEqual(resolveOptions({}, {}).contextWindow, {});
});
