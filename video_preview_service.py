"""Browser-friendly video previews.

ComfyUI can emit ``.mov`` files (for example ProRes), which browsers cannot
decode.  This module transcodes on demand to an H.264/AAC MP4 in a disk cache
and also produces small JPEG posters for video cards.  Cache keys include the
real path, mtime and size, so replacing a source file invalidates the preview.
"""

from __future__ import annotations

import hashlib
import os
import shutil
import subprocess
import tempfile
import threading
from typing import Dict, Optional

PREVIEW_FORMAT_VERSION = "1"
POSTER_FORMAT_VERSION = "1"

_cache_dir_override: Optional[str] = None
_locks: Dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


class VideoPreviewError(Exception):
    def __init__(self, message: str, status: int = 500) -> None:
        super().__init__(message)
        self.status = int(status)


def set_cache_dir(path: Optional[str]) -> None:
    global _cache_dir_override
    _cache_dir_override = os.path.abspath(path) if path else None


def get_cache_dir() -> str:
    if _cache_dir_override:
        return _cache_dir_override
    try:
        import folder_paths  # type: ignore
        user_dir = folder_paths.get_user_directory()
        if user_dir:
            return os.path.join(user_dir, "gallery", "video_previews")
    except Exception:
        pass
    return os.path.join(tempfile.gettempdir(), "comfyui_gallery_video_previews")


def _ffmpeg_path() -> Optional[str]:
    try:
        import imageio_ffmpeg  # type: ignore
        executable = imageio_ffmpeg.get_ffmpeg_exe()
        if executable and os.path.isfile(executable):
            return executable
    except Exception:
        pass
    return shutil.which("ffmpeg")


def _key(source_path: str, kind: str, extra: str) -> str:
    stat = os.stat(source_path)
    value = "|".join((
        kind,
        POSTER_FORMAT_VERSION if kind == "poster" else PREVIEW_FORMAT_VERSION,
        os.path.realpath(source_path),
        str(getattr(stat, "st_mtime_ns", int(stat.st_mtime * 1_000_000_000))),
        str(stat.st_size),
        extra,
    ))
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _key_lock(key: str) -> threading.Lock:
    with _locks_guard:
        lock = _locks.get(key)
        if lock is None:
            lock = threading.Lock()
            _locks[key] = lock
        return lock


def _run_ffmpeg(ffmpeg: str, args: list[str], timeout: int = 300) -> None:
    try:
        result = subprocess.run(
            [ffmpeg, "-hide_banner", "-loglevel", "error", *args],
            capture_output=True,
            text=True,
            timeout=timeout,
        )
    except subprocess.TimeoutExpired as exc:
        raise VideoPreviewError("Video preview generation timed out", 504) from exc
    if result.returncode != 0:
        detail = (result.stderr or "").strip().splitlines()
        raise VideoPreviewError(
            detail[-1] if detail else "ffmpeg failed to process the video",
            500,
        )


def _generate_preview(source_path: str, output_path: str) -> None:
    ffmpeg = _ffmpeg_path()
    if not ffmpeg:
        raise VideoPreviewError("ffmpeg is not available for video previews", 503)
    directory = os.path.dirname(output_path)
    os.makedirs(directory, exist_ok=True)
    fd, temp_path = tempfile.mkstemp(suffix=".mp4", dir=directory)
    os.close(fd)
    try:
        _run_ffmpeg(ffmpeg, [
            "-y",
            "-i", source_path,
            "-map", "0:v:0",
            "-map", "0:a:0?",
            "-vf", "scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease",
            "-c:v", "libx264",
            "-preset", "veryfast",
            "-crf", "23",
            "-pix_fmt", "yuv420p",
            "-movflags", "+faststart",
            "-c:a", "aac",
            "-b:a", "128k",
            temp_path,
        ])
        if not os.path.isfile(temp_path) or os.path.getsize(temp_path) == 0:
            raise VideoPreviewError("Video preview is empty", 500)
        os.replace(temp_path, output_path)
    finally:
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except OSError:
                pass


def ensure_preview(source_path: str) -> str:
    key = _key(source_path, "preview", "")
    output_path = os.path.join(get_cache_dir(), "mp4", key[:2], key + ".mp4")
    if os.path.isfile(output_path) and os.path.getsize(output_path) > 0:
        return output_path
    with _key_lock(key):
        if os.path.isfile(output_path) and os.path.getsize(output_path) > 0:
            return output_path
        _generate_preview(source_path, output_path)
    return output_path


def _generate_poster(source_path: str, output_path: str, width: int) -> None:
    ffmpeg = _ffmpeg_path()
    if not ffmpeg:
        raise VideoPreviewError("ffmpeg is not available for video previews", 503)
    directory = os.path.dirname(output_path)
    os.makedirs(directory, exist_ok=True)
    fd, temp_path = tempfile.mkstemp(suffix=".jpg", dir=directory)
    os.close(fd)
    try:
        errors: list[str] = []
        for seek in ("0.5", "0"):
            try:
                _run_ffmpeg(ffmpeg, [
                    "-y",
                    "-ss", seek,
                    "-i", source_path,
                    "-frames:v", "1",
                    "-vf", f"scale={width}:-2",
                    "-q:v", "3",
                    temp_path,
                ], timeout=120)
                if os.path.isfile(temp_path) and os.path.getsize(temp_path) > 0:
                    os.replace(temp_path, output_path)
                    return
            except VideoPreviewError as exc:
                errors.append(str(exc))
        raise VideoPreviewError(errors[-1] if errors else "Could not read a video frame", 500)
    finally:
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except OSError:
                pass


def ensure_poster(source_path: str, width: int = 600) -> str:
    safe_width = max(96, min(1600, int(width)))
    key = _key(source_path, "poster", str(safe_width))
    output_path = os.path.join(get_cache_dir(), "posters", key[:2], key + ".jpg")
    if os.path.isfile(output_path) and os.path.getsize(output_path) > 0:
        return output_path
    with _key_lock(key):
        if os.path.isfile(output_path) and os.path.getsize(output_path) > 0:
            return output_path
        _generate_poster(source_path, output_path, safe_width)
    return output_path


def clear_all() -> None:
    """Delete all cached transcodes and posters."""
    shutil.rmtree(get_cache_dir(), ignore_errors=True)
