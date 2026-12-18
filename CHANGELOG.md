# Changelog

All notable changes in **ComfyUI-Gallery-Fork** relative to the upstream
[PanicTitan/ComfyUI-Gallery](https://github.com/PanicTitan/ComfyUI-Gallery),
starting from upstream **2.7.1**. Maintained by **Nivarrym**.

## 2.24.0

- **Card hover:** hovering no longer adds a dark bottom gradient over the card
  footer in either theme; the top action strip keeps its separating gradient.
- **Light theme cards:** the card background is 10% darker (`#cfd2d6`), the
  footer uses a light-gray gradient lighter than the card (`#e6e9ed` base),
  filenames use black text without the dark shadow, and the metadata button is
  a saturated green (`#2fbf71`, hover `#27a862`).

## 2.23.0

- **Card cursor:** the pointing-hand cursor appears only over the media area
  that opens the preview (inside the actual video frame, not its letterbox
  bars); empty card areas use the normal cursor, the filename keeps the text
  caret, and the grab hand appears only while dragging a card onto a sidebar
  folder.
- **Card click zones:** in the grid only a click on the media itself opens the
  large preview. Empty top/bottom areas select the card; the footer selects the
  card, allows text selection in the filename, renames on double-click and
  keeps the metadata button. Card action buttons keep working as before.
- **Selection toolbar:** the multi-select action bar never wraps onto a second
  row when the folder sidebar opens; it stays on one line and scrolls
  horizontally when the available width is too small.
- **Editors:** Gallery Settings → Paths now has separate video and 3D editor
  settings (`videoEditor`, `model3dEditor`, each with a system-default toggle
  and Browse button); Send to editor picks the editor by asset type.
- **Video metadata:** video and audio metadata is read from the container
  (resolution, duration, codecs, FPS, audio, bitrate and any embedded
  `prompt`/`workflow` tags). The info view now shows the metadata card for
  videos, raw metadata opens for videos, and the card/info workflow buttons
  reconstruct an embedded video workflow in a new ComfyUI workflow tab.
- **Cache controls:** Gallery Settings → Cache has buttons to clear all
  transcoded video previews (MP4 + posters) or all preview caches including
  image thumbnails and browser-held thumbnail objects.

- **Video preview:** browser-incompatible videos (e.g. ProRes MOV) are
  transcoded on demand to cached H.264/AAC MP4 via ffmpeg; video cards use a
  cached JPEG poster and hover playback, and the full preview uses a styled
  gallery player (play/pause, seek, volume, fullscreen) instead of native
  controls. The player starts muted and loops. Native MP4/WebM files bypass the
  transcode endpoint and are played directly.

## 2.22.0

- **Sorting:** Oldest/Newest were replaced by a single **Date** segment that
  toggles direction like **Name**.
- **Transparency pattern:** independent toggles: the header button controls card
  thumbnails, the selection-toolbar button controls the full preview. A
  configurable diagonal, checkerboard or grid pattern is painted behind
  transparent pixels; with the preview pattern off, clicking a transparent
  pixel of the preview closes it like the backdrop. **T** toggles the pattern
  for the active context (preview while open, cards otherwise).
- **Preview zoom:** a separate bottom-left micro-panel in the image preview has
  − / + buttons and one editable combobox that serves as both the current
  percentage and the 25% preset dropdown; wheel and double-click update the same
  value. Ctrl+wheel anchors zoom to the cursor, while Shift+wheel triples the
  continuous wheel step. A center button resets the pan offset without changing
  the zoom level. Wheel zoom is continuous at 10% per usual notch (30% with
  Shift), so trackpad and smooth-wheel input do not feel stepped. A reset button
  returns directly to 100%, and fit-width / fit-height buttons scale the image to
  the corresponding viewport dimension. A default-fit button restores the
  comfortable initial view: large images shrink to the viewport, while small
  images keep their native size (images under 100 px are enlarged to at least
  100 px). The enlarged image can be dragged with the cursor; panning is clamped
  so its edges cannot leave the viewport.
- **Performance:** card thumbnails are now requested only near the viewport
  instead of for every mounted card, per-card button backdrop blur was removed,
  and image panning paints through requestAnimationFrame without re-rendering
  the whole preview on every mouse move. Endless mode now appends 40-card pages
  from a bottom sentinel instead of mounting the whole folder at once.
- **Clipboard:** Ctrl/Cmd+C copies a single selected image to the system
  clipboard as PNG, unless text is selected or an input has focus.
- **Header order:** the filter dropdown now precedes the thumbnail-size slider,
  the quick-delete-trashed button sits left of the search field, the
  sibling/subfolder toggles sit left of Settings, and the performance report and
  theme switch moved to the right of the sort control. Right-side controls use a
  uniform 10px gap (5px between the paired page buttons), and the header has a
  small gap above the card grid.
- **Gallery frame:** a thin, low-contrast border around the gallery dialog keeps
  it separated from ComfyUI in dark theme.
- **Cards:** light-theme cards use a slightly darker surface; hovering adds
  deeper, taller top/bottom shading, action buttons get a near-opaque backdrop
  with a hairline border for contrast, and the Metadata button stays square
  regardless of title length. In dark theme the hovered card uses a soft,
  half-strength light halo with a tighter, vertically even radius, and date
  sections have more vertical breathing room so the halo is not clipped by
  dividers. The light-theme hover shadow gets the same even, tightened shape.

## 2.21.0

- **Settings layout:** the Navigation section became full-width **Shortcuts**,
  Performance moved to the bottom, and the program paths live in a **Paths**
  section. Path fields have native **Browse** buttons with matched control
  heights.
- **Theme toggle:** the light/dark switch is duplicated in the gallery top bar
  for quick access.
- **Configurable hotkeys:** open gallery, preview, rename, batch rename, trash,
  favorite, select all, delete, clear selection and Quick edit save/save-as are
  all rebindable. They are registered in ComfyUI Settings →
  GalleryEnhanced → Shortcuts as well as the pack dialog, with two-way sync.
- **ComfyUI settings mirror:** paths, use-system-default switches and shortcuts
  can be edited from ComfyUI's own Settings dialog; changes patch
  `user_settings.json` and update the live gallery.
- **Quick edit:** the card action (and the selection toolbar for one image) opens
  a crop/rotate/flip/resize editor. Crop and Resize are opt-in, mutually
  exclusive tools sharing editable W/H fields and a swap button. Crop has aspect
  presets; Resize has resolution presets (including 3840×2160, 2160×1440,
  1920×1080, 1280×720), resampling modes (Lanczos, Bicubic, Bilinear, Hamming,
  Box, Nearest), interactive corner/edge handles and Apply resize. Operations are
  baked in order and replayed server-side by `/Gallery/image-edit`, which
  preserves PNG workflow/prompt metadata. Save (Ctrl+S) overwrites, Save as
  (Ctrl+Shift+S) writes a new file.
- **External programs:** the Settings → Paths section configures a viewer and an
  editor executable independently, each with a "use system default" switch.
  Open in default viewer and Send to editor use their own settings.
- **Preview header:** image previews show resolution, file size and creation date
  in a separate block to the right of the filename.
- **Selection toolbar:** Favorite and Trash are icon-only and placed first, the
  Delete action is icon-only, and the toolbar fits into one row at normal window
  widths. The clear-selection close button is pinned to the right edge.
- **Rename hotkeys:** F2 renames the previewed/hovered/single selected asset and
  Shift+F2 opens batch rename.
- **Rename:** double-click the card title or the preview filename to rename an
  asset in place (extension preserved). Batch rename in the selection toolbar
  supports prefix/suffix, literal find/replace and an increasing `#` counter
  (zero-padded per `#` run, configurable start). The new `/Gallery/rename`
  endpoint validates names, refuses collisions and invalidates caches.
- **Card clicks:** the empty part of the hover action strip is now click-through,
  so clicking near the card actions still selects the card; only the action
  buttons themselves capture the click.
- **Sidebar:** the New folder action is now an icon-only button with a tooltip,
  so it no longer overflows narrow sidebars.
- **Drag & drop move:** drag a card onto a folder in the sidebar tree to move
  the file there. Dragging a card that is part of a multi-selection moves every
  selected asset; name collisions are refused, and local tags are re-keyed to the
  new URLs.
- **Multi-folder view:** Ctrl/Cmd+click folders in the sidebar to show their
  files together in the grid. The header toggles **Show files in sibling folders
  too** and **Show files in subfolders too** extend that selection with the
  current folder's siblings and/or all of its descendants recursively.
- **Preview after delete:** deleting the previewed asset while the preview is
  open moves to the next available asset and makes it the active selection, so
  the selection toolbar keeps working.
- **Selection marks:** the selection toolbar now has Favorite and Trash toggles
  that apply the mark to every selected asset. Configurable shortcuts (default
  **Shift+F** / **Shift+Backspace**, rebindable in Settings under Navigation)
  trigger the same toggle.
- **Comparison:** two assets can be compared only when they are the same type
  (image/image or video/video). Added a Wipe / Fade / A/B blend selector with an
  instant A/B switch (and stage click) to flip between the overlaid images.
- **Replace:** the card action now updates every selected graph node that loads
  the matching type — gallery loaders, standard `LoadImage`/`LoadVideo`/
  `LoadAudio` and compatible third-party loaders — instead of requiring exactly
  one `LoadImageFromGallery` node. Multiple nodes are updated at once; the
  selection is preserved.
- **Preview hotkeys:** Space now opens the preview of the card under the pointer
  and closes an open preview. Backspace replaces Space for the trash mark.
- **Trash targeting:** outside the preview Backspace only marks the asset under
  the pointer; it no longer falls back to the active multi-selection. Inside the
  preview it marks the previewed asset and advances to the next one, which then
  becomes the active selection.
- **Preview backdrop:** only the media itself swallows clicks; the filename row,
  padding and other empty space around the image now close the preview.
- **Preview stability:** an open preview stays on the asset being reviewed when
  new generations are inserted at the top of the sorted list; the preview index
  is re-anchored by asset URL instead of list position.
- Delete remains the shortcut for deleting the selected assets.

## 2.20.3

- **Source workflow:** the card action now opens the embedded graph in a new
  workflow tab inside the current ComfyUI session (no browser popup or new
  ComfyUI session).
- **Info view:** replaced the Ant info-preview path with a fixed metadata
  overlay; clicking its backdrop closes it and it can be reopened repeatedly.
- **Open gallery:** renamed the loader's node button from the misleading
  "Upload File" to "Open gallery".
- **Card actions:** removed the visual selected check and corner tag badges;
  reordered primary actions and moved favorite/trash to a second action row.
  A favorited asset keeps a pinned clickable star in the card corner even when
  the hover toolbar is hidden.
- **Node layout:** split video/audio nodes into separate modules, added shared
  filesystem/combo helpers (`gallery_node_utils.py`,
  `gallery_media_common.py`), renamed `gallery_node.py` to
  `gallery_button_node.py`, and simplified `__init__.py` registration.

## 2.20.2

### Folder sidebar context menu

- Added the gallery theme class to the portalled folder context menu so its
  background and text colors resolve in light and dark mode.
- Right-clicking empty sidebar space below the folder tree now opens the same
  folder context menu for the current folder.
- `Unload Models` moved out of the gallery package to the separate
  `Nivarrym_nodes` package.
- `LoadImageFromGallery` now exposes annotated `[output]` paths plus
  `node.imgs`, `node.images` and `previewMediaType`, so ComfyUI's native mask
  editor, node context menu and selection toolbar work immediately after Add to
  Graph. Mask editor saves are accepted from `[input]` paths as well.
- Removed the duplicate custom DOM preview from `LoadImageFromGallery`; the node
  now uses only LiteGraph's native image preview.
- Added a native-looking **Upload File** widget button to `LoadImageFromGallery`
  that opens the gallery instead of a file dialog.
- Added an **Open source workflow** card action that reads the embedded workflow
  metadata and opens it in a new workflow tab inside the current ComfyUI session.
- Clicking the empty area around the Info/Metadata view now closes the preview.

## 2.20.1

### Quick delete trashed assets

- Added a trash-can button to the gallery top bar with a tooltip and the count of
  marked assets.
- Confirmation opens a modal with **From** and **To** date-time pickers
  (calendar plus time). Both fields default to empty, meaning no limit.
- Only assets marked as trash and inside the selected date range are deleted;
  assets outside the range are excluded even when marked.
- The confirmation shows total marked and in-range counts, validates the range
  and disables deletion when nothing is eligible.
- Deleted assets have their local trash/favorite marks removed automatically.

## 2.20.0

### Preview

- Clicking the dark backdrop around a preview closes the preview while keeping
  the gallery open.
- Selection previews keep the active image selected; the magnifier opens a
  read-only preview that does not alter selection.
- Filename chip above previewed images.

### Trash, favorites and filtering

- **Space** toggles a persistent trash mark in preview or in the grid. In the
  grid it applies to the selection, or to the hovered card when nothing is
  selected.
- Trashed cards are muted and display a bin icon.
- **F** toggles a persistent favorite star; cards also have a favorite action
  button.
- Marking trash in the preview advances to the next image. The
  **Skip trash when advancing** setting controls whether already marked images
  are skipped.
- Top-bar filter: **No filter**, **Favorites**, **Trash**.
- Marks are stored in `localStorage` under `comfy-ui-gallery-asset-tags`.

### Folder hierarchy

- Sidebar **New folder** button.
- Custom right-click menu: **New subfolder**, **Rename**, **Delete**.
- Empty folders remain visible in the tree and can be deleted.
- Backend routes validate paths with the same gallery-root containment rules as
  asset operations.

### Replace selected node

- New card **Replace** action updates the asset of the single selected
  `Load Image / Video / Audio From Gallery` node in place, without creating a
  node or changing its title/position.

## 2.19.0–2.19.5

### Comparison

- Compare exactly two images/videos with a draggable wipe divider, default
  50/50 overlay.
- Horizontal/vertical divider, Overlay switch with tooltip, side-by-side mode,
  Swap A/B, percentage readout.
- Fade by dragging anywhere over the image; a fixed 360 px movement spans
  0–100% with no jump from the click position.
- Asset A is the reference; B can fit, fill, stretch, use original size, match
  width or match height, and uses a configurable 3×3 anchor (center by default).
- Works across different sizes/aspect ratios and for videos.

### Mask editor

- Card and selection-toolbar Mask actions upload the image to
  `input/gallery_masks` and open ComfyUI's built-in mask editor on a standard
  `LoadImage` node.
- The gallery and any open Ant image preview are closed before the editor opens.

### Selection outline

- Selected card outline is drawn inside the card, fixing clipping at grid-row
  boundaries caused by `content-visibility`.

## Earlier fork features

### Selection and batch operations

- Ctrl/Cmd+click toggle, Shift+click range, marquee box selection with
  auto-scroll and Ctrl/Cmd add, Ctrl/Cmd+A, Esc, Delete/Backspace.
- Floating selection toolbar with count, Select all, Add to graph, Download,
  Delete, Clear; ZIP batch download.
- Batch delete via one `/Gallery/delete` request with per-file error reporting.
- Per-card delete with confirmation and folder-wide selection via
  Ctrl/Cmd+click in the sidebar.

### Gallery layout and navigation

- React/Vite rewrite with native CSS-grid cards.
- Card size slider (160–600 px), persisted.
- Pagination modes: endless, 20, 40, 60, 100, 200.
- Resizable sidebar with persisted width.
- Endless scroll and viewport-near thumbnail loading.
- Sticky date dividers without a gap above the first row.
- Single Name sort segment toggling ascending/descending.
- Compact settings dialog with live dark-theme preview.

### Previews and metadata

- Metadata inspection with structured and raw JSON views, click-to-copy values.
- Lazy metadata loading per asset.
- Video/audio/3D preview support, video hover playback and Shift for sound.
- Preview filename chip and selection-aware Delete behavior.

### Server-side performance

- Lazy directory scan (`stat` only) with single-flight TTL cache and off-loop
  execution.
- On-demand metadata and cached WebP thumbnails.
- Revision token (`mtime_ns-size`) on asset, thumbnail, video, audio and model
  URLs to prevent stale browser caches.
- Performance report (client/server timings, scan cache and thumbnail stats).
- Polling observer fix and Pillow handle cleanup.

### Graph integration

- `Load Image From Gallery` (IMAGE + MASK) recursively scans the output folder,
  with EXIF orientation, alpha and animated frames.
- `Load Video From Gallery` (VIDEO) and `Load Audio From Gallery` (AUDIO).
- `Unload Models` moved to the separate `Nivarrym_nodes` package.
- Add to active graph (including subgraphs) with visible-slot placement.
- In-node image preview for `Load Image From Gallery`, refreshed from the file
  widget.
- Replace selected node's asset.

### Dark theme and API

- Complete dark theme: modal, header, sidebar/tree, grid, cards, selection
  toolbar, settings, performance panel, metadata/raw JSON and scrollbars.
- Batch delete, reveal-in-file-manager and open-with-default-app endpoints.
- Folder create/rename/delete endpoints (2.20.0).
- Settings for theme, video hover, floating button visibility, Ctrl+G, scan
  extensions, thumbnail fit, polling, symlink deduplication and logs.

### Fork identity

- Package/repository name `ComfyUI-Gallery-Fork`, author metadata **Nivarrym**,
  upstream attribution retained.

## Known limitations

- Batch and quick delete are permanent; there is no undo.
- Only empty folders can be deleted.
- Tags are stored per browser profile in `localStorage`; moving a file changes
  its URL and therefore its mark.
- Thumbnails are generated for raster images; video/audio/3D use native preview
  paths.
