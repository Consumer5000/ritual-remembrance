# Ritual Remembrance

**Ritual Remembrance** is a 3D Architectural & Cosmic Photo Sanctuary desktop application built with Electron, Three.js (WebGL2), React, and TypeScript.

## Four 3D Worlds
1. **Sanctuary Gallery (`1`)**: Interconnected minimalist museum wings organized by folder, featuring customizable frames & matting and dynamic room accent lighting tinted by the dominant colors of the photos inside each wing.
2. **Aether Expanse (`2`)**: 6-DOF space flight where photographs float as camera-facing 3D billboards. Supports **3D Color / Vibe Spectrum** (Hue × Saturation × Luminance clustering), **Folder Galaxies**, **Chronological Spiral**, and **Deep Starfield Scatter**.
3. **Timeline Town (`3`)**: An outdoor promenade with **Houses by Year** (plus an **Undated Studio Shed**), floating outdoor preview billboards, and **12 Month Rooms (`Jan`–`Dec`)** inside each house with photos hung on walls in chronological date order.
4. **Labyrinth & Endless Hallway (`4`)**: Switch between a seeded **Memory Labyrinth** with glowing floor breadcrumbs and an **Endless Chronological Hallway** with a rapid time-scrubber bar.

## Signature Capabilities
- **Guided Auto-Tour ("Screensaver Mode")**: Press `T` or click **Guided Tour** to smoothly glide the camera from photo to photo across any world.
- **"On This Day" Spawn Portal**: Illuminated portal at the entrance of every world surfacing memories captured on today's date across previous years.
- **Full-Resolution Inspector & Lossless XMP Writer**: Click any photograph to inspect at up to 500% zoom, play animated GIFs, view EXIF & chromatic telemetry, rename the file on disk, and losslessly write XMP ratings, favorites, color labels, titles, descriptions, tags, and dates directly into `JPG`, `PNG`, `WebP`, and `GIF` files with `_original` backup protection and 50-step Undo.

## Development & Packaging

```bash
# Install dependencies
npm install

# Start live development server
npm run dev

# Run lossless XMP/EXIF verification test suite
npm run test:metadata

# Build web & Electron TypeScript bundles
npm run build

# Package Windows x64 portable .exe and .zip
npm run pack:win
```
