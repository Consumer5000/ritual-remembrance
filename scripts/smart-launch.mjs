/**
 * Smart launcher for Ritual Remembrance.
 * Skips redundant `npm install` and `npm run build` when nothing changed so desktop icon launches feel instant.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const stampFile = path.join(root, '.ritual-build-stamp.json');
const silent = process.argv.includes('--silent');

function readStamp() {
  try {
    return JSON.parse(fs.readFileSync(stampFile, 'utf8'));
  } catch {
    return {};
  }
}

function writeStamp(data) {
  try {
    fs.writeFileSync(stampFile, JSON.stringify(data, null, 2));
  } catch {
    /* non-fatal */
  }
}

function fileHash(p) {
  try {
    return crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex');
  } catch {
    return '';
  }
}

function newestMtime(dirOrFile) {
  let latest = 0;
  try {
    const st = fs.statSync(dirOrFile);
    if (st.isFile()) return st.mtimeMs;
    for (const entry of fs.readdirSync(dirOrFile, { withFileTypes: true })) {
      const full = path.join(dirOrFile, entry.name);
      if (entry.isDirectory()) latest = Math.max(latest, newestMtime(full));
      else if (entry.isFile()) latest = Math.max(latest, fs.statSync(full).mtimeMs);
    }
  } catch {
    /* ignore missing */
  }
  return latest;
}

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const stamp = readStamp();
const lockHash = fileHash(path.join(root, 'package-lock.json'));
const electronBin = path.join(
  root,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'electron.cmd' : 'electron',
);

const needsInstall = !fs.existsSync(electronBin) || (lockHash && stamp.lockHash !== lockHash);
if (needsInstall) {
  if (!silent) console.log('Installing / updating dependencies...');
  const res = spawnSync(npmCmd, ['install'], {
    cwd: root,
    stdio: silent ? 'ignore' : 'inherit',
    shell: process.platform === 'win32',
  });
  if (res.status !== 0) process.exit(res.status ?? 1);
  stamp.lockHash = lockHash;
  writeStamp(stamp);
}

const distWeb = path.join(root, 'dist', 'index.html');
const distMain = path.join(root, 'dist-electron', 'main.js');
const buildMtime =
  fs.existsSync(distWeb) && fs.existsSync(distMain)
    ? Math.min(fs.statSync(distWeb).mtimeMs, fs.statSync(distMain).mtimeMs)
    : 0;
const srcMtime = Math.max(
  newestMtime(path.join(root, 'src')),
  newestMtime(path.join(root, 'electron')),
  newestMtime(path.join(root, 'index.html')),
  newestMtime(path.join(root, 'vite.config.ts')),
  newestMtime(path.join(root, 'package.json')),
);

if (buildMtime === 0 || srcMtime > buildMtime) {
  if (!silent) console.log('Building Ritual Remembrance...');
  const res = spawnSync(npmCmd, ['run', 'build'], {
    cwd: root,
    stdio: silent ? 'ignore' : 'inherit',
    shell: process.platform === 'win32',
  });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

const child = spawn(electronBin, ['.'], {
  cwd: root,
  detached: silent,
  stdio: silent ? 'ignore' : 'inherit',
  shell: process.platform === 'win32',
  windowsHide: silent,
});

if (silent) {
  child.unref();
  process.exit(0);
}
child.on('exit', (code) => process.exit(code ?? 0));
