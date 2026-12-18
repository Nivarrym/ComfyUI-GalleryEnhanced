import { BASE_PATH } from './ComfyAppApi';
import type { FileDetails } from './types';

type AssetRef = Pick<FileDetails, 'url' | 'timestamp' | 'version'>;

/**
 * Stable cache-busting token for one concrete file revision. ComfyUI resets
 * output numbering when the output folder becomes empty, so a newly generated
 * file can reuse an old URL. The scanner supplies mtime_ns + size; the timestamp
 * fallback keeps older cached listings working.
 */
export function assetVersion(image: AssetRef): string {
    if (image.version) return image.version;
    return String(Math.round((image.timestamp || 0) * 1000));
}

/** Original asset URL with a per-revision query parameter. */
export function assetUrl(image: AssetRef): string {
    const base = `${BASE_PATH}${image.url}`;
    const separator = base.includes('?') ? '&' : '?';
    return `${base}${separator}v=${encodeURIComponent(assetVersion(image))}`;
}

/** Browser-playable cached transcode (MOV/ProRes etc. are converted by the server). */
export function videoPreviewUrl(image: AssetRef): string {
    return `${BASE_PATH}/Gallery/video-preview?path=${encodeURIComponent(image.url)}&v=${encodeURIComponent(assetVersion(image))}`;
}

/** True for containers the browser can normally play without a server transcode. */
export function isNativeVideo(image: Pick<FileDetails, 'url'>): boolean {
    const path = image.url.split('?')[0].toLowerCase();
    return path.endsWith('.mp4') || path.endsWith('.m4v') || path.endsWith('.webm');
}

/** Direct source for browser-friendly files, cached transcode for the rest. */
export function videoPlaybackUrl(image: AssetRef): string {
    return isNativeVideo(image) ? assetUrl(image) : videoPreviewUrl(image);
}

export function videoPosterUrl(image: AssetRef, width = 600): string {
    return `${BASE_PATH}/Gallery/video-poster?path=${encodeURIComponent(image.url)}&w=${width}&v=${encodeURIComponent(assetVersion(image))}`;
}
