import type { FileDetails, Folders } from './types';

const FORBIDDEN_NAME_CHARS = '<>:"/\\|?*';

function hasForbiddenNameChar(name: string): boolean {
    for (const char of name) {
        const code = char.codePointAt(0) ?? 0;
        if (code < 32 || FORBIDDEN_NAME_CHARS.includes(char)) return true;
    }
    return false;
}

export function splitAssetName(name: string): { base: string; extension: string } {
    const dot = name.lastIndexOf('.');
    if (dot <= 0) return { base: name, extension: '' };
    return { base: name.slice(0, dot), extension: name.slice(dot) };
}

/** Replace each run of `#` with the counter, left-padded with zeroes to the
 *  run length (e.g. `###` with 7 -> `007`). */
export function applyCounter(value: string, number: number): string {
    return value.replace(/#+/g, (run) => String(number).padStart(run.length, '0'));
}

export interface BatchRenameOptions {
    prefix: string;
    suffix: string;
    find: string;
    replace: string;
    start: number;
}

/** New file name for one batch item. The extension is always preserved. */
export function buildBatchName(originalName: string, options: BatchRenameOptions, index: number): string {
    const { base, extension } = splitAssetName(originalName);
    const replacedBase = options.find ? base.split(options.find).join(options.replace) : base;
    const number = Math.max(0, Math.floor(options.start || 0)) + index;
    const raw = `${applyCounter(options.prefix, number)}${applyCounter(replacedBase, number)}${applyCounter(options.suffix, number)}`;
    return `${raw}${extension}`;
}

export function validateAssetName(name: string): string | null {
    if (!name) return 'Name is required';
    if (name !== name.trim()) return 'Leading or trailing spaces are not allowed';
    if (name === '.' || name === '..') return 'Invalid name';
    if (/^\.[^.]+$/.test(name)) return 'Name is required';
    if (name.length > 255) return 'Name is too long';
    if (hasForbiddenNameChar(name)) return 'Name contains forbidden characters: < > : " / \\ | ? *';
    if (name.endsWith('.')) return 'Name cannot end with a dot';
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)) return 'This name is reserved on Windows';
    return null;
}

export function findAssetLocation(
    folders: Folders | undefined,
    url: string,
): { asset: FileDetails; folderKey: string } | null {
    if (!folders) return null;
    for (const [folderKey, folder] of Object.entries(folders)) {
        const asset = Object.values(folder).find((item) => item?.url === url);
        if (asset) return { asset, folderKey };
    }
    return null;
}
