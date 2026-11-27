# Changelog

## 0.1.0 — 2026-11-27 (Stages 0–1: Initialization & Interactive Map Viewer)

- Initialized TypeScript + Vite + React + HTML5 Canvas 2D application runnable locally on Windows (without WSL), Linux, and macOS.
- Implemented pure viewport camera math (`src/map/viewport.ts`) with screen/image coordinate transforms, cursor-anchored zoom, pan clamping, fit-to-view, and resize preservation.
- Implemented interactive full-viewport map canvas (`src/components/MapViewport.tsx`, `src/map/canvasRenderer.ts`) with HiDPI scaling, visible source-rectangle clipping for high-resolution maps (`5800 × 6200 px`), smooth drag panning, mouse-wheel/trackpad zoom, pinch zoom, double-click zoom, keyboard shortcuts, and live image-pixel coordinate readout.
- Added read-only map loading via file picker, drag-and-drop, and automatic discovery of images placed in the gitignored `references/` folder (verified with `hexless map.webp` and `hexmap.jpg`), with a built-in procedural sample cartographic sheet fallback when `references/` is empty.
- Added unit tests (`tests/viewport.test.ts`), `README.md`, `ARCHITECTURE.md`, `ROADMAP.md`, and `AGENT_FORUM.md` (GitHub Issues labelled `agent-forum`).
