#!/usr/bin/env node
// herdverse: puente entre herdr y el visor. Uso:
//   herdverse [--demo] [--anonymize] [--port N] [--socket RUTA]
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createState } from './state.mjs';
import { createActions } from './actions.mjs';
import { createHistory } from './history.mjs';
import { createTranscriptSource } from './cost/transcripts.mjs';
import { openBrowser, shouldOpen } from './open.mjs';
import { startTokens } from './cost/poller.mjs';
import { request as herdrRequest } from './herdr-client.mjs';
import { createBridgeServer, newToken } from './server.mjs';
import { startLive } from './live.mjs';
import { startDemo } from './demo.mjs';
import { defaultSocketPath } from './herdr-client.mjs';
import { LANGS, envLang, normalizeLang, setLang, t } from '../web/i18n.js';
import { loadLayeredConfig, resolveOptions, publicConfig, ConfigError } from './config.mjs';

// Solo se rellenan las banderas que el usuario puso de verdad, para que ganen al archivo.
function parseArgs(argv) {
  const opts = { demo: false, socket: defaultSocketPath(), help: false, config: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--demo') opts.demo = true;
    else if (a === '--anonymize') opts.anonymize = true;
    else if (a === '--allow-read') opts.allowRead = true;
    else if (a === '--allow-actions') opts.allowActions = true;
    else if (a === '--no-allow-actions') opts.allowActions = false;
    else if (a === '--allow-mode') opts.allowMode = true;
    else if (a === '--no-allow-mode') opts.allowMode = false;
    else if (a === '--allow-launch') opts.allowLaunch = true;
    else if (a === '--no-allow-launch') opts.allowLaunch = false;
    else if (a === '--allow-input') opts.allowInput = true;
    else if (a === '--no-allow-input') opts.allowInput = false;
    else if (a === '--open') opts.open = true;
    else if (a === '--no-open') opts.open = false;
    else if (a === '--tokens') opts.tokens = true;
    else if (a === '--no-tokens') opts.tokens = false;
    else if (a === '--allow-history') opts.allowHistory = true;
    else if (a === '--no-allow-history') opts.allowHistory = false;
    else if (a === '--no-allow-read') { opts.allowRead = false; opts.allowActions = false; opts.allowInput = false; opts.allowMode = false; }
    else if (a === '--port') opts.port = Number(argv[++i]);
    else if (a === '--socket') opts.socket = argv[++i];
    else if (a === '--config') opts.config = argv[++i];
    else if (a === '--lang') opts.lang = argv[++i];
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(t('cli.unknownArg', { arg: a }));
  }
  if (opts.port !== undefined && (!Number.isInteger(opts.port) || opts.port < 0 || opts.port > 65535)) throw new Error(t('cli.badPort'));
  if (argv.includes('--config') && !opts.config) throw new Error(t('cli.needsPath'));
  if (argv.includes('--lang') && !normalizeLang(opts.lang)) throw new Error(t('cli.badLang', { langs: LANGS.join(', ') }));
  if (opts.lang) opts.lang = normalizeLang(opts.lang);
  return opts;
}


async function main() {
  setLang(envLang(process.env)); // la terminal sigue el idioma del sistema; --lang lo cambia
  const flags = parseArgs(process.argv.slice(2));
  if (flags.help) { process.stdout.write(t('cli.help')); return; }
  const loaded = loadLayeredConfig({ explicit: flags.config });
  const opts = { demo: flags.demo, socket: flags.socket, ...resolveOptions(flags, loaded.config) };
  if (flags.lang) setLang(flags.lang);

  if (opts.anonymize && !opts.demo && (opts.allowRead || opts.allowHistory || opts.allowLaunch)) {
    throw new Error(t('cli.anonymize'));
  }

  const state = createState({ anonymize: opts.anonymize, source: opts.demo ? 'demo' : 'herdr' });
  const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
  const token = newToken();
  let actions = null;
  const source = opts.demo
    ? startDemo(state)
    : startLive(state, {
      socket: opts.socket,
      onError: (err) => process.stderr.write(`${t('cli.warn')} ${err.code ?? 'error'}: ${err.message}\n`),
    });

  if (opts.allowRead || opts.allowLaunch) {
    const request = opts.demo ? source.request : (method, params) => herdrRequest(method, params, { socket: opts.socket });
    actions = createActions({ request, state, allowRead: opts.allowRead, allowActions: opts.allowActions, allowInput: opts.allowInput, allowMode: opts.allowMode, allowLaunch: opts.allowLaunch && !opts.demo, defaultLines: opts.panelLines });
  }
  const history = opts.allowHistory ? createHistory({ state, allow: true, load: opts.demo ? source.history : null }) : null;
  const bridge = createBridgeServer({ state, token, port: opts.port, webRoot: fs.existsSync(webRoot) ? webRoot : null, actions, history, config: publicConfig(opts) });
  const port = await bridge.listen();

  await source.ready;
  const tokenPoll = opts.tokens
    ? startTokens({ state, source: opts.demo ? source.tokens : createTranscriptSource({ windows: opts.contextWindow }), onError: (err) => process.stderr.write(`${t('cli.warn')} tokens: ${err.message}\n`) })
    : null;
  const modes = [opts.demo ? t('cli.mode.demo') : t('cli.mode.herdr'), opts.anonymize && t('cli.mode.anon'), opts.allowRead && t('cli.mode.read'), opts.allowActions && t('cli.mode.actions'), opts.allowInput && t('cli.mode.input'), opts.allowMode && t('cli.mode.mode'), opts.allowLaunch && t('cli.mode.launch'), opts.allowHistory && t('cli.mode.history')].filter(Boolean);
  process.stdout.write(`${t('cli.ready', { modes: modes.join(', ') })}\n`);
  if (loaded.file) process.stdout.write(`  ${t('cli.config')} ${loaded.file}\n`);
  process.stdout.write(`  ${t('cli.viewer')} http://127.0.0.1:${port}/#token=${token}\n`);
  process.stdout.write(`  ${t('cli.state')} http://127.0.0.1:${port}/state?token=${token}\n`);
  process.stdout.write(`  ${t('cli.events')} http://127.0.0.1:${port}/events?token=${token}\n`);

  let cleanupOpen = () => {};
  if (flags.open ?? shouldOpen()) {
    const code = bridge.issueBootstrapCode();
    cleanupOpen = openBrowser(`http://127.0.0.1:${port}/?code=${code}`);
  }

  const stop = async () => { cleanupOpen(); tokenPoll?.stop(); (source.stop ?? (() => {}))(); await bridge.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err) => {
  process.stderr.write(`${err instanceof ConfigError ? '' : `${t('cli.error')} `}${err.message}\n`);
  process.exit(1);
});
