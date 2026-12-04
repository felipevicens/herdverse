// Lo invoca herdr (acciones de herdr-plugin.toml): abre en segundo plano la pestana del plugin donde corre el puente.
// Se usa HERDR_BIN_PATH, el binario de herdr que esta en marcha, para no depender del PATH.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PANES = new Set(['viewer', 'viewer-controls', 'viewer-demo']);

export function buildOpenArgs(entrypoint, env = process.env) {
  if (!PANES.has(entrypoint)) return null;
  const args = [
    'plugin', 'pane', 'open',
    '--plugin', env.HERDR_PLUGIN_ID || 'herdverse',
    '--entrypoint', entrypoint,
    '--no-focus',
  ];
  if (env.HERDR_WORKSPACE_ID) args.push('--workspace', env.HERDR_WORKSPACE_ID);
  return args;
}

const isMain = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const entrypoint = process.argv[2];
  const args = buildOpenArgs(entrypoint, process.env);
  if (!args) {
    process.stderr.write(`panel desconocido: ${entrypoint}\n`);
    process.exit(2);
  }
  const herdr = process.env.HERDR_BIN_PATH || 'herdr';
  const res = spawnSync(herdr, args, { encoding: 'utf8' });
  process.stdout.write(res.stdout ?? '');
  process.stderr.write(res.stderr ?? '');
  process.exit(res.status ?? 1);
}
