import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '..');
export const ASSETS_DIR = path.join(REPO_ROOT, 'assets');
export const ICON_PATH = path.join(ASSETS_DIR, 'ritual-remembrance.ico');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(tag, data) {
  const tagBuf = Buffer.from(tag, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([tagBuf, data])), 0);
  return Buffer.concat([len, tagBuf, data, crcBuf]);
}

function renderSanctuaryPng(size) {
  const stride = 1 + size * 4;
  const raw = Buffer.alloc(stride * size);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const outer = size * 0.45;
  const border = Math.max(1.5, size * 0.055);

  for (let y = 0; y < size; y++) {
    const rowOff = y * stride;
    raw[rowOff] = 0;
    for (let x = 0; x < size; x++) {
      const px = rowOff + 1 + x * 4;
      const rad = size * 0.16;
      const dx = Math.abs(x - cx) - (outer - rad);
      const dy = Math.abs(y - cy) - (outer - rad);
      const sdf = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - rad;
      if (sdf > 0.7) continue;

      const alpha = sdf > -0.6 ? Math.round(Math.max(0, Math.min(1, (0.7 - sdf) / 1.3)) * 255) : 255;
      let r = 9;
      let g = 11;
      let b = 17;

      if (sdf > -border) {
        // Warm museum brass bevel frame (#d7b56d)
        const light = 0.65 + 0.35 * (1 - (x + y) / (2 * size));
        r = Math.min(255, Math.round(215 * light));
        g = Math.min(255, Math.round(181 * light));
        b = Math.min(255, Math.round(109 * light));
      } else {
        // Deep cosmic obsidian interior with arched doorway portal glow
        const nx = (x - cx) / (size * 0.24);
        const ny = (y - (cy + size * 0.06)) / (size * 0.28);
        const dist = Math.hypot(x - cx, y - cy) / (size * 0.48);
        const glow = Math.max(0, 1 - dist) ** 2;
        r = Math.round(10 + 48 * glow);
        g = Math.round(12 + 38 * glow);
        b = Math.round(20 + 28 * glow);

        const inArchRect = Math.abs(nx) <= 0.78 && ny >= 0 && ny <= 0.85;
        const inArchTop = Math.hypot(nx, ny * 0.92) <= 0.78 && ny < 0;
        const inDoor = inArchRect || inArchTop;
        const archEdgeRect = Math.abs(Math.abs(nx) - 0.78) < 0.14 && ny >= 0 && ny <= 0.88;
        const archEdgeTop = Math.abs(Math.hypot(nx, ny * 0.92) - 0.78) < 0.14 && ny < 0;

        if (archEdgeRect || archEdgeTop) {
          r = 232;
          g = 201;
          b = 130;
        } else if (inDoor) {
          const innerGlow = Math.max(0, 1 - Math.hypot(nx * 0.9, (ny - 0.1) * 0.9));
          r = Math.min(255, Math.round(32 + 195 * innerGlow * innerGlow));
          g = Math.min(255, Math.round(28 + 158 * innerGlow * innerGlow));
          b = Math.min(255, Math.round(42 + 88 * innerGlow * innerGlow));
        }
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = alpha;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export function ensureIconFile(dest = ICON_PATH) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const sizes = [32, 64, 256];
  const pngs = sizes.map(renderSanctuaryPng);
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);

  let offset = 6 + 16 * sizes.length;
  const entries = sizes.map((s, idx) => {
    const e = Buffer.alloc(16);
    e[0] = s >= 256 ? 0 : s;
    e[1] = s >= 256 ? 0 : s;
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(pngs[idx].length, 8);
    e.writeUInt32LE(offset, 12);
    offset += pngs[idx].length;
    return e;
  });

  fs.writeFileSync(dest, Buffer.concat([header, ...entries, ...pngs]));
  return dest;
}

export function installDesktopShortcut() {
  const icon = ensureIconFile();
  if (process.platform === 'win32') {
    const vbsPath = path.join(REPO_ROOT, 'Launch-Desktop.vbs');
    const esc = (s) => String(s).replace(/'/g, "''");
    const ps =
      "$ws = New-Object -ComObject WScript.Shell; " +
      "$desktop = $ws.SpecialFolders.Item('Desktop'); " +
      "if (-not $desktop) { $desktop = [Environment]::GetFolderPath('Desktop') }; " +
      "$lnkPath = Join-Path $desktop 'Ritual Remembrance.lnk'; " +
      "$s = $ws.CreateShortcut($lnkPath); " +
      "$s.TargetPath = Join-Path $env:SystemRoot 'System32\\wscript.exe'; " +
      `$s.Arguments = '"${esc(vbsPath)}"'; ` +
      `$s.WorkingDirectory = '${esc(REPO_ROOT)}'; ` +
      `$s.IconLocation = '${esc(icon)},0'; ` +
      "$s.Description = 'Ritual Remembrance - 3D Photo & Video Sanctuary'; " +
      '$s.Save(); ' +
      'Write-Output $lnkPath';
    const stdout = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], {
      windowsHide: true,
      encoding: 'utf8',
    });
    const fallbackPath = path.join(process.env.USERPROFILE || os.homedir(), 'Desktop', 'Ritual Remembrance.lnk');
    const actualPath = stdout.trim().split(/\r?\n/).filter(Boolean).pop() || fallbackPath;
    return { ok: true, path: actualPath, iconPath: icon };
  }

  const desktopDir = path.join(os.homedir(), 'Desktop');
  fs.mkdirSync(desktopDir, { recursive: true });
  if (process.platform === 'darwin') {
    const target = path.join(desktopDir, 'Ritual Remembrance.command');
    fs.writeFileSync(target, `#!/bin/bash\ncd '${REPO_ROOT}'\nexec node scripts/smart-launch.mjs\n`);
    fs.chmodSync(target, 0o755);
    return { ok: true, path: target, iconPath: icon };
  }

  const pngPath = path.join(ASSETS_DIR, 'ritual-remembrance.png');
  fs.writeFileSync(pngPath, renderSanctuaryPng(256));
  const target = path.join(desktopDir, 'Ritual Remembrance.desktop');
  fs.writeFileSync(
    target,
    [
      '[Desktop Entry]',
      'Type=Application',
      'Name=Ritual Remembrance',
      'Comment=3D Architectural & Cosmic Photo Sanctuary',
      `Exec=node ${path.join(REPO_ROOT, 'scripts', 'smart-launch.mjs')}`,
      `Path=${REPO_ROOT}`,
      `Icon=${pngPath}`,
      'Terminal=false',
      'Categories=Graphics;Viewer;',
      '',
    ].join('\n'),
  );
  fs.chmodSync(target, 0o755);
  return { ok: true, path: target, iconPath: icon };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.argv.includes('--icon-only')) {
    const p = ensureIconFile();
    console.log(`Generated icon: ${p}`);
  } else {
    const res = installDesktopShortcut();
    console.log(`Desktop shortcut created: ${res.path}`);
  }
}
