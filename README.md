# Ritual Remembrance

**Ritual Remembrance** is a 3D Architectural & Cosmic Photo Sanctuary desktop application built with Electron, Three.js (WebGL2), React, and TypeScript.

---

## Quick Start (Windows — Double-Click & Run)

1. Download **`Ritual Remembrance-1.0.0-win.zip`** from the [Releases](https://github.com/Consumer5000/ritual-remembrance/releases) page.
2. Extract the zip to any folder on your PC.
3. Double-click **`Ritual Remembrance.exe`**.
   > *Note: Because the executable is unsigned, Windows SmartScreen may show "Windows protected your PC" on first launch — click **More info → Run anyway**.*
4. Click **Folders → Select Photo Folder from Computer...** to load your own `JPG`, `PNG`, `WebP`, or `GIF` collections (or explore the built-in 216-photo starter archive immediately).

---

## Run from Source

```bash
git clone https://github.com/Consumer5000/ritual-remembrance.git
cd ritual-remembrance
npm install
npm start
```

### Other Useful Scripts
- `npm run dev` — Start the Vite web preview server on `http://localhost:5173`
- `npm run build` — Build both the Vite frontend (`dist/`) and Electron backend (`dist-electron/`)
- `npm run pack:win` — Package the portable Windows x64 `.exe` and `.zip` into `release/`
- `npm run test:metadata` — Run the lossless XMP/EXIF round-trip verification test

---

## The Four 3D Worlds
1. **Sanctuary Gallery (`1`)**: Interconnected minimalist museum wings organized by folder, featuring customizable frames & matting and dynamic room accent lighting tinted by the dominant colors of the photos inside each wing.
2. **Aether Expanse (`2`)**: 6-DOF space flight where photographs float as camera-facing 3D billboards. Includes **3D Color / Vibe Spectrum** (Hue × Saturation × Luminance clustering), **Folder Galaxies**, **Chronological Spiral**, and **Deep Starfield Scatter**.
3. **Timeline Town (`3`)**: An outdoor promenade with **Houses by Year** (plus an **Undated Studio Shed**), floating outdoor preview billboards, and **12 Month Rooms (`Jan`–`Dec`)** inside each house with photos hung on walls in chronological date order.
4. **Labyrinth & Endless Hallway (`4`)**: Switch between a seeded **Memory Labyrinth** with glowing floor breadcrumbs and an **Endless Chronological Hallway** with a rapid time-scrubber bar.

## Controls & Hotkeys
| Input | Action |
|---|---|
| `W A S D` / Arrow Keys | Walk (or fly in Space) |
| Mouse Drag | Look around |
| `Shift` | Sprint / Boost |
| `Space` / `C` | Ascend / Descend (in Aether Expanse) |
| `Click` a Photo | Open Full-Res Inspector, Zoom/Pan, Disk Rename & XMP Editor |
| `F` (while hovering photo) | Quick Favorite toggle |
| `Shift + 1..5` (hovering) | Quick Star Rating |
| `T` | Toggle Guided Auto-Tour (Screensaver Mode) |
| `B` | Cycle Billboard Mode (Recommended / Always / Flat) |
| `1` – `4` | Switch Worlds |
| Click Spatial Radar | Teleport anywhere on the map |
