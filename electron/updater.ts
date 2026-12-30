import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFile, execFileSync } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

const REPO_OWNER = 'Consumer5000';
const REPO_NAME = 'ritual-remembrance';
const BRANCH = 'main';
const REPO_URL = `https://github.com/${REPO_OWNER}/${REPO_NAME}`;
const META_FILENAME = '.ritual-install-meta.json';
const STAMP_FILENAME = '.ritual-build-stamp.json';

const PRESERVE_PREFIXES = [
  'node_modules/',
  'release/',
  'dist/',
  'dist-electron/',
  '.git/',
  '.ritual-install-meta.json',
  '.ritual-build-stamp.json',
  '.ritual-launch.log',
];

export interface UpdateCommit {
  sha: string;
  message: string;
  date: string;
}

export interface UpdateStatus {
  installMode: 'git' | 'zip' | 'packaged';
  branch: string;
  currentSha: string;
  latestSha: string;
  behindCount: number;
  updateAvailable: boolean;
  canSyncLatest?: boolean;
  dirty: boolean;
  commits: UpdateCommit[];
  repoUrl: string;
  checkedAt: string;
  error: string | null;
}

export interface UpdateApplyResult {
  ok: boolean;
  updatedToSha: string;
  message: string;
  needsRestart: boolean;
}

function hasGit(repoRoot: string): boolean {
  if (!fs.existsSync(path.join(repoRoot, '.git'))) return false;
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

function readMeta(repoRoot: string): { sha?: string; message?: string; updatedAt?: string } {
  try {
    return JSON.parse(fs.readFileSync(path.join(repoRoot, META_FILENAME), 'utf8'));
  } catch {
    return {};
  }
}

function writeMeta(repoRoot: string, data: { sha?: string; message?: string; updatedAt?: string }) {
  try {
    fs.writeFileSync(path.join(repoRoot, META_FILENAME), JSON.stringify(data, null, 2));
  } catch {
    /* non-fatal */
  }
}

function readPkgVersion(repoRoot: string): string {
  try {
    return JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')).version || '1.0.0';
  } catch {
    return '1.0.0';
  }
}

function sha1OfFile(filePath: string): string {
  try {
    return crypto.createHash('sha1').update(fs.readFileSync(filePath)).digest('hex');
  } catch {
    return '';
  }
}

function syncBuildStampLock(repoRoot: string): void {
  const stampPath = path.join(repoRoot, STAMP_FILENAME);
  const lockHash = sha1OfFile(path.join(repoRoot, 'package-lock.json'));
  try {
    let existing: Record<string, any> = {};
    if (fs.existsSync(stampPath)) {
      existing = JSON.parse(fs.readFileSync(stampPath, 'utf8')) || {};
    }
    delete existing.srcFingerprint;
    existing.lockHash = lockHash;
    existing.builtAt = new Date().toISOString();
    fs.writeFileSync(stampPath, JSON.stringify(existing, null, 2));
  } catch {
    /* non-fatal */
  }
}

function shouldPreserve(relPosix: string): boolean {
  return PRESERVE_PREFIXES.some(
    (prefix) => relPosix === prefix.replace(/\/$/, '') || relPosix.startsWith(prefix)
  );
}

function copyDirFiltered(srcRoot: string, currentDir: string, destRoot: string): void {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    const rel = path.relative(srcRoot, full).split(path.sep).join('/');
    if (shouldPreserve(rel)) continue;
    if (entry.isDirectory()) {
      copyDirFiltered(srcRoot, full, destRoot);
    } else if (entry.isFile()) {
      const dest = path.join(destRoot, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(full, dest);
    }
  }
}

async function fetchRecentGithubCommits(): Promise<{ latestFull: string; commits: UpdateCommit[] }> {
  const resp = await fetch(
    `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/commits?sha=${BRANCH}&per_page=8`,
    {
      headers: {
        'User-Agent': 'ritual-remembrance/1.0',
        Accept: 'application/vnd.github+json',
      },
      signal: AbortSignal.timeout(15000),
    }
  );
  if (!resp.ok) throw new Error(`GitHub API HTTP ${resp.status}`);
  const list = (await resp.json()) as any[];
  if (!Array.isArray(list) || list.length === 0) throw new Error('No commits returned from GitHub');

  const latestFull = String(list[0].sha || '');
  const commits: UpdateCommit[] = list.map((item) => ({
    sha: String(item.sha || '').slice(0, 7),
    message: String(item.commit?.message || '').split('\n')[0],
    date: String(item.commit?.committer?.date || '').slice(0, 10),
  }));
  return { latestFull, commits };
}

async function runNpmAsync(repoRoot: string, args: string[]): Promise<void> {
  const cleanEnv: NodeJS.ProcessEnv = { ...process.env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;

  const opts = {
    cwd: repoRoot,
    timeout: 180000,
    maxBuffer: 20 * 1024 * 1024,
    windowsHide: true,
    shell: false,
    env: cleanEnv,
  };

  if (process.platform === 'win32') {
    const npmCli = path.join(
      path.dirname(process.execPath),
      'node_modules',
      'npm',
      'bin',
      'npm-cli.js'
    );
    if (fs.existsSync(npmCli)) {
      await execFileAsync(process.execPath, [npmCli, ...args], {
        ...opts,
        env: { ...cleanEnv, ELECTRON_RUN_AS_NODE: '1' },
      });
      return;
    }
    await execFileAsync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `npm ${args.join(' ')}`], opts);
    return;
  }

  await execFileAsync('npm', args, opts);
}

export async function checkForUpdates(repoRoot: string, isPackaged = false): Promise<UpdateStatus> {
  const checkedAt = new Date().toISOString();

  if (isPackaged) {
    const currentSha = readPkgVersion(repoRoot);
    let latestSha = currentSha;
    let commits: UpdateCommit[] = [];
    try {
      const remote = await fetchRecentGithubCommits();
      latestSha = remote.latestFull.slice(0, 7) || currentSha;
      commits = remote.commits;
    } catch {
      // Read-only lookup failure is non-fatal for packaged builds
    }
    return {
      installMode: 'packaged',
      branch: BRANCH,
      currentSha,
      latestSha,
      behindCount: 0,
      updateAvailable: false,
      canSyncLatest: false,
      dirty: false,
      commits,
      repoUrl: REPO_URL,
      checkedAt,
      error:
        'Running from a packaged executable. Download a newer release or rebuild from the GitHub repository to update.',
    };
  }

  const gitMode = hasGit(repoRoot);

  if (gitMode) {
    let currentSha = 'unknown';
    let branch = BRANCH;
    let dirty = false;
    try {
      const shaRes = await execFileAsync('git', ['rev-parse', '--short=7', 'HEAD'], {
        cwd: repoRoot,
        windowsHide: true,
      });
      currentSha = shaRes.stdout.trim() || 'unknown';
      const brRes = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd: repoRoot,
        windowsHide: true,
      });
      branch = brRes.stdout.trim() || BRANCH;
      const stRes = await execFileAsync('git', ['status', '--porcelain', '--untracked-files=no'], {
        cwd: repoRoot,
        windowsHide: true,
      });
      dirty = Boolean(stRes.stdout.trim());

      await execFileAsync('git', ['fetch', 'origin', BRANCH, '--quiet'], {
        cwd: repoRoot,
        timeout: 20000,
        windowsHide: true,
      });
      const latestRes = await execFileAsync('git', ['rev-parse', '--short=7', `origin/${BRANCH}`], {
        cwd: repoRoot,
        windowsHide: true,
      });
      const latestSha = latestRes.stdout.trim() || currentSha;
      const behindRes = await execFileAsync('git', ['rev-list', '--count', `HEAD..origin/${BRANCH}`], {
        cwd: repoRoot,
        windowsHide: true,
      });
      const behindCount = parseInt(behindRes.stdout.trim(), 10) || 0;
      const commits: UpdateCommit[] = [];

      if (behindCount > 0) {
        const logRes = await execFileAsync(
          'git',
          ['log', '--format=%h%x1f%s%x1f%cr', '-n', '8', `HEAD..origin/${BRANCH}`],
          { cwd: repoRoot, windowsHide: true }
        );
        for (const line of logRes.stdout.split(/\r?\n/)) {
          const [sha, message, date] = line.split('\x1f');
          if (sha && message) commits.push({ sha, message, date: date || '' });
        }
      }

      return {
        installMode: 'git',
        branch,
        currentSha,
        latestSha,
        behindCount,
        updateAvailable: behindCount > 0,
        canSyncLatest: false,
        dirty,
        commits,
        repoUrl: REPO_URL,
        checkedAt,
        error: null,
      };
    } catch (err: any) {
      return {
        installMode: 'git',
        branch,
        currentSha,
        latestSha: currentSha,
        behindCount: 0,
        updateAvailable: false,
        canSyncLatest: false,
        dirty,
        commits: [],
        repoUrl: REPO_URL,
        checkedAt,
        error: `Could not reach GitHub: ${String(err?.message || err).split('\n')[0]}`,
      };
    }
  }

  // Public repo ZIP install mode
  const meta = readMeta(repoRoot);
  const localFull = meta.sha || '';
  const currentSha = localFull ? localFull.slice(0, 7) : readPkgVersion(repoRoot);
  try {
    const resp = await fetch(
      `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/commits?sha=${BRANCH}&per_page=8`,
      {
        headers: {
          'User-Agent': 'ritual-remembrance/1.0',
          Accept: 'application/vnd.github+json',
        },
        signal: AbortSignal.timeout(15000),
      }
    );
    if (!resp.ok) throw new Error(`GitHub API HTTP ${resp.status}`);
    const list = (await resp.json()) as any[];
    if (!Array.isArray(list) || list.length === 0) throw new Error('No commits returned from GitHub');

    const latestFull = String(list[0].sha || '');
    const latestSha = latestFull.slice(0, 7);
    const commits: UpdateCommit[] = [];

    for (const item of list) {
      const full = String(item.sha || '');
      if (localFull && full === localFull) {
        break;
      }
      commits.push({
        sha: full.slice(0, 7),
        message: String(item.commit?.message || '').split('\n')[0],
        date: String(item.commit?.committer?.date || '').slice(0, 10),
      });
    }

    if (!localFull) {
      return {
        installMode: 'zip',
        branch: BRANCH,
        currentSha,
        latestSha,
        behindCount: 0,
        updateAvailable: false,
        canSyncLatest: true,
        dirty: false,
        commits: commits.slice(0, 8),
        repoUrl: REPO_URL,
        checkedAt,
        error:
          'Installed from ZIP without a baseline commit SHA. Click "Sync Latest & Relaunch" to sync with GitHub main and enable automatic update detection.',
      };
    }

    const updateAvailable = latestFull !== localFull;
    return {
      installMode: 'zip',
      branch: BRANCH,
      currentSha,
      latestSha,
      behindCount: updateAvailable ? Math.max(1, commits.length) : 0,
      updateAvailable,
      canSyncLatest: false,
      dirty: false,
      commits: updateAvailable ? commits.slice(0, 8) : [],
      repoUrl: REPO_URL,
      checkedAt,
      error: null,
    };
  } catch (err: any) {
    return {
      installMode: 'zip',
      branch: BRANCH,
      currentSha,
      latestSha: currentSha,
      behindCount: 0,
      updateAvailable: false,
      canSyncLatest: false,
      dirty: false,
      commits: [],
      repoUrl: REPO_URL,
      checkedAt,
      error: `Could not check GitHub: ${String(err?.message || err)}`,
    };
  }
}

export async function applyUpdate(
  repoRoot: string,
  onProgress?: (msg: string) => void,
  isPackaged = false
): Promise<UpdateApplyResult> {
  if (isPackaged) {
    return {
      ok: false,
      updatedToSha: '',
      message:
        'In-app self-update is only available for source/git installs, not packaged .exe builds. Download or rebuild from GitHub.',
      needsRestart: false,
    };
  }

  const prevLock = fs.existsSync(path.join(repoRoot, 'package-lock.json'))
    ? fs.readFileSync(path.join(repoRoot, 'package-lock.json'), 'utf8')
    : '';
  let updatedToSha = 'latest';
  let stage = 'update';

  try {
    if (hasGit(repoRoot)) {
      stage = 'git status';
      const stRes = await execFileAsync('git', ['status', '--porcelain', '--untracked-files=no'], {
        cwd: repoRoot,
        windowsHide: true,
      });
      if (stRes.stdout.trim()) {
        return {
          ok: false,
          updatedToSha: '',
          message: 'Tracked local files have uncommitted changes. Commit or stash them before updating.',
          needsRestart: false,
        };
      }
      stage = 'git pull';
      onProgress?.('Pulling latest commits from GitHub...');
      await execFileAsync('git', ['pull', '--ff-only', 'origin', BRANCH], {
        cwd: repoRoot,
        timeout: 60000,
        windowsHide: true,
      });
      const shaRes = await execFileAsync('git', ['rev-parse', '--short=7', 'HEAD'], {
        cwd: repoRoot,
        windowsHide: true,
      });
      updatedToSha = shaRes.stdout.trim() || 'latest';
    } else {
      stage = 'archive download';
      onProgress?.('Downloading latest GitHub archive...');
      const metaResp = await fetch(
        `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/commits/${BRANCH}`,
        { headers: { 'User-Agent': 'ritual-remembrance/1.0' }, signal: AbortSignal.timeout(15000) }
      );
      let fullSha = '';
      let latestMsg = '';
      if (metaResp.ok) {
        const md = (await metaResp.json()) as any;
        fullSha = String(md.sha || '');
        latestMsg = String(md.commit?.message || '').split('\n')[0];
      }

      const zipResp = await fetch(
        `https://github.com/${REPO_OWNER}/${REPO_NAME}/archive/refs/heads/${BRANCH}.zip`,
        { headers: { 'User-Agent': 'ritual-remembrance/1.0' }, signal: AbortSignal.timeout(60000) }
      );
      if (!zipResp.ok) throw new Error(`Download failed with HTTP ${zipResp.status}`);
      const zipBuf = Buffer.from(await zipResp.arrayBuffer());
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-upd-'));
      try {
        const zipPath = path.join(tmpDir, 'update.zip');
        fs.writeFileSync(zipPath, zipBuf);

        stage = 'archive extraction';
        onProgress?.('Extracting update...');
        const extractDir = path.join(tmpDir, 'extracted');
        fs.mkdirSync(extractDir, { recursive: true });
        if (process.platform === 'win32') {
          const ps = `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`;
          await execFileAsync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], {
            windowsHide: true,
          });
        } else {
          await execFileAsync('python3', ['-m', 'zipfile', '-e', zipPath, extractDir]);
        }
        const topDirs = fs
          .readdirSync(extractDir)
          .map((n) => path.join(extractDir, n))
          .filter((p) => fs.statSync(p).isDirectory());
        if (topDirs.length === 0) throw new Error('Extracted archive was empty');
        copyDirFiltered(topDirs[0], topDirs[0], repoRoot);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }

      writeMeta(repoRoot, { sha: fullSha, message: latestMsg, updatedAt: new Date().toISOString() });
      updatedToSha = fullSha ? fullSha.slice(0, 7) : 'latest';
    }

    const nextLock = fs.existsSync(path.join(repoRoot, 'package-lock.json'))
      ? fs.readFileSync(path.join(repoRoot, 'package-lock.json'), 'utf8')
      : '';
    if (!fs.existsSync(path.join(repoRoot, 'node_modules')) || prevLock !== nextLock) {
      stage = 'npm install';
      onProgress?.('Updating dependencies (npm install)...');
      await runNpmAsync(repoRoot, ['install']);
    }

    stage = 'npm run build';
    onProgress?.('Rebuilding app bundle...');
    await runNpmAsync(repoRoot, ['run', 'build']);
    syncBuildStampLock(repoRoot);

    onProgress?.(`Updated to ${updatedToSha}. Relaunching...`);
    return {
      ok: true,
      updatedToSha,
      message: `Updated to ${updatedToSha}. Relaunching...`,
      needsRestart: true,
    };
  } catch (err: any) {
    const raw = String(err?.stderr || err?.message || err).trim();
    const firstLine = raw.split(/\r?\n/).filter(Boolean).pop() || `Failed during ${stage}`;
    if (stage === 'npm install' && process.platform === 'win32' && /EPERM|EBUSY/i.test(raw)) {
      return {
        ok: false,
        updatedToSha: '',
        message:
          'Windows locked a file while running npm install. Close Ritual Remembrance and run "Launch Ritual Remembrance.bat" once to finish updating.',
        needsRestart: false,
      };
    }
    return {
      ok: false,
      updatedToSha: '',
      message: `Update failed during ${stage}: ${firstLine}`,
      needsRestart: false,
    };
  }
}
