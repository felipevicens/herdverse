// Configuracion de herdverse. Orden de prioridad: banderas de la linea de comandos, archivo
// de configuracion, valores por defecto. El archivo se busca (en este orden) en:
//   --config RUTA, $HERDR_PLUGIN_CONFIG_DIR/config.json (si corre como plugin de herdr), ./herdverse.json, ~/.config/herdverse/config.json
// Los permisos (allowRead, allowActions, allowInput, allowMode, allowLaunch, allowHistory) solo se aceptan de --config o del archivo del home:
// un herdverse.json que viaja dentro de un repositorio ajeno no puede activarlos.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ACCESSORY_NAMES, EYE_STYLE_NAMES, LOOK_MODES } from '../web/accessories.js';
import { LANGS, t } from '../web/i18n.js';

export const DEFAULTS = Object.freeze({
  port: 0,
  anonymize: false,
  allowRead: false,
  allowActions: false,
  allowHistory: false,
  allowInput: false,
  allowMode: false,
  allowLaunch: false,
  lang: null, // null: el visor usa el idioma del navegador
  tokens: true,
  contextWindow: Object.freeze({}), // limite de contexto por modelo para el porcentaje (ver README)
  panelLines: 400,
  view: Object.freeze({ scale: 1.6, bg: 'slow', cell: 8, seed: 7, look: 'agent' }),
  species: Object.freeze({}),
});

const TOP_KEYS = ['port', 'anonymize', 'allowRead', 'allowActions', 'allowHistory', 'allowInput', 'allowMode', 'allowLaunch', 'tokens', 'contextWindow', 'panelLines', 'lang', 'view', 'species'];
const UNTRUSTED_KEYS = new Set(['panelLines', 'lang', 'view', 'species', 'contextWindow']);
const PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_CONFIG_BYTES = 64 * 1024;
const VIEW_KEYS = ['scale', 'bg', 'cell', 'seed', 'look'];
const SPECIES_KEYS = ['accessory', 'eyes', 'color'];
const BGS = ['still', 'slow', 'full'];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export class ConfigError extends Error {
  constructor(problems, file) {
    super(`${t('cfg.invalid', { file: file ? ` (${file})` : '' })}\n  - ${problems.join('\n  - ')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

// Devuelve la configuracion limpia o lanza ConfigError con TODOS los problemas a la vez.
export function validateConfig(raw, file = null) {
  const bad = [];
  const out = {};
  if (!isObj(raw)) throw new ConfigError([t('cfg.notObject')], file);
  for (const k of Object.keys(raw)) if (!TOP_KEYS.includes(k)) bad.push(t('cfg.unknownKey', { key: k, valid: TOP_KEYS.join(', ') }));

  const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (Object.hasOwn(raw, 'port')) { if (int(raw.port, 0, 65535)) out.port = raw.port; else bad.push(t('cfg.port')); }
  for (const k of ['anonymize', 'allowRead', 'allowActions', 'allowHistory', 'allowInput', 'allowMode', 'allowLaunch', 'tokens']) {
    if (Object.hasOwn(raw, k)) { if (typeof raw[k] === 'boolean') out[k] = raw[k]; else bad.push(t('cfg.bool', { key: k })); }
  }
  if (Object.hasOwn(raw, 'panelLines')) { if (int(raw.panelLines, 20, 500)) out.panelLines = raw.panelLines; else bad.push(t('cfg.panelLines')); }
  if (Object.hasOwn(raw, 'contextWindow')) {
    if (!isObj(raw.contextWindow)) bad.push(t('cfg.contextWindow'));
    else {
      const cw = {};
      for (const [model, n] of Object.entries(raw.contextWindow)) {
        if (PROTO_KEYS.has(model) || !/^[\w.:/-]{1,80}$/.test(model) || !int(n, 1000, 100_000_000)) bad.push(t('cfg.contextWindowEntry', { key: model }));
        else cw[model] = n;
      }
      out.contextWindow = cw;
    }
  }
  if (Object.hasOwn(raw, 'lang')) { if (LANGS.includes(raw.lang)) out.lang = raw.lang; else bad.push(t('cfg.lang', { valid: LANGS.join(', ') })); }

  if (Object.hasOwn(raw, 'view')) {
    if (!isObj(raw.view)) bad.push(t('cfg.viewObject'));
    else {
      const v = {};
      for (const k of Object.keys(raw.view)) if (!VIEW_KEYS.includes(k)) bad.push(t('cfg.unknownKey', { key: `view.${k}`, valid: VIEW_KEYS.join(', ') }));
      if (Object.hasOwn(raw.view, 'scale')) { if (typeof raw.view.scale === 'number' && raw.view.scale >= 0.5 && raw.view.scale <= 4) v.scale = raw.view.scale; else bad.push(t('cfg.scale')); }
      if (Object.hasOwn(raw.view, 'bg')) { if (BGS.includes(raw.view.bg)) v.bg = raw.view.bg; else bad.push(t('cfg.oneOf', { key: 'view.bg', valid: BGS.join(', ') })); }
      if (Object.hasOwn(raw.view, 'cell')) { if (int(raw.view.cell, 4, 32)) v.cell = raw.view.cell; else bad.push(t('cfg.cell')); }
      if (Object.hasOwn(raw.view, 'seed')) { if (Number.isInteger(raw.view.seed)) v.seed = raw.view.seed; else bad.push(t('cfg.seed')); }
      if (Object.hasOwn(raw.view, 'look')) { if (LOOK_MODES.includes(raw.view.look)) v.look = raw.view.look; else bad.push(t('cfg.oneOf', { key: 'view.look', valid: LOOK_MODES.join(', ') })); }
      out.view = v;
    }
  }

  if (Object.hasOwn(raw, 'species')) {
    if (!isObj(raw.species)) bad.push(t('cfg.speciesObject'));
    else {
      const sp = Object.create(null);
      for (const [kind, spec] of Object.entries(raw.species)) {
        const where = `species.${kind}`;
        if (!/^[\w.-]{1,32}$/.test(kind) || PROTO_KEYS.has(kind)) { bad.push(t('cfg.badType', { key: where })); continue; }
        if (!isObj(spec)) { bad.push(t('cfg.mustObject', { key: where })); continue; }
        const s = {};
        for (const k of Object.keys(spec)) if (!SPECIES_KEYS.includes(k)) bad.push(t('cfg.unknownKey', { key: `${where}.${k}`, valid: SPECIES_KEYS.join(', ') }));
        if (Object.hasOwn(spec, 'accessory')) { if (spec.accessory === 'none' || ACCESSORY_NAMES.includes(spec.accessory)) s.accessory = spec.accessory; else bad.push(t('cfg.accessory', { key: where, valid: ACCESSORY_NAMES.join(', ') })); }
        if (Object.hasOwn(spec, 'eyes')) { if (EYE_STYLE_NAMES.includes(spec.eyes)) s.eyes = spec.eyes; else bad.push(t('cfg.oneOf', { key: `${where}.eyes`, valid: EYE_STYLE_NAMES.join(', ') })); }
        if (Object.hasOwn(spec, 'color')) { if (typeof spec.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(spec.color)) s.color = spec.color.toLowerCase(); else bad.push(t('cfg.color', { key: where })); }
        sp[kind] = s;
      }
      out.species = sp;
    }
  }

  if (bad.length) throw new ConfigError(bad, file);
  return out;
}

// Busca el archivo. `explicit` (--config) tiene que existir; los demas son opcionales.
export function findConfigFile({ explicit = null, cwd = process.cwd(), home = os.homedir(), pluginDir = process.env.HERDR_PLUGIN_CONFIG_DIR } = {}) {
  if (explicit) {
    const p = path.resolve(cwd, explicit);
    if (!fs.existsSync(p)) throw new ConfigError([t('cfg.noFile', { path: p })]);
    return { file: p, trusted: true };
  }
  // la carpeta de configuracion del plugin la crea herdr para el usuario y no viaja con ningun repo: es de confianza
  const fromPlugin = pluginDir ? path.join(pluginDir, 'config.json') : null;
  if (fromPlugin && fs.existsSync(fromPlugin)) return { file: fromPlugin, trusted: true };
  const local = path.join(cwd, 'herdverse.json');
  if (fs.existsSync(local)) return { file: local, trusted: false };
  const global = path.join(home, '.config', 'herdverse', 'config.json');
  if (fs.existsSync(global)) return { file: global, trusted: true };
  return null;
}

export function loadConfigFile(found) {
  if (!found) return { file: null, config: {} };
  let raw;
  try {
    const st = fs.lstatSync(found.file);
    if (!found.trusted && (!st.isFile() || st.size > MAX_CONFIG_BYTES)) throw new Error('untrusted config must be a small regular file');
    raw = JSON.parse(fs.readFileSync(found.file, 'utf8'));
  } catch (err) { throw new ConfigError([t('cfg.badJson', { message: err.message })], found.file); }
  const config = validateConfig(raw, found.file);
  if (!found.trusted) {
    const blocked = Object.keys(config).filter((k) => !UNTRUSTED_KEYS.has(k));
    if (blocked.length) {
      throw new ConfigError([
        t('cfg.untrusted1'),
        t('cfg.untrusted2'),
      ], found.file);
    }
  }
  return { file: found.file, config };
}

// Carga la configuracion de confianza del usuario (plugin o ~/.config/herdverse/config.json) como base
// y superpone encima solo las claves visuales de ./herdverse.json (sin que pueda ocultar anonymize/tokens/port).
export function loadLayeredConfig({ explicit = null, cwd = process.cwd(), home = os.homedir(), pluginDir = process.env.HERDR_PLUGIN_CONFIG_DIR } = {}) {
  if (explicit) {
    const loaded = loadConfigFile(findConfigFile({ explicit, cwd, home, pluginDir }));
    return { file: loaded.file, files: loaded.file ? [loaded.file] : [], config: loaded.config };
  }
  const fromPlugin = pluginDir ? path.join(pluginDir, 'config.json') : null;
  const globalPath = path.join(home, '.config', 'herdverse', 'config.json');
  const trustedFile = fromPlugin && fs.existsSync(fromPlugin) ? fromPlugin : (fs.existsSync(globalPath) ? globalPath : null);
  const localPath = path.join(cwd, 'herdverse.json');
  const base = trustedFile ? loadConfigFile({ file: trustedFile, trusted: true }) : { file: null, config: {} };
  const local = fs.existsSync(localPath) ? loadConfigFile({ file: localPath, trusted: false }) : { file: null, config: {} };
  const files = [base.file, local.file].filter(Boolean);
  const mergedSpecies = Object.assign(Object.create(null), base.config.species ?? {}, local.config.species ?? {});
  return {
    file: files.join(', ') || null,
    files,
    config: {
      ...base.config,
      ...(local.config.panelLines !== undefined ? { panelLines: local.config.panelLines } : {}),
      ...(local.config.lang !== undefined ? { lang: local.config.lang } : {}),
      ...(base.config.view || local.config.view ? { view: { ...(base.config.view ?? {}), ...(local.config.view ?? {}) } } : {}),
      ...(Object.keys(mergedSpecies).length ? { species: mergedSpecies } : {}),
    },
  };
}

// banderas (solo las puestas de verdad) > archivo > valores por defecto
export function resolveOptions(flags = {}, fileConfig = {}) {
  const pick = (k) => (flags[k] !== undefined ? flags[k] : fileConfig[k] !== undefined ? fileConfig[k] : DEFAULTS[k]);
  const allowActions = pick('allowActions');
  const allowInput = pick('allowInput');
  const allowMode = pick('allowMode');
  const allowLaunch = pick('allowLaunch');
  return {
    port: pick('port'),
    anonymize: pick('anonymize'),
    allowActions,
    allowInput,
    allowMode,
    allowLaunch,
    lang: pick('lang'),
    allowRead: pick('allowRead') || allowActions || allowInput || allowMode,
    allowHistory: pick('allowHistory'),
    tokens: pick('tokens'),
    panelLines: pick('panelLines'),
    contextWindow: pick('contextWindow'),
    view: { ...DEFAULTS.view, ...(fileConfig.view ?? {}) },
    species: fileConfig.species ?? {},
  };
}

// Lo que el visor puede conocer: nada secreto ni de permisos.
export const publicConfig = (opts) => ({ view: opts.view, species: opts.species, panelLines: opts.panelLines, lang: opts.lang });
