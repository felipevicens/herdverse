// Abre el visor en el navegador, sin dependencias. Es un extra de comodidad: si no hay forma de
// abrirlo, el usuario tiene la URL impresa en la terminal.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';

const SAFE_LOCAL_URL = /^http:\/\/127\.0\.0\.1:\d{1,5}\/(?:[?#][A-Za-z0-9=&._%-]+)?$/;

// Lista de comandos a probar, en orden, para cada sistema.
export function openCommands(url, { platform = process.platform, env = process.env } = {}) {
  if (platform === 'darwin') return [['open', url]];
  if (platform === 'win32') return [['cmd', '/c', 'start', '', url]];
  // en WSL el navegador esta en Windows: wslview si existe y, si no, xdg-open
  if (env.WSL_DISTRO_NAME) return [['wslview', url], ['xdg-open', url]];
  return [['xdg-open', url]];
}

// Solo abre cuando hay una terminal delante: no en CI, ni con la salida redirigida.
export const shouldOpen = ({ isTTY = process.stdout.isTTY, env = process.env } = {}) => Boolean(isTTY) && !env.CI;

// Directorio base para archivos temporales: prefiere el estado privado del plugin de herdr.
export function tempBaseDir(env = process.env) {
  const stateDir = typeof env.HERDR_PLUGIN_STATE_DIR === 'string' ? env.HERDR_PLUGIN_STATE_DIR.trim() : '';
  if (stateDir) {
    try {
      fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
      return stateDir;
    } catch {}
  }
  return os.tmpdir();
}

// En Linux/macOS nativos evita poner el token o codigo de arranque en argv usando un archivo HTML 0600 temporal.
// En WSL/Windows los navegadores no abren rutas /tmp de Linux; ahi la URL lleva un codigo de un solo uso (?code=).
export function openBrowser(url, opts = {}) {
  if (!SAFE_LOCAL_URL.test(String(url ?? ''))) throw new Error('URL de visor no valida');
  const platform = opts.platform ?? process.platform;
  const env = opts.env ?? process.env;
  const spawnFn = opts.spawn ?? spawn;
  let target = url;
  let cleanup = () => {};
  if (platform !== 'win32' && !env.WSL_DISTRO_NAME) {
    const dir = fs.mkdtempSync(path.join(tempBaseDir(env), 'herdverse-open-'));
    fs.chmodSync(dir, 0o700);
    const htmlFile = path.join(dir, 'open.html');
    const html = `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="refresh" content="0;url=${url}">`;
    fs.writeFileSync(htmlFile, html, { mode: 0o600 });
    target = pathToFileURL(htmlFile).href;
    cleanup = () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };
    const timer = setTimeout(cleanup, 15_000);
    timer.unref();
  }
  const tryNext = (list) => {
    const [cmd, ...args] = list[0] ?? [];
    if (!cmd) return;
    const child = spawnFn(cmd, args, { stdio: 'ignore', detached: true });
    child.on('error', () => tryNext(list.slice(1)));
    child.unref();
  };
  tryNext(openCommands(target, opts));
  return cleanup;
}
