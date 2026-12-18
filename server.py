from server import PromptServer
from aiohttp import web
import os
import tempfile
import json
import math
import pathlib
import threading
import asyncio
import shutil
import subprocess
import sys

import folder_paths

from .folder_monitor import FileSystemMonitor
from .folder_scanner import DEFAULT_EXTENSIONS
from .gallery_config import gallery_log
from . import gallery_config
from . import gallery_paths
from . import gallery_perf
from . import metadata_service
from . import scan_service
from . import thumbnail_service
from . import video_preview_service

# Add ComfyUI root to sys.path HERE
comfy_path = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.append(comfy_path)

monitor = None
# Placeholder directory.  This *must* exist, even if it's empty.
PLACEHOLDER_DIR = os.path.join(comfy_path, "output")  # os.path.abspath("./placeholder_static")
try:
    os.makedirs(PLACEHOLDER_DIR, exist_ok=True)
except OSError:
    # Read-only installs / unit test environments: fall back to a temp dir.
    PLACEHOLDER_DIR = os.path.join(tempfile.gettempdir(), "comfyui-gallery-placeholder")
    os.makedirs(PLACEHOLDER_DIR, exist_ok=True)

# Add a *placeholder* static route.  This gets modified later.
PromptServer.instance.routes.static('/static_gallery', PLACEHOLDER_DIR, follow_symlinks=True, name='static_gallery_placeholder')  # give a name to the route

# Initialize scan_lock here (kept for compatibility with anything that used it)
PromptServer.instance.scan_lock = threading.Lock()

# Settings file for persistent user settings
SETTINGS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "user_settings.json")


def load_settings():
    if os.path.exists(SETTINGS_FILE):
        try:
            with open(SETTINGS_FILE, 'r', encoding='utf-8') as f:
                return json.load(f)
        except Exception as e:
            gallery_log(f"Error loading settings: {e}")
            return {}
    return {}


def save_settings_to_file(settings):
    try:
        with open(SETTINGS_FILE, 'w', encoding='utf-8') as f:
            json.dump(settings, f, indent=4)
    except Exception as e:
        gallery_log(f"Error saving settings: {e}")


def sanitize_json_data(data):
    """Recursively sanitizes data to be JSON serializable."""
    if isinstance(data, dict):
        return {k: sanitize_json_data(v) for k, v in data.items()}
    elif isinstance(data, list):
        return [sanitize_json_data(item) for item in data]
    elif isinstance(data, float):
        if math.isnan(data) or math.isinf(data):
            return None
        return data
    elif isinstance(data, (int, str, bool, type(None))):
        return data
    else:
        return str(data)


# ---------------------------------------------------------------------------
# Path / settings helpers
# ---------------------------------------------------------------------------

def _find_static_route():
    try:
        for route in PromptServer.instance.app.router.routes():
            if getattr(route, 'name', None) == 'static_gallery_placeholder':
                return route
    except Exception:
        pass
    return None


def get_static_root():
    """Real filesystem root currently served at /static_gallery."""
    route = _find_static_route()
    if route is not None:
        try:
            return os.path.realpath(str(route.resource._directory))
        except Exception:
            pass
    return os.path.realpath(folder_paths.get_output_directory())


def _resolve_images_root(relative_path):
    """Backward-compatible /Gallery/images path resolution (always did this)."""
    base_output_dir = folder_paths.get_output_directory()
    if os.path.isabs(relative_path):
        return os.path.normpath(relative_path)
    if relative_path in ("./", ".", ""):
        return base_output_dir
    return os.path.normpath(os.path.join(base_output_dir, relative_path))


def _info_headers(info):
    return {
        "X-Gallery-Scan-Ms": f"{float(info.get('duration_ms', 0.0)):.2f}",
        "X-Gallery-Scan-Cache": "hit" if info.get("cache_hit") else "miss",
        "X-Gallery-File-Count": str(int(info.get("files", 0))),
        "X-Gallery-Metadata-Ms": f"{float(info.get('metadata_ms', 0.0)):.2f}",
    }


def _apply_perf_setting(settings):
    enabled = bool(settings.get("debug_perf", settings.get("debugPerf", False)))
    gallery_config.debug_perf = enabled
    gallery_perf.configure(enabled)


def _switch_static_route(directory):
    route = _find_static_route()
    if route is None:
        return False
    route.resource._directory = pathlib.Path(directory)
    gallery_log(f"Serving static files from {directory} at /static_gallery")
    return True


# ---------------------------------------------------------------------------
# Settings
# ---------------------------------------------------------------------------

@PromptServer.instance.routes.get("/Gallery/settings")
async def get_settings(request):
    return web.json_response(load_settings())


@PromptServer.instance.routes.post("/Gallery/settings")
async def save_settings(request):
    try:
        data = await request.json()
        if not isinstance(data, dict):
            return web.Response(status=400, text="Invalid settings payload")
        save_settings_to_file(data)
        gallery_config.disable_logs = bool(data.get("disableLogs", gallery_config.disable_logs))
        _apply_perf_setting(data)
        # Extension / symlink settings may have changed: do not serve a stale scan.
        scan_service.invalidate()
        return web.Response(text="Settings saved")
    except Exception as e:
        return web.Response(status=500, text=str(e))


# ---------------------------------------------------------------------------
# Fast listing (no metadata, off the event loop)
# ---------------------------------------------------------------------------

@PromptServer.instance.routes.get("/Gallery/images")
async def get_gallery_images(request):
    """Lightweight listing: directory walk + stat only, metadata lazy via /Gallery/metadata."""
    raw_rel = request.rel_url.query.get("relative_path", "./")
    if raw_rel is None or str(raw_rel).lower() == 'null' or str(raw_rel).strip() == "":
        relative_path = "./"
    else:
        relative_path = raw_rel

    full_monitor_path = _resolve_images_root(relative_path)
    force_refresh = request.rel_url.query.get("refresh") == "1"
    if force_refresh:
        # Opening the gallery asks for a fresh listing, even if the short TTL
        # cache still holds the pre-generation scan.
        scan_service.invalidate(None)

    saved = load_settings()
    scan_extensions = saved.get('scanExtensions') or DEFAULT_EXTENSIONS
    deduplicate_symlinks = saved.get('deduplicateSymlinks', True)
    folder_name = os.path.basename(os.path.normpath(full_monitor_path))
    if not folder_name:
        folder_name = os.path.basename(os.path.normpath(folder_paths.get_output_directory())) or "output"

    try:
        # asyncio.to_thread keeps the aiohttp event loop responsive even when a
        # large tree takes seconds to scan.
        folders_with_metadata, info = await asyncio.to_thread(
            scan_service.get_scan,
            full_monitor_path,
            folder_name,
            scan_extensions,
            deduplicate_symlinks,
            False,
        )
    except Exception as e:
        gallery_log(f"Error in /Gallery/images: {e}")
        import traceback
        traceback.print_exc()
        return web.Response(status=500, text=str(e))

    try:
        sanitized_folders = sanitize_json_data(folders_with_metadata)
    except Exception as e:
        gallery_log(f"Error sanitizing /Gallery/images response: {e}")
        return web.Response(status=500, text=str(e))

    return web.json_response({"folders": sanitized_folders}, headers=_info_headers(info))


# ---------------------------------------------------------------------------
# Lazy per-asset metadata
# ---------------------------------------------------------------------------

@PromptServer.instance.routes.get("/Gallery/metadata")
async def get_asset_metadata(request):
    raw_path = request.query.get("path")
    if not raw_path:
        return web.Response(status=400, text="path is required")

    try:
        resolved = gallery_paths.resolve_gallery_path(get_static_root(), raw_path)
    except gallery_paths.GalleryPathError as e:
        return web.Response(status=e.status, text=str(e))

    if not os.path.isfile(resolved.path):
        return web.Response(status=404, text="File not found")

    try:
        metadata, cached = await asyncio.to_thread(metadata_service.get_metadata, resolved.path)
    except FileNotFoundError:
        return web.Response(status=404, text="File not found")
    except OSError as e:
        # Pillow UnidentifiedImageError / truncated files are OSError subclasses.
        return web.Response(status=415, text=f"Unsupported image: {e}")
    except Exception as e:
        gallery_log(f"Error extracting metadata for {raw_path}: {e}")
        return web.Response(status=500, text=str(e))

    return web.json_response(
        {"metadata": sanitize_json_data(metadata), "cached": bool(cached)}
    )


# ---------------------------------------------------------------------------
# Cached WebP thumbnails
# ---------------------------------------------------------------------------

@PromptServer.instance.routes.get("/Gallery/thumbnail")
async def get_asset_thumbnail(request):
    raw_path = request.query.get("path")
    if not raw_path:
        return web.Response(status=400, text="path is required")

    width = request.query.get("w")
    if width is None:
        return web.Response(status=400, text="w is required")

    try:
        resolved = gallery_paths.resolve_gallery_path(get_static_root(), raw_path)
    except gallery_paths.GalleryPathError as e:
        return web.Response(status=e.status, text=str(e))

    if not os.path.exists(resolved.path):
        return web.Response(status=404, text="File not found")
    if not os.path.isfile(resolved.path):
        return web.Response(status=400, text="Path is not a file")

    try:
        data, content_type, cache_hit = await asyncio.to_thread(
            thumbnail_service.get_thumbnail, resolved.path, width
        )
    except thumbnail_service.ThumbnailError as e:
        return web.Response(status=e.status, text=str(e))
    except Exception as e:
        gallery_log(f"Error generating thumbnail for {raw_path}: {e}")
        return web.Response(status=500, text=str(e))

    return web.Response(
        body=data,
        content_type=content_type,
        headers={
            "X-Gallery-Thumb-Cache": "hit" if cache_hit else "miss",
            "Cache-Control": "public, max-age=31536000, immutable",
        },
    )


# ---------------------------------------------------------------------------
# Monitor lifecycle
# ---------------------------------------------------------------------------

@PromptServer.instance.routes.post("/Gallery/monitor/start")
async def start_gallery_monitor(request):
    """Start monitoring; returns immediately (initial scan runs in background)."""
    global monitor
    try:
        try:
            data = await request.json()
        except Exception:
            data = {}
        if not isinstance(data, dict):
            data = {}

        relative_path = data.get("relative_path", "./")
        if relative_path is None or str(relative_path).lower() == 'null' or str(relative_path).strip() == "":
            relative_path = "./"

        gallery_config.disable_logs = bool(data.get("disable_logs", False))
        gallery_config.use_polling_observer = bool(data.get("use_polling_observer", False))
        if "debug_perf" in data or "debugPerf" in data:
            _apply_perf_setting(data)
        else:
            _apply_perf_setting(load_settings())
        scan_extensions = data.get("scan_extensions") or DEFAULT_EXTENSIONS
        deduplicate_symlinks = bool(data.get("deduplicate_symlinks", True))

        full_monitor_path = _resolve_images_root(relative_path)
        gallery_log("disable_logs", gallery_config.disable_logs)
        gallery_log("use_polling_observer", gallery_config.use_polling_observer)

        if not os.path.isdir(full_monitor_path):
            return web.Response(status=400, text=f"Invalid relative_path: {relative_path}, path not found")

        if monitor and monitor.thread and monitor.thread.is_alive():
            gallery_log("FileSystemMonitor: Monitor already running, stopping previous monitor.")
            # Joining the observer/scan thread can take a moment; keep the event
            # loop free for the rest of ComfyUI while it shuts down.
            await asyncio.to_thread(monitor.stop_monitoring)

        if not _switch_static_route(full_monitor_path):
            gallery_log("Error: Placeholder static route not found!")
            return web.Response(status=500, text="Placeholder route not found.")

        # Stale listing from a previous root/settings must not be reused, but a
        # scan that is already running (e.g. concurrent /Gallery/images) is kept
        # joinable so startup performs one real scan instead of two.
        scan_service.invalidate(None, drop_inflight=False)

        monitor = FileSystemMonitor(
            full_monitor_path,
            interval=1.0,
            use_polling_observer=gallery_config.use_polling_observer,
            extensions=scan_extensions,
            deduplicate_symlinks=deduplicate_symlinks,
        )
        monitor.start_monitoring()
        return web.Response(text="Gallery monitor started", content_type="text/plain")
    except Exception as e:
        gallery_log(f"Error starting gallery monitor: {e}")
        import traceback
        traceback.print_exc()
        return web.Response(status=500, text=str(e))


@PromptServer.instance.routes.post("/Gallery/monitor/stop")
async def stop_gallery_monitor(request):
    """Endpoint to stop gallery monitoring."""
    global monitor
    if monitor and monitor.thread and monitor.thread.is_alive():
        await asyncio.to_thread(monitor.stop_monitoring)
        monitor = None
    _switch_static_route(PLACEHOLDER_DIR)
    return web.Response(text="Gallery monitor stopped", content_type="text/plain")


@PromptServer.instance.routes.patch("/Gallery/updateImages")
async def newSettings(request):
    # This route is no longer used
    return web.Response(status=200)


# ---------------------------------------------------------------------------
# Delete (batch + legacy single path)
# ---------------------------------------------------------------------------

def _collect_delete_paths(data):
    if not isinstance(data, dict):
        raise gallery_paths.GalleryPathError("Invalid JSON payload", 400)
    if "image_paths" in data:
        raw_paths = data.get("image_paths")
        if not isinstance(raw_paths, list):
            raise gallery_paths.GalleryPathError("image_paths must be a list", 400)
        return raw_paths
    if data.get("image_path"):
        return [data.get("image_path")]
    raise gallery_paths.GalleryPathError("image_path or image_paths is required", 400)


@PromptServer.instance.routes.post("/Gallery/delete")
async def delete_image(request):
    """Delete one or many assets; always validates realpath containment."""
    try:
        data = await request.json()
        raw_paths = _collect_delete_paths(data)
    except gallery_paths.GalleryPathError as e:
        return web.json_response({"error": str(e)}, status=e.status)
    except Exception as e:
        return web.json_response({"error": str(e)}, status=400)

    if len(raw_paths) > 5000:
        return web.json_response({"error": "Too many paths in one request"}, status=400)

    static_root = get_static_root()
    deleted = []
    failed = []

    for raw_path in raw_paths:
        try:
            if not isinstance(raw_path, str) or not raw_path.strip():
                raise gallery_paths.GalleryPathError("Invalid path", 400)
            resolved = gallery_paths.resolve_gallery_path(static_root, raw_path)
            if os.path.isdir(resolved.path):
                raise gallery_paths.GalleryPathError("Refusing to delete a directory", 400)
            if not os.path.isfile(resolved.path):
                raise gallery_paths.GalleryPathError("File not found", 404)
            os.remove(resolved.path)
        except gallery_paths.GalleryPathError as e:
            failed.append({"path": raw_path if isinstance(raw_path, str) else str(raw_path), "error": str(e)})
            continue
        except OSError as e:
            failed.append({"path": raw_path if isinstance(raw_path, str) else str(raw_path), "error": str(e)})
            continue

        deleted.append(raw_path)
        try:
            metadata_service.invalidate(resolved.path)
            thumbnail_service.invalidate(resolved.path)
        except Exception as e:
            gallery_log(f"Error invalidating caches for {raw_path}: {e}")

    if deleted:
        # Deleted asset may live under a subfolder that was itself a scan root.
        scan_service.invalidate()

    gallery_log(f"/Gallery/delete: deleted={len(deleted)} failed={len(failed)}")
    return web.json_response(
        {"deleted": deleted, "failed": failed, "count": len(deleted)}
    )


# ---------------------------------------------------------------------------
# Move (legacy API, cache-aware)
# ---------------------------------------------------------------------------

@PromptServer.instance.routes.post("/Gallery/move")
async def move_image(request):
    """Move an image within the gallery root, invalidating all caches."""
    try:
        data = await request.json()
        source_path = data.get("source_path")
        target_path = data.get("target_path")
        current_path = data.get("current_path") or data.get("relative_path") or "./"
        gallery_log(f"source_path: {source_path}")
        gallery_log(f"target_path: {target_path}")
        gallery_log(f"current_path: {current_path}")
        if not source_path or not target_path:
            return web.Response(status=400, text="source_path and target_path are required")

        static_dir = get_static_root()
        try:
            source = gallery_paths.resolve_local_path(static_dir, source_path)
            target = gallery_paths.resolve_local_path(static_dir, target_path)
        except gallery_paths.GalleryPathError as e:
            return web.Response(status=e.status, text=str(e))

        if not os.path.isfile(source.path):
            return web.Response(status=404, text=f"Source file not found: {source_path}")

        if os.path.isdir(target.path):
            full_target_path = os.path.join(target.path, os.path.basename(source.path))
            if not gallery_paths.is_within_root(full_target_path, static_dir):
                return web.Response(status=403, text="Access denied: target outside of gallery root")
        else:
            full_target_path = target.path

        target_dir = os.path.dirname(full_target_path)
        if not os.path.exists(target_dir):
            os.makedirs(target_dir, exist_ok=True)

        shutil.move(source.path, full_target_path)

        # Invalidate scan + per-asset metadata/thumbnail caches for both paths.
        scan_service.invalidate()
        metadata_service.invalidate(source.path)
        metadata_service.invalidate(full_target_path)
        thumbnail_service.invalidate(source.path)
        thumbnail_service.invalidate(full_target_path)
        return web.Response(text=f"Image moved from {source_path} to {target_path}")
    except Exception as e:
        gallery_log(f"Error moving image: {e}")
        import traceback
        traceback.print_exc()
        return web.Response(status=500, text=str(e))


def _validated_asset_filename(new_name):
    """Return (clean_name, error) for an asset filename supplied by the UI."""
    if not isinstance(new_name, str):
        return None, "A new name is required"
    new_name = new_name.strip()
    if not new_name or new_name in (".", ".."):
        return None, "A new name is required"
    if len(new_name) > 255:
        return None, "The new name is too long"
    if any(char in new_name for char in '<>:"/\\|?*') or any(ord(char) < 32 for char in new_name):
        return None, "The new name contains forbidden characters"
    if new_name.endswith("."):
        return None, "The new name cannot end with a dot"
    return new_name, None


@PromptServer.instance.routes.post("/Gallery/rename")
async def rename_asset(request):
    """Rename one asset inside its current folder, invalidating all caches."""
    try:
        data = await request.json()
        image_path = data.get("image_path")
        new_name, name_error = _validated_asset_filename(data.get("new_name"))
        if not image_path or name_error:
            return web.json_response({"ok": False, "error": name_error or "image_path is required"}, status=400)

        static_dir = get_static_root()
        try:
            source = gallery_paths.resolve_local_path(static_dir, image_path)
        except gallery_paths.GalleryPathError as e:
            return web.json_response({"ok": False, "error": str(e)}, status=e.status)
        if not os.path.isfile(source.path):
            return web.json_response({"ok": False, "error": f"Asset not found: {image_path}"}, status=404)

        target = os.path.join(os.path.dirname(source.path), new_name)
        if not gallery_paths.is_within_root(target, static_dir):
            return web.json_response({"ok": False, "error": "Access denied: target outside of gallery root"}, status=403)

        same_file = os.path.normcase(os.path.abspath(target)) == os.path.normcase(os.path.abspath(source.path))
        exact_same = os.path.abspath(target) == os.path.abspath(source.path)
        if os.path.exists(target) and not same_file:
            return web.json_response({"ok": False, "error": f"An asset named {new_name} already exists"}, status=409)

        old_name = os.path.basename(source.path)
        if not exact_same:
            os.rename(source.path, target)

        scan_service.invalidate()
        metadata_service.invalidate(source.path)
        metadata_service.invalidate(target)
        thumbnail_service.invalidate(source.path)
        thumbnail_service.invalidate(target)
        return web.json_response({"ok": True, "name": new_name, "old_name": old_name})
    except Exception as e:
        gallery_log(f"Error renaming asset: {e}")
        import traceback
        traceback.print_exc()
        return web.json_response({"ok": False, "error": str(e)}, status=500)


@PromptServer.instance.routes.post("/Gallery/image-edit")
async def edit_image(request):
    """Crop/rotate/flip an image, optionally saving it under a new name.

    Operations are applied in the order supplied by the editor (crop, rotate and
    flip entries), and PNG text metadata (workflow/prompt) is preserved.
    """
    from PIL import Image, PngImagePlugin

    data = await request.json()
    image_path = data.get("image_path")
    save_as = data.get("save_as")
    if not image_path:
        return web.json_response({"ok": False, "error": "image_path is required"}, status=400)

    static_dir = get_static_root()
    try:
        source = gallery_paths.resolve_local_path(static_dir, image_path)
    except gallery_paths.GalleryPathError as e:
        return web.json_response({"ok": False, "error": str(e)}, status=e.status)
    if not os.path.isfile(source.path):
        return web.json_response({"ok": False, "error": f"Asset not found: {image_path}"}, status=404)

    source_ext = os.path.splitext(source.path)[1].lower()
    if source_ext not in {".png", ".jpg", ".jpeg", ".webp", ".bmp"}:
        return web.json_response({"ok": False, "error": "This image format cannot be edited"}, status=400)

    target_dir = os.path.dirname(source.path)
    if save_as:
        clean_name, name_error = _validated_asset_filename(save_as)
        if name_error:
            return web.json_response({"ok": False, "error": name_error}, status=400)
        if os.path.splitext(clean_name)[1].lower() != source_ext:
            return web.json_response({"ok": False, "error": "The file extension must stay the same"}, status=400)
        target = os.path.join(target_dir, clean_name)
    else:
        target = source.path

    if not gallery_paths.is_within_root(target, static_dir):
        return web.json_response({"ok": False, "error": "Access denied: target outside of gallery root"}, status=403)

    same_file = os.path.normcase(os.path.abspath(target)) == os.path.normcase(os.path.abspath(source.path))
    if os.path.exists(target) and not same_file:
        return web.json_response({"ok": False, "error": f"An asset named {os.path.basename(target)} already exists"}, status=409)

    try:
        with Image.open(source.path) as opened:
            if getattr(opened, "is_animated", False):
                return web.json_response({"ok": False, "error": "Editing animated images is not supported"}, status=400)
            opened.load()
            image = opened.copy()
            png_info = None
            if source_ext == ".png":
                png_info = PngImagePlugin.PngInfo()
                for key, value in (opened.info or {}).items():
                    if isinstance(value, str):
                        png_info.add_text(key, value)
            icc_profile = opened.info.get("icc_profile") if opened.info else None
            exif = opened.info.get("exif") if opened.info else None

        raw_operations = data.get("operations") or []
        if isinstance(raw_operations, dict):
            # Legacy single-object form: crop -> rotate -> flip.
            operation_list = []
            legacy_crop = raw_operations.get("crop")
            if legacy_crop:
                operation_list.append({"type": "crop", **legacy_crop})
            try:
                legacy_rotate = int(raw_operations.get("rotate") or 0) % 360
            except (TypeError, ValueError):
                return web.json_response({"ok": False, "error": "Invalid rotation"}, status=400)
            if legacy_rotate:
                operation_list.append({"type": "rotate", "value": legacy_rotate})
            if raw_operations.get("flipH"):
                operation_list.append({"type": "flip", "axis": "h"})
            if raw_operations.get("flipV"):
                operation_list.append({"type": "flip", "axis": "v"})
        elif isinstance(raw_operations, list):
            operation_list = raw_operations
        else:
            return web.json_response({"ok": False, "error": "Invalid edit operations"}, status=400)

        for operation in operation_list:
            if not isinstance(operation, dict):
                return web.json_response({"ok": False, "error": "Invalid edit operation"}, status=400)
            kind = operation.get("type")
            if kind == "crop":
                try:
                    x = int(operation.get("x", 0))
                    y = int(operation.get("y", 0))
                    width = int(operation.get("width", 0))
                    height = int(operation.get("height", 0))
                except (TypeError, ValueError):
                    return web.json_response({"ok": False, "error": "Invalid crop rectangle"}, status=400)
                if width <= 0 or height <= 0:
                    return web.json_response({"ok": False, "error": "Invalid crop rectangle"}, status=400)
                left = max(0, min(x, image.width - 1))
                top = max(0, min(y, image.height - 1))
                right = max(left + 1, min(x + width, image.width))
                bottom = max(top + 1, min(y + height, image.height))
                image = image.crop((left, top, right, bottom))
            elif kind == "resize":
                try:
                    width = int(operation.get("width", 0))
                    height = int(operation.get("height", 0))
                except (TypeError, ValueError):
                    return web.json_response({"ok": False, "error": "Invalid resize dimensions"}, status=400)
                if width <= 0 or height <= 0 or width > 16384 or height > 16384:
                    return web.json_response({"ok": False, "error": "Invalid resize dimensions"}, status=400)
                resample_name = str(operation.get("resample", "lanczos")).lower()
                resample = {
                    "lanczos": Image.Resampling.LANCZOS,
                    "bicubic": Image.Resampling.BICUBIC,
                    "bilinear": Image.Resampling.BILINEAR,
                    "nearest": Image.Resampling.NEAREST,
                    "box": Image.Resampling.BOX,
                    "hamming": Image.Resampling.HAMMING,
                }.get(resample_name, Image.Resampling.LANCZOS)
                image = image.resize((width, height), resample)
            elif kind == "rotate":
                try:
                    value = int(operation.get("value", 0)) % 360
                except (TypeError, ValueError):
                    return web.json_response({"ok": False, "error": "Invalid rotation"}, status=400)
                if value == 90:
                    image = image.transpose(Image.Transpose.ROTATE_270)
                elif value == 180:
                    image = image.transpose(Image.Transpose.ROTATE_180)
                elif value == 270:
                    image = image.transpose(Image.Transpose.ROTATE_90)
                elif value != 0:
                    return web.json_response({"ok": False, "error": "Rotation must be a multiple of 90 degrees"}, status=400)
            elif kind == "flip":
                axis = operation.get("axis")
                if axis == "h":
                    image = image.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
                elif axis == "v":
                    image = image.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
                else:
                    return web.json_response({"ok": False, "error": "Flip axis must be h or v"}, status=400)
            else:
                return web.json_response({"ok": False, "error": f"Unsupported edit operation: {kind}"}, status=400)

        fd, temp_path = tempfile.mkstemp(suffix=source_ext, dir=target_dir)
        os.close(fd)
        try:
            if source_ext == ".png":
                image.save(temp_path, format="PNG", pnginfo=png_info, compress_level=4,
                           icc_profile=icc_profile)
            elif source_ext in {".jpg", ".jpeg"}:
                jpeg_options = {"quality": 95}
                if exif:
                    jpeg_options["exif"] = exif
                if icc_profile:
                    jpeg_options["icc_profile"] = icc_profile
                image.convert("RGB").save(temp_path, format="JPEG", **jpeg_options)
            elif source_ext == ".webp":
                webp_options = {"quality": 95}
                if exif:
                    webp_options["exif"] = exif
                if icc_profile:
                    webp_options["icc_profile"] = icc_profile
                image.save(temp_path, format="WEBP", **webp_options)
            else:
                image.convert("RGB").save(temp_path, format="BMP")
            os.replace(temp_path, target)
        except Exception:
            try:
                os.remove(temp_path)
            except OSError:
                pass
            raise

        scan_service.invalidate()
        metadata_service.invalidate(source.path)
        metadata_service.invalidate(target)
        thumbnail_service.invalidate(source.path)
        thumbnail_service.invalidate(target)
        return web.json_response({"ok": True, "name": os.path.basename(target)})
    except Exception as e:
        gallery_log(f"Error editing image: {e}")
        import traceback
        traceback.print_exc()
        return web.json_response({"ok": False, "error": str(e)}, status=500)


# ---------------------------------------------------------------------------
# Folder hierarchy editing
# ---------------------------------------------------------------------------

def _resolve_folder(static_root, raw_path, *, allow_root=False):
    if not isinstance(raw_path, str) or not raw_path.strip():
        raise gallery_paths.GalleryPathError("folder_path is required", 400)
    resolved = gallery_paths.resolve_local_path(static_root, raw_path)
    if not os.path.isdir(resolved.path):
        raise gallery_paths.GalleryPathError("Folder not found", 404)
    if resolved.path == resolved.root and not allow_root:
        raise gallery_paths.GalleryPathError("The gallery root cannot be changed", 400)
    return resolved


def _safe_folder_name(raw_name):
    if not isinstance(raw_name, str):
        raise gallery_paths.GalleryPathError("Folder name is required", 400)
    name = raw_name.strip()
    if not name or name in (".", "..") or name.startswith("."):
        raise gallery_paths.GalleryPathError("Invalid folder name", 400)
    if any(char in name for char in ("/", "\\", "\x00")) or len(name) > 120:
        raise gallery_paths.GalleryPathError("Invalid folder name", 400)
    return name


@PromptServer.instance.routes.post("/Gallery/folders/create")
async def create_gallery_folder(request):
    try:
        data = await request.json()
        parent = _resolve_folder(get_static_root(), data.get("parent_path"), allow_root=True)
        name = _safe_folder_name(data.get("name"))
        target = os.path.join(parent.path, name)
        if os.path.exists(target):
            return web.json_response({"error": "Folder already exists"}, status=409)
        os.makedirs(target)
        scan_service.invalidate()
        return web.json_response({"ok": True})
    except gallery_paths.GalleryPathError as e:
        return web.json_response({"error": str(e)}, status=e.status)
    except Exception as e:
        gallery_log(f"Error creating folder: {e}")
        return web.json_response({"error": str(e)}, status=500)


@PromptServer.instance.routes.post("/Gallery/folders/rename")
async def rename_gallery_folder(request):
    try:
        data = await request.json()
        folder = _resolve_folder(get_static_root(), data.get("folder_path"))
        name = _safe_folder_name(data.get("new_name"))
        target = os.path.join(os.path.dirname(folder.path), name)
        if os.path.exists(target):
            return web.json_response({"error": "A folder with that name already exists"}, status=409)
        os.rename(folder.path, target)
        scan_service.invalidate()
        return web.json_response({"ok": True})
    except gallery_paths.GalleryPathError as e:
        return web.json_response({"error": str(e)}, status=e.status)
    except Exception as e:
        gallery_log(f"Error renaming folder: {e}")
        return web.json_response({"error": str(e)}, status=500)


@PromptServer.instance.routes.post("/Gallery/folders/delete")
async def delete_gallery_folder(request):
    try:
        data = await request.json()
        folder = _resolve_folder(get_static_root(), data.get("folder_path"))
        if os.listdir(folder.path):
            return web.json_response({"error": "Folder is not empty"}, status=409)
        os.rmdir(folder.path)
        scan_service.invalidate()
        return web.json_response({"ok": True})
    except gallery_paths.GalleryPathError as e:
        return web.json_response({"error": str(e)}, status=e.status)
    except Exception as e:
        gallery_log(f"Error deleting folder: {e}")
        return web.json_response({"error": str(e)}, status=500)


# ---------------------------------------------------------------------------
# External file actions (file manager / default application)
# ---------------------------------------------------------------------------

def _reveal_in_file_manager(path):
    """Select/focus *path* in the host's file manager (best effort)."""
    if os.name == "nt":
        # Explorer accepts /select, followed by the path as the next argument.
        subprocess.Popen(["explorer.exe", "/select,", path], close_fds=True)
    elif sys.platform == "darwin":
        subprocess.Popen(["open", "-R", path])
    else:
        subprocess.Popen(["xdg-open", os.path.dirname(path) or path])


def _open_with_default_app(path):
    """Open *path* with the host's default associated application."""
    if os.name == "nt":
        os.startfile(path)  # type: ignore[attr-defined]
    elif sys.platform == "darwin":
        subprocess.Popen(["open", path])
    else:
        subprocess.Popen(["xdg-open", path])


def _open_with_editor(path, editor):
    """Open *path* with the configured external editor executable."""
    subprocess.Popen([editor, path], close_fds=True)


def _resolve_action_asset(raw_path):
    if not raw_path:
        raise gallery_paths.GalleryPathError("image_path is required", 400)
    resolved = gallery_paths.resolve_gallery_path(get_static_root(), raw_path)
    if not os.path.isfile(resolved.path):
        raise gallery_paths.GalleryPathError("File not found", 404)
    return resolved


@PromptServer.instance.routes.post("/Gallery/reveal")
async def reveal_asset(request):
    try:
        data = await request.json()
        resolved = _resolve_action_asset(data.get("image_path") if isinstance(data, dict) else None)
        await asyncio.to_thread(_reveal_in_file_manager, resolved.path)
        return web.json_response({"ok": True})
    except gallery_paths.GalleryPathError as e:
        return web.json_response({"ok": False, "error": str(e)}, status=e.status)
    except Exception as e:
        gallery_log(f"Error revealing asset: {e}")
        return web.json_response({"ok": False, "error": str(e)}, status=500)


@PromptServer.instance.routes.post("/Gallery/open")
async def open_asset_external(request):
    try:
        data = await request.json()
        resolved = _resolve_action_asset(data.get("image_path") if isinstance(data, dict) else None)
        settings = load_settings()
        use_system = bool(settings.get("useSystemViewer", True))
        viewer = str(settings.get("viewerPath") or "").strip()
        if use_system or not viewer:
            await asyncio.to_thread(_open_with_default_app, resolved.path)
        else:
            await asyncio.to_thread(_open_with_editor, resolved.path, viewer)
        return web.json_response({"ok": True})
    except gallery_paths.GalleryPathError as e:
        return web.json_response({"ok": False, "error": str(e)}, status=e.status)
    except Exception as e:
        gallery_log(f"Error opening asset: {e}")
        return web.json_response({"ok": False, "error": str(e)}, status=500)


@PromptServer.instance.routes.post("/Gallery/open-in-editor")
async def open_asset_in_editor(request):
    try:
        data = await request.json()
        resolved = _resolve_action_asset(data.get("image_path") if isinstance(data, dict) else None)
        settings = load_settings()
        extension = os.path.splitext(resolved.path)[1].lower()
        if extension in {".mp4", ".webm", ".mov", ".mkv", ".m4v", ".avi"}:
            use_system = bool(settings.get("useSystemVideoEditor", False))
            editor = str(settings.get("videoEditor") or "").strip()
            missing_message = "Configure the video editor executable in Gallery settings"
        elif extension in {".obj", ".glb", ".gltf", ".fbx", ".stl", ".usd", ".usdz"}:
            use_system = bool(settings.get("useSystemModel3dEditor", False))
            editor = str(settings.get("model3dEditor") or "").strip()
            missing_message = "Configure the 3D editor executable in Gallery settings"
        else:
            use_system = bool(settings.get("useSystemEditor", False))
            editor = str(settings.get("externalEditor") or "").strip()
            missing_message = "Configure the external editor executable in Gallery settings"
        if use_system:
            await asyncio.to_thread(_open_with_default_app, resolved.path)
        elif editor:
            await asyncio.to_thread(_open_with_editor, resolved.path, editor)
        else:
            return web.json_response(
                {"ok": False, "error": missing_message},
                status=400,
            )
        return web.json_response({"ok": True})
    except gallery_paths.GalleryPathError as e:
        return web.json_response({"ok": False, "error": str(e)}, status=e.status)
    except Exception as e:
        gallery_log(f"Error opening asset in editor: {e}")
        return web.json_response({"ok": False, "error": str(e)}, status=500)


# ---------------------------------------------------------------------------
# Performance records
# ---------------------------------------------------------------------------

@PromptServer.instance.routes.post("/Gallery/settings/patch")
async def patch_settings(request):
    try:
        data = await request.json()
        if not isinstance(data, dict):
            return web.Response(status=400, text="Invalid settings payload")
        settings = load_settings()
        settings.update(data)
        save_settings_to_file(settings)
        gallery_config.disable_logs = bool(settings.get("disableLogs", gallery_config.disable_logs))
        _apply_perf_setting(settings)
        scan_service.invalidate()
        return web.json_response(settings)
    except Exception as e:
        return web.Response(status=500, text=str(e))


@PromptServer.instance.routes.post("/Gallery/browse-executable")
async def browse_executable(request):
    """Open the native file picker and return the chosen executable path."""
    try:
        data = await request.json()
        kind = str(data.get("kind") or "viewer")
        if kind not in {"viewer", "editor", "videoEditor", "modelEditor"}:
            return web.json_response({"ok": False, "error": "Invalid program kind"}, status=400)
        if os.name != "nt":
            return web.json_response(
                {"ok": False, "error": "Native browse is only supported on Windows"},
                status=501,
            )
        title = {
            "viewer": "Select viewer executable",
            "editor": "Select editor executable",
            "videoEditor": "Select video editor executable",
            "modelEditor": "Select 3D editor executable",
        }[kind]
        script = (
            "$ErrorActionPreference = 'Stop'; "
            "Add-Type -AssemblyName System.Windows.Forms; "
            "$dialog = New-Object System.Windows.Forms.OpenFileDialog; "
            "$dialog.Filter = 'Executables (*.exe)|*.exe|All files (*.*)|*.*'; "
            f"$dialog.Title = '{title}'; "
            "if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { "
            "[Console]::Out.Write($dialog.FileName) }"
        )
        result = await asyncio.to_thread(
            subprocess.run,
            ["powershell", "-NoProfile", "-STA", "-Command", script],
            capture_output=True,
            text=True,
            timeout=300,
        )
        path = (result.stdout or "").strip()
        if result.returncode != 0:
            return web.json_response(
                {"ok": False, "error": (result.stderr or "File picker failed").strip()},
                status=500,
            )
        return web.json_response({"ok": True, "path": path})
    except Exception as e:
        gallery_log(f"Error browsing for an executable: {e}")
        return web.json_response({"ok": False, "error": str(e)}, status=500)


@PromptServer.instance.routes.get("/Gallery/video-preview")
async def get_video_preview(request):
    """Transcode a browser-incompatible video (e.g. ProRes MOV) to cached MP4."""
    try:
        resolved = _resolve_action_asset(request.query.get("path"))
        path = await asyncio.to_thread(
            video_preview_service.ensure_preview, resolved.path
        )
        return web.FileResponse(
            path,
            headers={"Cache-Control": "private, max-age=86400"},
        )
    except gallery_paths.GalleryPathError as e:
        return web.json_response({"ok": False, "error": str(e)}, status=e.status)
    except video_preview_service.VideoPreviewError as e:
        return web.json_response({"ok": False, "error": str(e)}, status=e.status)
    except Exception as e:
        gallery_log(f"Error generating video preview: {e}")
        return web.json_response({"ok": False, "error": str(e)}, status=500)


@PromptServer.instance.routes.get("/Gallery/video-poster")
async def get_video_poster(request):
    try:
        resolved = _resolve_action_asset(request.query.get("path"))
        try:
            width = int(request.query.get("w", "600"))
        except (TypeError, ValueError):
            width = 600
        path = await asyncio.to_thread(
            video_preview_service.ensure_poster, resolved.path, width
        )
        return web.FileResponse(
            path,
            headers={"Cache-Control": "private, max-age=86400"},
        )
    except gallery_paths.GalleryPathError as e:
        return web.json_response({"ok": False, "error": str(e)}, status=e.status)
    except video_preview_service.VideoPreviewError as e:
        return web.json_response({"ok": False, "error": str(e)}, status=e.status)
    except Exception as e:
        gallery_log(f"Error generating video poster: {e}")
        return web.json_response({"ok": False, "error": str(e)}, status=500)


@PromptServer.instance.routes.post("/Gallery/cache/clear")
async def clear_gallery_cache(request):
    """Clear cached previews. scope: video | thumbnails | all."""
    try:
        body = await request.json()
    except Exception:
        body = {}
    scope = str(body.get("scope", "all")) if isinstance(body, dict) else "all"
    if scope not in {"video", "thumbnails", "all"}:
        return web.json_response({"ok": False, "error": "Invalid cache scope"}, status=400)
    try:
        if scope in {"video", "all"}:
            await asyncio.to_thread(video_preview_service.clear_all)
        if scope in {"thumbnails", "all"}:
            await asyncio.to_thread(thumbnail_service.clear_all)
        return web.json_response({"ok": True, "scope": scope})
    except Exception as e:
        gallery_log(f"Error clearing gallery cache: {e}")
        return web.json_response({"ok": False, "error": str(e)}, status=500)


@PromptServer.instance.routes.get("/Gallery/perf")
async def get_gallery_perf(request):
    return web.json_response(gallery_perf.snapshot())


@PromptServer.instance.routes.delete("/Gallery/perf")
async def reset_gallery_perf(request):
    gallery_perf.reset()
    return web.json_response({"ok": True})
