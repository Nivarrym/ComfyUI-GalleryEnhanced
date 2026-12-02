export interface CropRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export const MIN_CROP = 8;

export interface CropRatioOption {
    value: string;
    label: string;
    ratio: number | null;
}

export const CROP_RATIO_OPTIONS: CropRatioOption[] = [
    { value: 'free', label: 'Free ratio', ratio: null },
    { value: '16:9', label: '16:9', ratio: 16 / 9 },
    { value: '9:16', label: '9:16', ratio: 9 / 16 },
    { value: '1:1', label: '1:1', ratio: 1 },
    { value: '4:3', label: '4:3', ratio: 4 / 3 },
    { value: '3:4', label: '3:4', ratio: 3 / 4 },
    { value: '3:2', label: '3:2', ratio: 3 / 2 },
    { value: '2:3', label: '2:3', ratio: 2 / 3 },
    { value: '21:9', label: '21:9', ratio: 21 / 9 },
    { value: '5:4', label: '5:4', ratio: 5 / 4 },
    { value: '4:5', label: '4:5', ratio: 4 / 5 },
];

export const clampValue = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Keep a crop rectangle inside the image, rounding to whole pixels. */
export function clampCropRect(crop: CropRect, maxWidth: number, maxHeight: number): CropRect {
    const width = clampValue(Math.round(crop.width), MIN_CROP, maxWidth);
    const height = clampValue(Math.round(crop.height), MIN_CROP, maxHeight);
    return {
        x: clampValue(Math.round(crop.x), 0, maxWidth - width),
        y: clampValue(Math.round(crop.y), 0, maxHeight - height),
        width,
        height,
    };
}

/** Reshape a crop to the requested aspect ratio, keeping its center. */
export function fitCropToRatio(
    crop: CropRect,
    ratio: number | null,
    maxWidth: number,
    maxHeight: number,
): CropRect {
    if (!ratio) return clampCropRect(crop, maxWidth, maxHeight);
    const centerX = crop.x + crop.width / 2;
    const centerY = crop.y + crop.height / 2;
    let width = crop.width;
    let height = width / ratio;
    if (height > crop.height) {
        height = crop.height;
        width = height * ratio;
    }
    width = Math.min(width, maxWidth);
    height = Math.min(height, maxHeight);
    const x = clampValue(centerX - width / 2, 0, maxWidth - width);
    const y = clampValue(centerY - height / 2, 0, maxHeight - height);
    return { x, y, width, height };
}

/** Resize a crop from its top-left corner, keeping the ratio when locked. */
export function resizeCropToSize(
    crop: CropRect,
    width: number,
    height: number,
    ratio: number | null,
    maxWidth: number,
    maxHeight: number,
): CropRect {
    if (ratio) {
        height = width / ratio;
        if (height > maxHeight) {
            height = maxHeight;
            width = height * ratio;
        }
        if (width > maxWidth) {
            width = maxWidth;
            height = width / ratio;
        }
    }
    const clampedWidth = clampValue(Math.round(width), MIN_CROP, maxWidth);
    const clampedHeight = clampValue(Math.round(height), MIN_CROP, maxHeight);
    return {
        x: clampValue(Math.round(crop.x), 0, maxWidth - clampedWidth),
        y: clampValue(Math.round(crop.y), 0, maxHeight - clampedHeight),
        width: clampedWidth,
        height: clampedHeight,
    };
}
