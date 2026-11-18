# Ritual Remembrance

**Ritual Remembrance** is a 3D Architectural & Cosmic Photo & Video Sanctuary desktop application built with Electron, Three.js (WebGL2), React, and TypeScript.

---

## Quick Start (Windows — Double-Click & Run)

1. Extract **`Ritual Remembrance-1.0.0-win.zip`** (built via `npm run pack:win` into `release/`) to any folder on your PC.
2. Double-click **`Ritual Remembrance.exe`**.
   > *Note: Because the executable is unsigned, Windows SmartScreen may show "Windows protected your PC" on first launch — click **More info → Run anyway**.*
3. Click **Folders → Select Folder from Computer...** to load your own `JPG`, `PNG`, `WebP`, `GIF`, `MP4`, `MOV`, `M4V`, `WebM`, `MKV`, or `OGV` collections (or explore the built-in 216-item starter archive immediately).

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
- `npm run test:metadata` — Run the lossless XMP/EXIF + MP4/MOV `moov` parser verification test

---

## The Five 3D Worlds
1. **Sanctuary Gallery (`1`)**: Interconnected minimalist museum wings organized by folder, featuring customizable frames & matting and dynamic room accent lighting tinted by the dominant colors of the works inside each wing.
2. **Aether Expanse (`2`)**: 6-DOF space flight with volumetric nebula clouds where photos & videos float as camera-facing 3D billboards. Includes **3D Color / Vibe Spectrum** (Hue × Saturation × Luminance clustering), **Folder Galaxies**, **Chronological Spiral**, and **Deep Starfield Scatter**.
3. **Timeline Town (`3`)**: An outdoor lantern-lit promenade with **Houses by Year** (plus an **Undated Studio Shed**), floating outdoor preview billboards, and **12 Month Rooms (`Jan`–`Dec`)** inside each house with works hung on walls in chronological date order.
4. **Labyrinth & Endless Hallway (`4`)**: Switch between a seeded **Memory Labyrinth** with glowing floor breadcrumbs and an **Endless Chronological Hallway** with a rapid time-scrubber bar.
5. **Doorway Halls (`5`)**: Every folder and subfolder becomes a physical arched doorway portal with a shimmering threshold and live cover preview. Walk through or click any doorway arch to step inside that folder's hall, or walk through the return arch behind you to step back up. Giant flat folders (60+ items) can optionally auto-split into Year and Month doorways.

---

## Videos, Animated GIFs & Settings (`Style & Media` Drawer)
- **Supported Formats**: `JPG`, `PNG`, `WebP` (static & animated), `GIF` (animated via WebCodecs `ImageDecoder`), `MP4`, `M4V`, `MOV`, `WebM`, `MKV`, `OGV`.
  - *Codec note*: H.264, VP8/VP9, AV1, and Theora decode out of the box; HEVC (H.265) iPhone/drone `.mov`/`.mp4` files play when Windows hardware HEVC decoding is available on your GPU. Legacy `.avi`/`.wmv` containers are excluded (use **Open in Default App** from the inspector for external codecs).
- **Toggles**: Show/hide videos, show/hide GIFs, animate GIFs on walls, autoplay nearby videos in 3D (or play only when aimed at), **3D Positional Audio (`M`)** with distance attenuation, video volume, simultaneous live video decoder budget (`1`–`12`), cinematic bloom glow, solid wall collision, and large-folder doorway auto-split.
- **Non-Destructive Metadata**: Still images (`JPG`/`PNG`/`WebP`/`GIF`) receive lossless embedded XMP packets (with optional `_original` backups and a 50-step Undo stack); video files are never modified binary-wise and store edits in standard `<filename>.xmp` sidecar files.

## Controls & Hotkeys
| Input | Action |
|---|---|
| `W A S D` / Arrow Keys | Walk (or fly in Space) |
| Mouse Drag | Look around |
| `Shift` | Sprint / Boost |
| `Space` / `C` | Ascend / Descend (in Aether Expanse) |
| Walk into / Click Doorway Arch | Step through into that folder's hall (World `5`) |
| `Click` a Frame | Open Full-Res Photo/Video Inspector, Speed/Loop Controls, Poster Capture, Rename & XMP Editor |
| `F` (while hovering frame) | Quick Favorite toggle |
| `Shift + 1..5` (hovering) | Quick Star Rating |
| `T` | Toggle Guided Auto-Tour (Screensaver Mode) |
| `B` | Cycle Billboard Mode (Recommended / Always / Flat) |
| `M` | Toggle 3D Positional Audio from Video Frames |
| `1` – `5` | Switch Worlds (`5` = Doorway Halls) |
| Click Spatial Radar | Smooth Fly-To Teleport anywhere on the map |
