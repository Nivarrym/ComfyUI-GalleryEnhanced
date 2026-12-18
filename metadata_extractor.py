import os
import json
from datetime import datetime
from pathlib import Path
from PIL import Image, ImageOps
from PIL.ExifTags import TAGS, GPSTAGS, IFD
from PIL.PngImagePlugin import PngImageFile
from PIL.JpegImagePlugin import JpegImageFile

CONFIG_INDENT = 4  # Assuming a default indent value if CONFIG is not available


def get_size(file_path):
    file_size_bytes = os.path.getsize(file_path)
    if file_size_bytes < 1024:
        return f"{file_size_bytes} bytes"
    elif file_size_bytes < 1024 * 1024:
        return f"{file_size_bytes / 1024:.2f} KB"
    else:
        return f"{file_size_bytes / (1024 * 1024):.2f} MB"


def buildMetadata(image_path):
    """Extract metadata from an image.

    Kept signature-compatible with upstream: returns ``(img, prompt, metadata)``.
    The image file handle is closed before returning (this used to leak one open
    file per scanned image); ``img`` remains usable for the cached width/height
    attributes but its pixel data is no longer loaded.
    """
    if not Path(image_path).is_file():
        raise FileNotFoundError(f"File not found: {image_path}")

    metadata = {}
    prompt = {}

    # Context manager guarantees the file handle is released even on errors.
    with Image.open(image_path) as img:
        metadata["fileinfo"] = {
            "filename": Path(image_path).as_posix(),
            "resolution": f"{img.width}x{img.height}",
            "date": str(datetime.fromtimestamp(os.path.getmtime(image_path))),
            "size": str(get_size(image_path)),
        }

        # only for png files
        if isinstance(img, PngImageFile):
            metadataFromImg = img.info

            # for all metadataFromImg convert to string (but not for workflow and prompt!)
            for k, v in metadataFromImg.items():
                # from ComfyUI
                if k == "workflow":
                    if isinstance(v, str):  # Check if v is a string before attempting json.loads
                        try:
                            metadata["workflow"] = json.loads(v)
                        except json.JSONDecodeError as e:
                            print(f"Warning: Error parsing metadataFromImg 'workflow' as JSON, keeping as string: {e}")
                            metadata["workflow"] = v  # Keep as string if parsing fails
                    else:
                        metadata["workflow"] = v  # If not a string, keep as is (might already be parsed)

                # from ComfyUI
                elif k == "prompt":
                    if isinstance(v, str):  # Check if v is a string before attempting json.loads
                        try:
                            metadata["prompt"] = json.loads(v)
                            prompt = metadata["prompt"]  # extract prompt to use on metadata
                        except json.JSONDecodeError as e:
                            print(f"Warning: Error parsing metadataFromImg 'prompt' as JSON, keeping as string: {e}")
                            metadata["prompt"] = v  # Keep as string if parsing fails
                    else:
                        metadata["prompt"] = v  # If not a string, keep as is (might already be parsed)

                else:
                    if isinstance(v, str):  # Check if v is a string before attempting json.loads
                        try:
                            metadata[str(k)] = json.loads(v)
                        except json.JSONDecodeError:
                            # print(f"Debug: Error parsing {k} as JSON, trying as string: {e}")
                            metadata[str(k)] = v  # Keep as string if parsing fails
                    else:
                        metadata[str(k)] = v  # If not a string, keep as is

        if isinstance(img, JpegImageFile):
            exif = img.getexif()

            for k, v in exif.items():
                tag = TAGS.get(k, k)
                if v is not None:
                    try:
                        metadata[str(tag)] = str(v)
                    except Exception as e:
                        print(f"Warning: Error converting EXIF tag {tag} to string: {e}")
                        metadata[str(tag)] = "Error decoding value"  # Handle encoding errors

            for ifd_id in IFD:
                try:
                    if ifd_id == IFD.GPSInfo:
                        resolve = GPSTAGS
                    else:
                        resolve = TAGS

                    ifd = exif.get_ifd(ifd_id)
                    ifd_name = str(ifd_id.name)
                    metadata[ifd_name] = {}

                    for k, v in ifd.items():
                        tag = resolve.get(k, k)
                        try:
                            metadata[ifd_name][str(tag)] = str(v)
                        except Exception as e:
                            print(f"Warning: Error converting EXIF IFD tag {tag} to string: {e}")
                            metadata[ifd_name][str(tag)] = "Error decoding value"  # Handle encoding errors

                except KeyError:
                    pass

    return img, prompt, metadata


def _parse_metadata_value(value):
    if isinstance(value, (dict, list)):
        return value
    if isinstance(value, bytes):
        try:
            value = value.decode("utf-8")
        except UnicodeDecodeError:
            return str(value)
    if isinstance(value, str):
        stripped = value.strip()
        if stripped[:1] in ("{", "["):
            try:
                return json.loads(stripped)
            except json.JSONDecodeError:
                return value
    return value


def buildVideoMetadata(video_path):
    """Extract container/stream info and embedded ComfyUI workflow metadata.

    Unlike PNG, a video container does not always carry workflow/prompt tags:
    it depends on the node that wrote the file (ComfyUI's SaveVideo attaches
    ``prompt``/``workflow`` metadata, while ffmpeg-based combiners may drop it).
    Container tags that are present are parsed as JSON when possible.
    """
    if not Path(video_path).is_file():
        raise FileNotFoundError(f"File not found: {video_path}")

    import av  # imported lazily; PyAV is optional for image-only installs

    metadata = {}
    prompt = {}
    with av.open(video_path) as container:
        video_stream = container.streams.video[0] if container.streams.video else None
        audio_stream = container.streams.audio[0] if container.streams.audio else None
        width = getattr(video_stream, "width", None) if video_stream is not None else None
        height = getattr(video_stream, "height", None) if video_stream is not None else None
        if width and height:
            resolution = f"{width}x{height}"
        else:
            resolution = ""

        duration = 0.0
        if container.duration:
            try:
                duration = float(container.duration) / float(av.time_base)
            except (TypeError, ValueError):
                duration = 0.0

        fileinfo = {
            "filename": Path(video_path).as_posix(),
            "resolution": resolution,
            "date": str(datetime.fromtimestamp(os.path.getmtime(video_path))),
            "size": str(get_size(video_path)),
        }
        metadata["fileinfo"] = fileinfo
        try:
            metadata["container"] = container.format.long_name or container.format.name
        except Exception:
            metadata["container"] = ""
        if duration > 0:
            metadata["duration"] = f"{duration:.2f} s"
        if video_stream is not None:
            codec = getattr(video_stream.codec_context, "name", "")
            if codec:
                metadata["video_codec"] = codec
            rate = getattr(video_stream, "average_rate", None) or getattr(video_stream, "guessed_rate", None)
            if rate:
                try:
                    metadata["frame_rate"] = f"{float(rate):.3f} fps"
                except (TypeError, ValueError):
                    pass
        if audio_stream is not None:
            audio_codec = getattr(audio_stream.codec_context, "name", "")
            channels = getattr(audio_stream.codec_context, "channels", None)
            rate = getattr(audio_stream.codec_context, "sample_rate", None)
            parts = [part for part in (
                audio_codec,
                f"{channels} ch" if channels else "",
                f"{rate} Hz" if rate else "",
            ) if part]
            metadata["audio"] = ", ".join(parts)
        bit_rate = getattr(container, "bit_rate", None)
        if not bit_rate and duration > 0:
            try:
                bit_rate = int(os.path.getsize(video_path) * 8 / duration)
            except (ValueError, OSError):
                bit_rate = None
        if bit_rate:
            metadata["bitrate"] = f"{int(bit_rate) / 1000:.0f} kb/s"

        for key, value in (container.metadata or {}).items():
            name = str(key)
            parsed = _parse_metadata_value(value)
            metadata[name] = parsed
            if isinstance(parsed, dict):
                for nested in ("workflow", "prompt"):
                    if nested in parsed and nested not in metadata:
                        metadata[nested] = parsed[nested]
            if name.lower() in ("workflow", "prompt"):
                metadata[name] = parsed
                if name.lower() == "prompt":
                    prompt = parsed
    return None, prompt, metadata


def buildPreviewText(metadata):
    text = f"File: {metadata['fileinfo']['filename']}\n"
    text += f"Resolution: {metadata['fileinfo']['resolution']}\n"
    text += f"Date: {metadata['fileinfo']['date']}\n"
    text += f"Size: {metadata['fileinfo']['size']}\n"
    return text
