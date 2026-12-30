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
const logFile = path.join(root, '.ritual-launch.log');
const silent = process.argv.includes('--silent');

const REQUIRED_OUTPUTS = [
  'dist/index.html',
  'dist-electron/main.js',
  'dist-electron/preload.js',
  'dist-electron/updater.js',
  'dist-electron/libraryStore.js',
  'dist-electron/metadata.js',
  'dist-electron/videoMetadata.js',
];

const SOURCE_INPUTS = [
  'src',
  'electron',
  'index.html',
  'vite.config.ts',
  'tsconfig.json',
  'tsconfig.electron.json',
  'package.json',
];

let logFd = null;
if (silent) {
  try {
    logFd = fs.openSync(logFile, 'w');
  } catch {
    logFd = null;
  }
}

function logLine(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  if (silent) {
    if (logFd !== null) {
      try {
        fs.writeSync(logFd, line);
      } catch {
        /* ignore */
      }
    }
  } else {
    process.stdout.write(`${msg}\n`);
  }
}

function logError(msg) {
  const line = `[${new Date().toISOString()}] ERROR: ${msg}\n`;
  if (silent) {
    if (logFd !== null) {
      try {
        fs.writeSync(logFd, line);
      } catch {
        /* ignore */
      }
    }
  } else {
    process.stderr.write(`${msg}\n`);
  }
}

function closeLog() {
  if (logFd !== null) {
    try {
      fs.closeSync(logFd);
    } catch {
      /* ignore */
    }
    logFd = null;
  }
}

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

function collectSourceEntries(target, acc) {
  try {
    const st = fs.statSync(target);
    if (st.isFile()) {
      const rel = path.relative(root, target).split(path.sep).join('/');
      acc.push({ rel, size: st.size, mtimeMs: st.mtimeMs });
      return;
    }
    if (!st.isDirectory()) return;
    const entries = fs.readdirSync(target, { withFileTypes: true });
    for (const entry of entries) {
      collectSourceEntries(path.join(target, entry.name), acc);
    }
  } catch {
    /* ignore missing */
  }
}

function computeSourceState() {
  const entries = [];
  for (const item of SOURCE_INPUTS) {
    collectSourceEntries(path.join(root, item), entries);
  }
  entries.sort((a, b) => a.rel.localeCompare(b.rel));
  const hash = crypto.createHash('sha1');
  let latestMtime = 0;
  for (const e of entries) {
    hash.update(`${e.rel}:${e.size}:${Math.round(e.mtimeMs)}\n`);
    if (e.mtimeMs > latestMtime) latestMtime = e.mtimeMs;
  }
  return { srcMtime: latestMtime, srcFingerprint: hash.digest('hex') };
}

function resolveElectronExecutable(repoRoot) {
  const electronDir = path.join(repoRoot, 'node_modules', 'electron');
  const pathTxt = path.join(electronDir, 'path.txt');
  let rel = '';
  try {
    rel = fs.readFileSync(pathTxt, 'utf8').trim();
  } catch {
    if (process.platform === 'win32') rel = 'electron.exe';
    else if (process.platform === 'darwin') rel = 'Electron.app/Contents/MacOS/Electron';
    else rel = 'electron';
  }
  if (!rel) return null;
  const full = path.join(electronDir, 'dist', rel);
  return fs.existsSync(full) ? full : null;
}

const cleanEnv = { ...process.env };
delete cleanEnv.ELECTRON_RUN_AS_NODE;

function runNpm(args, stdio) {
  if (process.platform === 'win32') {
    const npmCli = path.join(
      path.dirname(process.execPath),
      'node_modules',
      'npm',
      'bin',
      'npm-cli.js',
    );
    if (fs.existsSync(npmCli)) {
      return spawnSync(process.execPath, [npmCli, ...args], {
        cwd: root,
        env: cleanEnv,
        stdio,
        shell: false,
        windowsHide: silent,
      });
    }
    return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `npm ${args.join(' ')}`], {
      cwd: root,
      env: cleanEnv,
      stdio,
      shell: false,
      windowsHide: silent,
    });
  }
  return spawnSync('npm', args, {
    cwd: root,
    env: cleanEnv,
    stdio,
  });
}

const stepStdio = silent ? (logFd !== null ? ['ignore', logFd, logFd] : 'ignore') : 'inherit';
const stamp = readStamp();
const lockHash = fileHash(path.join(root, 'package-lock.json'));
let electronExe = resolveElectronExecutable(root);

const needsInstall = !electronExe || (lockHash && stamp.lockHash !== lockHash);
if (needsInstall) {
  logLine('Installing / updating dependencies (npm install)...');
  const res = runNpm(['install'], stepStdio);
  if (res.error) {
    logError(`Failed to run npm install: ${res.error.message}`);
  }
  if (res.status !== 0) {
    electronExe = resolveElectronExecutable(root);
    if (!electronExe) {
      logError(`npm install failed (exit ${res.status ?? 'unknown'}) and Electron binary is missing.`);
      closeLog();
      process.exit(res.status || 1);
    }
    logLine(
      `Warning: npm install exited with code ${res.status ?? 'unknown'}, continuing with existing Electron install.`,
    );
  } else {
    stamp.lockHash = lockHash;
    writeStamp(stamp);
    electronExe = resolveElectronExecutable(root);
  }
}

if (!electronExe) {
  logError('Electron executable could not be found in node_modules/electron/dist.');
  closeLog();
  process.exit(1);
}

const missingOutput = REQUIRED_OUTPUTS.some((rel) => !fs.existsSync(path.join(root, rel)));
let buildMtime = 0;
if (!missingOutput) {
  buildMtime = Math.min(
    ...REQUIRED_OUTPUTS.map((rel) => fs.statSync(path.join(root, rel)).mtimeMs),
  );
}
const { srcMtime, srcFingerprint } = computeSourceState();
const needsBuild =
  missingOutput ||
  srcMtime > buildMtime ||
  Boolean(stamp.srcFingerprint && stamp.srcFingerprint !== srcFingerprint);

if (needsBuild) {
  logLine('Building Ritual Remembrance (npm run build)...');
  const res = runNpm(['run', 'build'], stepStdio);
  if (res.error) {
    logError(`Failed to run npm run build: ${res.error.message}`);
    closeLog();
    process.exit(1);
  }
  if (res.status !== 0) {
    logError(`npm run build failed (exit ${res.status ?? 'unknown'}).`);
    closeLog();
    process.exit(res.status || 1);
  }
  stamp.srcFingerprint = srcFingerprint;
  stamp.builtAt = new Date().toISOString();
  writeStamp(stamp);
}

logLine(`Launching Electron: ${electronExe}`);
const child = spawn(electronExe, [root], {
  cwd: root,
  env: cleanEnv,
  detached: silent,
  stdio: silent ? (logFd !== null ? ['ignore', logFd, logFd] : 'ignore') : 'inherit',
  shell: false,
  windowsHide: false,
});

if (silent) {
  let settled = false;
  const finish = (code) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    closeLog();
    process.exit(code);
  };

  const timer = setTimeout(() => {
    child.unref();
    finish(0);
  }, 900);

  child.once('error', (err) => {
    logError(`Failed to launch Electron: ${err.message}`);
    finish(1);
  });

  child.once('exit', (code, signal) => {
    if (code === 0) {
      finish(0);
      return;
    }
    logError(`Electron exited early (code=${code}, signal=${signal || 'none'}).`);
    finish(code || 1);
  });
} else {
  child.once('error', (err) => {
    logError(`Failed to launch Electron: ${err.message}`);
    process.exit(1);
  });
  child.once('exit', (code) => process.exit(code ?? 0));
}
