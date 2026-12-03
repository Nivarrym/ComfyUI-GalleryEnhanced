# GalleryEnhanced

> Fork of [PanicTitan/ComfyUI-Gallery](https://github.com/PanicTitan/ComfyUI-Gallery).
> Original project by PanicTitan; this fork is maintained by Nivarrym.

![ComfyUI Gallery Fork](screenshot.png)

A fast, native gallery for ComfyUI `output`: images, video, audio, 3D,
metadata, graph loaders and batch management.

## Fork highlights

- **Selection & batch actions** — Ctrl/Cmd+click, Shift+range, box selection,
  select all and batch delete.
- **Trash & favorites** — Backspace marks trash, F marks favorite, Space
  opens/closes the preview; **Shift+Backspace / Shift+F** (rebindable in
  Settings) or the selection-toolbar buttons apply marks to the whole selection;
  muted cards, card icons, preview auto-advance and **No filter / Favorites /
  Trash** filter.
- **Quick trash cleanup** — top-bar trash button deletes marked assets with an
  optional From/To date-time range.
- **Folder editing** — create, rename and delete empty folders from the sidebar
  and its right-click menu.
- **Rename** — double-click a card title or the preview filename (or press F2) to
  rename an asset; Shift+F2 and the selection toolbar offer batch rename with
  prefix/suffix, find/replace and a zero-padded `#` counter.
- **Configurable shortcuts** — every gallery action (preview, rename, marks,
  select all, delete, clear, Quick edit save) is rebindable in Gallery Settings →
  Shortcuts and in ComfyUI Settings → GalleryEnhanced → Shortcuts.
- **Settings mirror** — paths (viewer/editor), system-default switches and
  shortcuts can be edited from either the pack dialog or ComfyUI's own Settings;
  the two stay in sync through `user_settings.json`.
- **Quick edit** — opt-in Crop and Resize tools with aspect/resolution presets,
  editable W/H, swap, Lanczos/Bicubic/etc resampling, rotate ±90°, flip, Apply,
  then Save or Save as; PNG workflow metadata is preserved. **Send to editor** and
  **Open in default viewer** are configured separately under Settings → Paths and
  available on cards and the selection toolbar.
- **Multi-folder view & moving** — Ctrl/Cmd+click folders to browse them
  together, extend the view with **Show files in sibling folders too** and/or
  **Show files in subfolders too** (recursive), and drag cards onto a folder in
  the tree to move the file or the whole selection.
- **Comparison mode** — two images/videos of the same type with wipe divider,
  horizontal/vertical direction, Overlay/Fade modes, instant A/B switch, fit
  modes, 3×3 anchor and Swap A/B.
- **Mask editor** — open ComfyUI's built-in mask editor directly from a card,
  the selection toolbar, or the `Load Image From Gallery` node.
- **Graph integration** — Add to Graph, Replace across any selected node that
  loads the matching asset type, in-node image preview, an **Open gallery**
  button on the loader, and `Load Image / Video / Audio From Gallery` nodes.
- **Source workflow** — a card action opens the workflow embedded in the
  asset's metadata in a new workflow tab inside the current ComfyUI session.
- **Info preview** — clicking outside the metadata view or around the image
  closes it.
- **Faster browsing** — lazy scans, cached WebP thumbnails, on-demand metadata,
  endless scroll, pagination, resizable sidebar, card-size slider and dark theme.

## Install

1. Copy `ComfyUI-Gallery-Fork` into `ComfyUI/custom_nodes/`.
2. Restart ComfyUI.
3. Open the gallery from the toolbar button or press **Ctrl+G**.

## Requirements

- ComfyUI with Python 3.10+
- `aiohttp`, `Pillow`, `watchdog`
- `ffmpeg` is recommended for video/audio metadata and previews

## Documentation

- [CHANGELOG.md](CHANGELOG.md) — complete fork history
- [FORK_CHANGES.md](FORK_CHANGES.md) — technical implementation notes
- [AUTHORS.md](AUTHORS.md) — attribution

---

Based on [ComfyUI-Gallery](https://github.com/PanicTitan/ComfyUI-Gallery) by
PanicTitan. Fork maintained by Nivarrym.
