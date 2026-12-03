// Opens the desktop window. If the Electron runtime did not get downloaded during
// `npm install` (some setups block install scripts), fetch it first.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function electronBinary() {
  try {
    const bin = require('electron');
    return typeof bin === 'string' && existsSync(bin) ? bin : null;
  } catch {
    return null;
  }
}

let bin = electronBinary();
if (!bin) {
  console.log('Downloading the Electron runtime (first run only)…');
  const r = spawnSync(process.execPath, [require.resolve('electron/install.js')], { stdio: 'inherit', cwd: root });
  if (r.status !== 0) {
    console.error('\nCould not download Electron. Check your internet connection and run "npm install" again.');
    console.error('You can still play in a browser with:  npm run dev');
    process.exit(1);
  }
  bin = electronBinary();
}
if (!bin) {
  console.error('Electron is not installed. Run "npm install" and try again, or play in a browser with "npm run dev".');
  process.exit(1);
}

const child = spawn(bin, [root, ...process.argv.slice(2)], { stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 0));
