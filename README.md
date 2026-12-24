# Ritual Remembrance

**Ritual Remembrance** is a 3D Architectural & Cosmic Photo & Video Sanctuary desktop application built with Electron, Three.js (WebGL2), React, and TypeScript.

---

## Quick Start (Windows — Desktop Icon + 1-Click Updates)

### Option A — Desktop Icon + In-App GitHub Updates (Recommended)
1. Clone this repository (`git clone https://github.com/Consumer5000/ritual-remembrance.git`) — requires [Node.js LTS](https://nodejs.org/).
2. Double-click **`Install Desktop Icon.bat`** once to pin the custom **Ritual Remembrance** sanctuary icon to your Desktop.
   - Launches silently with no lingering console window, single-instance focus, and **smart launch** (skips redundant `npm install` / `npm run build` when nothing changed).
3. Inside the app, click the **SHA / `Update (N)`** button in the top-right bar to check GitHub `main`, see new commits, and **Update & Relaunch** in one click.

*(You can also double-click `Launch Ritual Remembrance.bat` directly, or `Build Windows EXE.bat` to generate a standalone portable `.exe`.)*

### Option B — From Terminal
```bash
git clone https://github.com/Consumer5000/ritual-remembrance.git
cd ritual-remembrance
npm install
npm start
```

### Other Scripts
- `npm run dev` — Start the Vite web preview server on `http://localhost:5173`
- `npm run build` — Build both the Vite frontend (`dist/`) and Electron backend (`dist-electron/`)
- `npm run pack:win` — Package the portable Windows x64 `.exe` and `.zip` into `release/`
- `npm run test:metadata` — Run the lossless XMP/EXIF + MP4/MOV `moov` parser verification test

---

## Clean Folder-First Launch (Zero Fake Demo Pictures)
On first launch, **Ritual Remembrance** opens directly to the **Sanctuary Drop Stage**:
- **Drag and drop any folder** of photos, GIFs, or videos from Windows Explorer directly onto the window.
- Click **Select Photo / Video Folder...** (or paste a folder path directly).
- On subsequent launches, your previously indexed folders automatically reload.

---

## The Seven 3D Worlds + 2D Contact Sheet (`I`)
1. **Enfilade Rooms (`1`)**: Enclosed museum rooms with ceilings, cut-out door lintels looking through into the next gallery, a warm center runner path, and floating `Fraunces` serif headers. Group rooms by **Date Range** or **Folder**.
2. **Doorway Halls (`2`)**: Every folder and subfolder becomes a physical arched doorway portal with a shimmering threshold and live cover preview. Walk straight through (or click) any doorway arch to step inside that subfolder, or walk through the return arch behind you to step back up. Giant flat folders (`60+` items) optionally auto-split into Year and Month doorways.
3. **Infinite Vortex Tunnel (`3`)**: A 360° spiraling cylinder of photos and videos with glowing torus guide rings, seamless infinite Z-looping, and one-click **Auto-Glide** cruise mode.
4. **Aether Expanse (`4`)**: 6-DOF space flight with starfields and volumetric nebulae across four formations: **Floating Drift Cloud**, **Helix Ribbon Spiral** (with pulsing central spine), **3D Color / Vibe Spectrum** (Hue × Saturation × Luminance), and **Folder Galaxies**.
5. **Timeline Town (`5`)**: An outdoor lantern-lit promenade with **Houses by Year** (plus an **Undated Studio Shed**), floating outdoor garden billboards, and **12 Month Rooms (`Jan`–`Dec`)** inside each house.
6. **Carved Labyrinth & Hallway (`6`)**: Switch between a true **Recursive-Backtracker DFS Carved Maze** equipped with a **camera-mounted Flashlight (`SpotLight` + beam cone)** and glowing floor breadcrumbs, or an **Endless Chronological Hallway**.
7. **Chronological Date Grid (`7`)**: An open runway grouped by Month & Year with floating `Fraunces` serif headers receding into the horizon and a live **Columns (`2`–`10`)** slider.
- **2D Contact Sheet Index (`I`)**: Instant full-library visual grid; click any item to fly directly to it in 3D or double-click to inspect.

---

## Look Engine, Media & Non-Destructive XMP
- **Dual Look Engine**: Switch between **Gallery Natural** (warm charcoal & brass museum lighting, soft `PCFSoftShadowMap` shadows, `ACESFilmicToneMapping`) and **Dreamy Stylized** (twilight palette, film grain & chromatic vignette `ShaderPass`, floating dust motes, and orbiting rings), plus adjustable **Atmospheric Fog** and **Picture Frame Scale**.
- **Supported Media**: `JPG`, `PNG`, `WebP` (static & animated), `GIF` (animated via WebCodecs `ImageDecoder`), `MP4`, `M4V`, `MOV`, `WebM`, `MKV`, `OGV` with **3D Positional Audio (`M`)**.
- **Organization & XMP**: Lossless embedded XMP writes for images (`_original` backups + 50-step Undo + Read-Only Safety Lock), non-destructive `<video>.xmp` sidecars for videos, file rename on disk, **Custom Albums**, **Hide / Show Hidden**, **Date Range (`From`/`To`)**, and **Sort (`Oldest` / `Newest` / `Name` / `Folder`)**.

## Controls & Hotkeys
| Input | Action |
|---|---|
| `W A S D` / Arrow Keys | Walk (or fly in Tunnel / Space / Date Grid) |
| Mouse Drag *or* Double-Click | Look around (Double-Click locks pointer for FPS freelook; `Esc` unlocks) |
| `Q` / `R` | Smooth turn left / right |
| `Shift` | Sprint / Boost (with dynamic FOV kick) |
| `Space` / `C` | Ascend / Descend (in flight worlds) |
| `Click` or `E` | Open Full-Res Photo/Video Inspector (or fly to focused item) |
| `[` / `]` | Step backward / forward through library and fly camera to frame |
| `F` (hovering) | Quick Favorite / Star toggle |
| `Shift + 1..5` (hovering) | Quick 1–5 Star Rating |
| `I` | Toggle 2D Contact Sheet Index ("All Media") |
| `H` | Toggle Zen Mode (hide all HUD bars & filmstrip) |
| `T` | Toggle Guided Auto-Tour (Screensaver Mode) |
| `B` | Cycle Billboard Mode (Recommended / Always / Flat) |
| `M` | Toggle 3D Positional Audio from Video Frames |
| `1` – `7` | Switch 3D Worlds |
