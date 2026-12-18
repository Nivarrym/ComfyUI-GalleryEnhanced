import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import useSize from 'ahooks/lib/useSize';
import useRequest from 'ahooks/lib/useRequest/src/useRequest';
import { useEventListener, useLocalStorageState } from 'ahooks';
import type { AutoCompleteProps } from 'antd/es/auto-complete';
import { message as staticMessage } from 'antd';
import type { DeleteResult } from './ComfyAppApi';
import { ComfyAppApi, OPEN_BUTTON_ID } from './ComfyAppApi';
import type { FileDetails, FilesTree, AssetTagState } from './types';
import { hasMetadata } from './types';
import { assetUrl } from './assetUrls';
import { matchesShortcut } from './hotkeys';
import { syncToComfySettings } from './comfySettings';
import { findAssetLocation } from './renameUtils';
import { perfMark, perfMeasure, setPerfEnabled } from './perf';

export type PageMode = 'endless' | 20 | 40 | 60 | 100 | 200;export type PreviewMode = 'selection' | 'plain' | null;
export type AssetFilter = 'none' | 'favorite' | 'trash';

export interface SettingsState {
    relativePath: string;
    buttonBoxQuery: string;
    buttonLabel: string;
    showDateDivider: boolean;
    floatingButton: boolean;
    autoPlayVideos: boolean;
    hideOpenButton: boolean;
    darkMode: boolean;
    openGalleryShortcut: string;
    expandAllFolders: boolean;
    disableLogs: boolean;
    usePollingObserver: boolean;
    scanExtensions: string[];
    imageThumbFit: 'width' | 'height';
    videoThumbFit: 'width' | 'height';
    deduplicateSymlinks: boolean;
    debugPerf: boolean;
    skipTrashWhenAdvancing: boolean;
    /** Configurable multi-selection mark shortcuts, e.g. "Shift+Backspace". */
    multiTrashShortcut: string;
    multiFavoriteShortcut: string;
    renameShortcut: string;
    batchRenameShortcut: string;
    trashShortcut: string;
    favoriteShortcut: string;
    previewShortcut: string;
    selectAllShortcut: string;
    deleteShortcut: string;
    clearSelectionShortcut: string;
    saveShortcut: string;
    saveAsShortcut: string;
    transparencyShortcut: string;
    showSiblingFolders: boolean;
    showChildFolders: boolean;
    /** Executable used by "Send to editor"; empty means the OS default app. */
    externalEditor: string;
    viewerPath: string;
    useSystemViewer: boolean;
    useSystemEditor: boolean;
    videoEditor: string;
    useSystemVideoEditor: boolean;
    model3dEditor: string;
    useSystemModel3dEditor: boolean;
    showCardTransparencyPattern: boolean;
    showPreviewTransparencyPattern: boolean;
    transparencyPattern: 'diagonal' | 'checkerboard' | 'grid';
    thumbSize: number;
    sidebarWidth: number;
    pageMode: PageMode;
}

export const DEFAULT_SETTINGS: SettingsState = {
    relativePath: './',
    buttonBoxQuery: 'div.flex.gap-2.mx-2',
    buttonLabel: 'Open Gallery',
    showDateDivider: true,
    floatingButton: true,
    autoPlayVideos: true,
    hideOpenButton: false,
    darkMode: false,
    openGalleryShortcut: 'Ctrl+KeyG',
    expandAllFolders: true,
    disableLogs: false,
    usePollingObserver: false,
    scanExtensions: ['png', 'jpg', 'jpeg', 'webp', 'mp4', 'gif', 'webm', 'mov', 'wav', 'mp3', 'm4a', 'flac', 'obj', 'glb', 'gltf', 'fbx', 'stl', 'usd', 'usdz'],
    imageThumbFit: 'width',
    videoThumbFit: 'height',
    deduplicateSymlinks: true,
    debugPerf: false,
    skipTrashWhenAdvancing: true,
    multiTrashShortcut: 'Shift+Backspace',
    multiFavoriteShortcut: 'Shift+KeyF',
    renameShortcut: 'F2',
    batchRenameShortcut: 'Shift+F2',
    trashShortcut: 'Backspace',
    favoriteShortcut: 'KeyF',
    previewShortcut: 'Space',
    selectAllShortcut: 'Ctrl+KeyA',
    deleteShortcut: 'Delete',
    clearSelectionShortcut: 'Escape',
    saveShortcut: 'Ctrl+KeyS',
    saveAsShortcut: 'Ctrl+Shift+KeyS',
    transparencyShortcut: 'KeyT',
    showSiblingFolders: false,
    showChildFolders: false,
    externalEditor: '',
    viewerPath: '',
    useSystemViewer: true,
    useSystemEditor: false,
    videoEditor: '',
    useSystemVideoEditor: false,
    model3dEditor: '',
    useSystemModel3dEditor: false,
    showCardTransparencyPattern: false,
    showPreviewTransparencyPattern: false,
    transparencyPattern: 'diagonal',
    thumbSize: 350,
    sidebarWidth: 320,
    pageMode: 'endless',
};

export const STORAGE_KEY = 'comfy-ui-gallery-settings';

const FORCE_PERF = typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).get('galleryPerf') === '1';

export interface ScanInfo {
    scanMs?: number;
    cache?: string;
    files?: number;
    fetchMs?: number;
    at: number;
}

export interface SelectionModifiers {
    ctrl?: boolean;
    meta?: boolean;
    shift?: boolean;
}

export interface MoveAssetsResult {
    moved: number;
    skipped: number;
    failed: number;
    targetFolder: string;
    error?: string;
}

export interface RenameAssetItem {
    url: string;
    newName: string;
}

export interface RenameAssetsResult {
    renamed: number;
    failed: { url: string; error: string }[];
    urlMap: Record<string, string>;
    error?: string;
}

export interface GalleryContextType {
    currentFolder: string;
    setCurrentFolder: Dispatch<SetStateAction<string>>;
    /** Folders selected in the sidebar; always contains currentFolder. */
    selectedFolders: string[];
    setSelectedFolders: Dispatch<SetStateAction<string[]>>;
    /** Folders whose files are currently aggregated in the grid. */
    activeFolders: string[];
    /** Whether the current base selection has sibling folders to include. */
    hasSiblingFolders: boolean;
    /** Whether the base selection has subfolders to include recursively. */
    hasChildFolders: boolean;
    searchFileName: string;
    setSearchFileName: Dispatch<SetStateAction<string>>;
    showSettings: boolean;
    setShowSettings: Dispatch<SetStateAction<boolean>>;
    showRawMetadata: boolean;
    setShowRawMetadata: Dispatch<SetStateAction<boolean>>;
    showPerf: boolean;
    setShowPerf: Dispatch<SetStateAction<boolean>>;
    sortMethod: 'Date ↑' | 'Date ↓' | 'Name ↑' | 'Name ↓';
    setSortMethod: Dispatch<SetStateAction<'Date ↑' | 'Date ↓' | 'Name ↑' | 'Name ↓'>>;
    imageInfoUrl: string | undefined;
    setImageInfoUrl: Dispatch<SetStateAction<string | undefined>>;
    open: boolean;
    setOpen: Dispatch<SetStateAction<boolean>>;
    previewingVideo: string | undefined;
    setPreviewingVideo: Dispatch<SetStateAction<string | undefined>>;
    previewMode: PreviewMode;
    setPreviewMode: (mode: PreviewMode) => void;
    getPreviewMode: () => PreviewMode;
    previewAssetUrl: string | undefined;
    setPreviewAssetUrl: Dispatch<SetStateAction<string | undefined>>;
    hoveredAssetUrl: string | undefined;
    setHoveredAssetUrl: Dispatch<SetStateAction<string | undefined>>;
    assetTags: Record<string, AssetTagState>;
    isAssetTrashed: (url: string) => boolean;
    isAssetFavorite: (url: string) => boolean;
    toggleAssetTag: (url: string, tag: 'trash' | 'favorite') => boolean;
    toggleAssetTagForUrls: (urls: string[], tag: 'trash' | 'favorite') => boolean;
    assetFilter: AssetFilter;
    setAssetFilter: Dispatch<SetStateAction<AssetFilter>>;
    size: ReturnType<typeof useSize>;
    imagesBoxSize: ReturnType<typeof useSize>;
    data: FilesTree | undefined;
    dataRevision: number;
    error: any;
    loading: boolean;
    runAsync: () => Promise<any>;
    mutate: (data?: FilesTree | ((oldData?: FilesTree | undefined) => FilesTree | undefined) | undefined) => void;
    imagesDetailsList: FileDetails[];
    selectableImages: FileDetails[];
    imagesUrlsLists: string[];
    imagesAutoCompleteNames: NonNullable<AutoCompleteProps['options']>;
    autoCompleteOptions: NonNullable<AutoCompleteProps['options']>;
    setAutoCompleteOptions: React.Dispatch<React.SetStateAction<NonNullable<AutoCompleteProps['options']>>>;
    settings: SettingsState;
    setSettings: (v: SettingsState) => void;
    themePreview: boolean | null;
    setThemePreview: Dispatch<SetStateAction<boolean | null>>;
    effectiveDarkMode: boolean;
    pageMode: PageMode;
    setPageMode: (mode: PageMode) => void;
    pageIndex: number;
    setPageIndex: Dispatch<SetStateAction<number>>;
    pageCount: number;
    selectedImages: string[];
    selectedSet: Set<string>;
    setSelectedImages: React.Dispatch<React.SetStateAction<string[]>>;
    selectionAnchor: string | undefined;
    selectImage: (url: string, modifiers?: SelectionModifiers) => void;
    selectRange: (url: string) => void;
    selectAllVisible: () => void;
    clearSelection: () => void;
    removeAssets: (urls: string[]) => void;
    deleteAssets: (urls: string[]) => Promise<DeleteResult>;
    /** Move the dragged asset (or the whole selection containing it) to a folder. */
    moveAssetsToFolder: (draggedUrl: string, targetFolder: string) => Promise<MoveAssetsResult>;
    /** Asset whose rename dialog should be open, if any. */
    renameAssetUrl: string | undefined;
    setRenameAssetUrl: Dispatch<SetStateAction<string | undefined>>;
    /** Batch rename dialog visibility. */
    batchRenameOpen: boolean;
    setBatchRenameOpen: Dispatch<SetStateAction<boolean>>;
    /** Asset whose crop/rotate/flip editor should be open, if any. */
    editAssetUrl: string | undefined;
    setEditAssetUrl: Dispatch<SetStateAction<string | undefined>>;
    renameAsset: (url: string, newName: string) => Promise<{ ok: boolean; error?: string; url?: string }>;
    renameAssets: (items: RenameAssetItem[]) => Promise<RenameAssetsResult>;
    scanInfo: ScanInfo | undefined;
    siderCollapsed: boolean;
    setSiderCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
}

const GalleryContext = createContext<GalleryContextType | undefined>(undefined);

function mergeSettings(base: SettingsState, incoming: any): SettingsState {
    const merged: SettingsState = { ...base };
    if (incoming && typeof incoming === 'object') {
        (Object.keys(DEFAULT_SETTINGS) as (keyof SettingsState)[]).forEach((key) => {
            const value = incoming[key];
            if (value !== null && value !== undefined) {
                (merged as any)[key] = value;
            }
        });
    }
    return merged;
}

/** URL of a moved file. Folder keys are `<root-name>/<relative>` and the
 *  static URL drops the root-name segment. */
function movedAssetUrl(targetFolder: string, filename: string): string {
    const segments = targetFolder.split('/').filter(Boolean);
    const relativeFolder = segments.slice(1).join('/');
    return `/static_gallery/${relativeFolder ? `${relativeFolder}/` : ''}${filename}`;
}

function parentFolderOf(key: string): string {
    const slash = key.lastIndexOf('/');
    return slash >= 0 ? key.slice(0, slash) : '';
}

function monitorKey(settings: SettingsState): string {    return JSON.stringify([
        settings.relativePath,
        settings.disableLogs,
        settings.usePollingObserver,
        settings.scanExtensions,
        settings.deduplicateSymlinks,
    ]);
}

/** Convert any browser-decodable image blob to PNG for the clipboard. */
async function toPngBlob(blob: Blob): Promise<Blob> {
    if (blob.type === 'image/png') return blob;
    const url = URL.createObjectURL(blob);
    try {
        const image = new Image();
        await new Promise<void>((resolve, reject) => {
            image.onload = () => resolve();
            image.onerror = () => reject(new Error('Could not decode the image'));
            image.src = url;
        });
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Could not create a drawing context');
        context.drawImage(image, 0, 0);
        const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!png) throw new Error('Could not encode the image as PNG');
        return png;
    } finally {
        URL.revokeObjectURL(url);
    }
}

export function GalleryProvider({ children }: { children: React.ReactNode }) {
    const [currentFolder, setCurrentFolder] = useState("output");
    const [selectedFolders, setSelectedFolders] = useState<string[]>(["output"]);
    const [searchFileName, setSearchFileName] = useState("");
    const [showSettings, setShowSettings] = useState(false);
    const [showRawMetadata, setShowRawMetadata] = useState(false);
    const [showPerf, setShowPerf] = useState(false);
    const [themePreview, setThemePreview] = useState<boolean | null>(null);
    const [sortMethod, setSortMethod] = useState<'Date ↑' | 'Date ↓' | 'Name ↑' | 'Name ↓'>("Date ↓");
    const [pageIndex, setPageIndex] = useState(0);
    const [imageInfoUrl, setImageInfoUrl] = useState<string | undefined>(undefined);
    const [renameAssetUrl, setRenameAssetUrl] = useState<string | undefined>(undefined);
    const [batchRenameOpen, setBatchRenameOpen] = useState(false);
    const [editAssetUrl, setEditAssetUrl] = useState<string | undefined>(undefined);
    const [open, setOpen] = useState(false);
    const [previewingVideo, setPreviewingVideo] = useState<string | undefined>(undefined);
    const [previewMode, setPreviewModeState] = useState<PreviewMode>(null);
    const previewModeRef = useRef<PreviewMode>(null);
    const [previewAssetUrl, setPreviewAssetUrl] = useState<string | undefined>(undefined);
    const [hoveredAssetUrl, setHoveredAssetUrl] = useState<string | undefined>(undefined);
    const [assetFilter, setAssetFilter] = useState<AssetFilter>('none');
    const setPreviewMode = useCallback((mode: PreviewMode) => {
        // Keep a synchronous copy: Ant preview can fire onChange before React
        // commits the state update from a card action.
        previewModeRef.current = mode;
        setPreviewModeState(mode);
    }, []);
    const getPreviewMode = useCallback(() => previewModeRef.current, []);
    const [selectedImages, setSelectedImages] = useState<string[]>([]);
    const [selectionAnchor, setSelectionAnchor] = useState<string | undefined>(undefined);
    const [siderCollapsed, setSiderCollapsed] = useState(true);
    const [scanInfo, setScanInfo] = useState<ScanInfo | undefined>(undefined);
    const [dataRevision, setDataRevision] = useState(0);
    const size = useSize(document.querySelector('body'));
    const imagesBoxSize = useSize(document.querySelector('#imagesBox'));
    const [autoCompleteOptions, setAutoCompleteOptions] = useState<NonNullable<AutoCompleteProps['options']>>([]);
    const [settingsState, setSettings] = useLocalStorageState<SettingsState>(STORAGE_KEY, {
        defaultValue: DEFAULT_SETTINGS,
        listenStorageChange: true,
    });
    const [assetTags, setAssetTags] = useLocalStorageState<Record<string, AssetTagState>>('comfy-ui-gallery-asset-tags', {
        defaultValue: {},
    });

    const mergedSettings = useMemo<SettingsState>(() => mergeSettings(DEFAULT_SETTINGS, settingsState), [settingsState]);
    const effectiveDarkMode = themePreview ?? !!mergedSettings.darkMode;
    const settingsRef = useRef<SettingsState>(mergedSettings);
    const bootstrappedRef = useRef(false);
    const forceRefreshRef = useRef(false);
    const openRefreshRef = useRef(false);
    const appliedMonitorKeyRef = useRef<string>('');
    const anchorRef = useRef<string | undefined>(undefined);

    useEffect(() => {
        settingsRef.current = mergedSettings;
    }, [mergedSettings]);

    // Changes made in ComfyUI's own Settings dialog are patched into the pack
    // settings server-side; mirror them into the live context without writing
    // the whole settings file again.
    useEffect(() => {
        const handler = (event: Event) => {
            const patch = (event as CustomEvent<Partial<SettingsState>>).detail;
            if (!patch || typeof patch !== 'object') return;
            const next = { ...settingsRef.current, ...patch } as SettingsState;
            settingsRef.current = next;
            setSettings(next);
        };
        window.addEventListener('gallery:setting-sync', handler);
        return () => window.removeEventListener('gallery:setting-sync', handler);
    }, [setSettings]);

    useEffect(() => {
        anchorRef.current = selectionAnchor;
    }, [selectionAnchor]);

    const getImages = useCallback(async () => {
        const start = perfMark('images.fetch.start');
        const relativePath = settingsRef.current.relativePath;
        try {
            const forceRefresh = forceRefreshRef.current;
            forceRefreshRef.current = false;
            const request = await ComfyAppApi.fetchImages(relativePath, forceRefresh);
            const scanMs = Number(request.headers?.get('X-Gallery-Scan-Ms') ?? NaN);
            const cache = request.headers?.get('X-Gallery-Scan-Cache') ?? undefined;
            const files = Number(request.headers?.get('X-Gallery-File-Count') ?? NaN);
            const networkMs = perfMeasure('images.fetch.network', start, { relativePath });
            const json: FilesTree = await request.json();
            const fetchMs = perfMeasure('images.fetch', start, {
                relativePath,
                networkMs: Math.round(networkMs),
                scanMs: Number.isFinite(scanMs) ? scanMs : undefined,
                cache,
                files: Number.isFinite(files) ? files : undefined,
            });
            setScanInfo({
                scanMs: Number.isFinite(scanMs) ? scanMs : undefined,
                cache,
                files: Number.isFinite(files) ? files : undefined,
                fetchMs,
                at: Date.now(),
            });
            perfMark('data.ready');
            setDataRevision((revision) => revision + 1);
            return json;
        } catch (error) {
            perfMeasure('images.fetch.error', start, { relativePath });
            throw error;
        }
    }, []);

    const { data, error, loading, runAsync, mutate } = useRequest(getImages, { manual: true });

    const updateImages = useCallback((changes: any) => {
        if (!changes || !changes.folders) {
            console.warn("No valid changes data received.");
            return;
        }
        mutate((oldData: FilesTree | undefined) => {
            if (!oldData || !oldData.folders) return oldData;
            const folders = { ...oldData.folders };
            let changed = false;
            for (const folderName in changes.folders) {
                const folderChanges = changes.folders[folderName];
                if (!folders[folderName] && folderChanges) {
                    folders[folderName] = {};
                }
                if (folders[folderName]) {
                    for (const filename in folderChanges) {
                        const fileChange = folderChanges[filename];
                        switch (fileChange.action) {
                            case 'create':
                                folders[folderName] = {
                                    ...(folders[folderName] || {}),
                                    [filename]: { ...fileChange },
                                };
                                changed = true;
                                break;
                            case 'update':
                                if (folders[folderName][filename]) {
                                    const incoming = { ...fileChange };
                                    // Watchdog updates are lightweight: keep metadata that was
                                    // loaded lazily by MetadataView instead of wiping it.
                                    if (incoming.metadata && Object.keys(incoming.metadata).length === 0) {
                                        const existing = folders[folderName][filename].metadata;
                                        if (hasMetadata({ metadata: existing })) {
                                            incoming.metadata = existing;
                                        }
                                    }
                                    folders[folderName] = {
                                        ...folders[folderName],
                                        [filename]: { ...folders[folderName][filename], ...incoming },
                                    };
                                    changed = true;
                                }
                                break;
                            case 'remove':
                                if (folders[folderName][filename]) {
                                    const nextFolder = { ...folders[folderName] };
                                    delete nextFolder[filename];
                                    if (Object.keys(nextFolder).length === 0) {
                                        delete folders[folderName];
                                    } else {
                                        folders[folderName] = nextFolder;
                                    }
                                    changed = true;
                                }
                                break;
                            default:
                                console.warn(`Unknown action: ${fileChange.action}`);
                        }
                    }
                } else {
                    console.warn(`Change for non-existent folder: ${folderName}`);
                    return oldData;
                }
            }
            if (changed) {
                return { ...oldData, folders };
            }
            return oldData;
        });
    }, [mutate]);

    // Bootstrap once: server settings -> monitor -> first listing.
    useEffect(() => {
        let cancelled = false;
        (async () => {
            const start = perfMark('gallery.bootstrap');
            try {
                const serverSettings = await ComfyAppApi.fetchSettings();
                if (cancelled) return;
                const merged = mergeSettings(DEFAULT_SETTINGS, { ...(settingsState ?? {}), ...serverSettings });
                perfMeasure('settings.fetch', start, { keys: Object.keys(serverSettings || {}).length });
                setSettings(merged);
                settingsRef.current = merged;
                syncToComfySettings(merged);
                setPerfEnabled(FORCE_PERF || merged.debugPerf);
                appliedMonitorKeyRef.current = monitorKey(merged);

                try {
                    await ComfyAppApi.startMonitoring(
                        merged.relativePath,
                        merged.disableLogs,
                        merged.usePollingObserver,
                        merged.scanExtensions,
                        merged.deduplicateSymlinks,
                        merged.debugPerf,
                    );
                } catch (monitorError) {
                    console.warn('Gallery: failed to start monitoring', monitorError);
                }

                ComfyAppApi.onFileChange((event) => {
                    updateImages(event.detail);
                });
                ComfyAppApi.onUpdate((event) => {
                    updateImages(event.detail);
                });
                ComfyAppApi.onClear(() => {
                    mutate({ folders: {} });
                });

                await runAsync();
                perfMeasure('gallery.bootstrap', start);
                bootstrappedRef.current = true;
                perfMark('gallery.ready');
            } catch (bootstrapError) {
                perfMeasure('gallery.bootstrap.error', start);
                console.error('Gallery: bootstrap failed', bootstrapError);
            }
        })();
        return () => { cancelled = true; };
        // Intentionally once per mount; settings changes are handled by the effect below.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Restart monitoring and refresh when scan-related settings change (after bootstrap).
    const currentMonitorKey = monitorKey(mergedSettings);
    useEffect(() => {
        if (!bootstrappedRef.current) return;
        if (currentMonitorKey === appliedMonitorKeyRef.current) return;
        appliedMonitorKeyRef.current = currentMonitorKey;
        const s = settingsRef.current;
        ComfyAppApi.startMonitoring(
            s.relativePath,
            s.disableLogs,
            s.usePollingObserver,
            s.scanExtensions,
            s.deduplicateSymlinks,
            s.debugPerf,
        ).then(() => runAsync()).catch((monitorError: unknown) => {
            console.warn('Gallery: failed to restart monitoring', monitorError);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentMonitorKey]);

    useEffect(() => {
        setPerfEnabled(FORCE_PERF || !!mergedSettings.debugPerf);
    }, [mergedSettings.debugPerf]);

    // A monolithic SPA may keep the gallery mounted for hours. Re-read the
    // listing whenever it is opened so newly generated files and deletions are
    // visible even if a monitor event was missed.
    useEffect(() => {
        if (!open) {
            openRefreshRef.current = false;
            return;
        }
        if (!bootstrappedRef.current || openRefreshRef.current) return;
        openRefreshRef.current = true;
        forceRefreshRef.current = true;
        runAsync().catch((refreshError: unknown) => {
            console.warn('Gallery: failed to refresh on open', refreshError);
        });
    }, [open, runAsync]);

    // A theme toggle in the settings dialog is a live preview; never leak it
    // outside the dialog or into the persisted settings.
    useEffect(() => {
        if (!open) setThemePreview(null);
    }, [open]);

    // Keep the folder tree usable when the selected folder disappears.
    useEffect(() => {
        if (data && data.folders) {
            const keys = Object.keys(data.folders);
            if (keys.length > 0 && !data.folders[currentFolder]) {
                setCurrentFolder(keys.sort()[0]);
            }
        }
    }, [data, currentFolder]);

    // Keep the multi-folder selection consistent with the current listing.
    useEffect(() => {
        if (!data?.folders) return;
        const keys = Object.keys(data.folders);
        if (keys.length === 0) return;
        setSelectedFolders((previous) => {
            const kept = previous.filter((key) => keys.includes(key));
            const primary = keys.includes(currentFolder) ? currentFolder : keys.slice().sort()[0];
            const next = kept.includes(primary) ? kept : [primary, ...kept];
            if (next.length === previous.length && next.every((key, index) => key === previous[index])) {
                return previous;
            }
            return next;
        });
    }, [data, currentFolder]);

    // Files can be shown from several folders at once: the folders picked with
    // Ctrl/Cmd in the sidebar, all siblings of the current folder, and/or the
    // current base recursively including every descendant folder.
    const folderKeys = useMemo(() => Object.keys(data?.folders ?? {}), [data]);
    const siblingFolderKeys = useMemo(() => {
        const parent = parentFolderOf(currentFolder);
        return folderKeys.filter((key) => parentFolderOf(key) === parent).sort();
    }, [currentFolder, folderKeys]);
    const baseFolders = mergedSettings.showSiblingFolders && siblingFolderKeys.length > 0
        ? siblingFolderKeys
        : selectedFolders;
    const hasSiblingFolders = siblingFolderKeys.length > 1;
    const hasChildFolders = useMemo(
        () => baseFolders.some((base) => folderKeys.some((key) => key.startsWith(`${base}/`))),
        [baseFolders, folderKeys],
    );
    const activeFolders = useMemo<string[]>(() => {
        if (!mergedSettings.showChildFolders) return baseFolders;
        const seen = new Set<string>();
        const expanded: string[] = [];
        for (const base of baseFolders) {
            const matches = folderKeys
                .filter((key) => key === base || key.startsWith(`${base}/`))
                .sort();
            for (const key of matches) {
                if (seen.has(key)) continue;
                seen.add(key);
                expanded.push(key);
            }
        }
        return expanded.length > 0 ? expanded : baseFolders;
    }, [baseFolders, folderKeys, mergedSettings.showChildFolders]);
    const activeFolderSignature = activeFolders.join('\n');

    // Selection is scoped to the set of visible folders.
    useEffect(() => {
        setSelectedImages([]);
        setSelectionAnchor(undefined);
    }, [activeFolderSignature]);

    const isAssetTrashed = useCallback((url: string) => !!assetTags?.[url]?.trash, [assetTags]);
    const isAssetFavorite = useCallback((url: string) => !!assetTags?.[url]?.favorite, [assetTags]);

    const toggleAssetTag = useCallback((url: string, tag: 'trash' | 'favorite') => {
        const active = !!assetTags?.[url]?.[tag];
        setAssetTags((previous) => {
            const next = { ...(previous ?? {}) };
            const entry = { ...(next[url] ?? {}) };
            if (active) {
                delete entry[tag];
            } else {
                entry[tag] = true;
            }
            if (entry.trash || entry.favorite) {
                next[url] = entry;
            } else {
                delete next[url];
            }
            return next;
        });
        return !active;
    }, [assetTags, setAssetTags]);

    const toggleAssetTagForUrls = useCallback((urls: string[], tag: 'trash' | 'favorite') => {
        const unique = Array.from(new Set(urls));
        if (unique.length === 0) return false;
        const shouldSet = !unique.every((url) => !!assetTags?.[url]?.[tag]);
        setAssetTags((previous) => {
            const next = { ...(previous ?? {}) };
            for (const url of unique) {
                const entry = { ...(next[url] ?? {}) };
                if (shouldSet) {
                    entry[tag] = true;
                } else {
                    delete entry[tag];
                }
                if (entry.trash || entry.favorite) {
                    next[url] = entry;
                } else {
                    delete next[url];
                }
            }
            return next;
        });
        return shouldSet;
    }, [assetTags, setAssetTags]);

    const imagesDetailsList = useMemo(() => {
        const list: FileDetails[] = [];
        const seen = new Set<string>();
        for (const folderKey of activeFolders) {
            const folder = data?.folders?.[folderKey];
            if (!folder) continue;
            for (const item of Object.values(folder)) {
                if (!item || !item.url || seen.has(item.url)) continue;
                seen.add(item.url);
                list.push(item.folderKey === folderKey ? item : { ...item, folderKey });
            }
        }
        let filtered = list;
        if (searchFileName && searchFileName.trim() !== "") {
            const searchTerm = searchFileName.toLowerCase();
            filtered = filtered.filter(imageInfo => imageInfo.name.toLowerCase().includes(searchTerm));
        }
        if (assetFilter === 'favorite') {
            filtered = filtered.filter(imageInfo => !!assetTags?.[imageInfo.url]?.favorite);
        } else if (assetFilter === 'trash') {
            filtered = filtered.filter(imageInfo => !!assetTags?.[imageInfo.url]?.trash);
        }
        switch (sortMethod) {
            case 'Name ↑':
                return filtered.sort((a, b) => a.name.localeCompare(b.name));
            case 'Name ↓':
                return filtered.sort((a, b) => b.name.localeCompare(a.name));
            case 'Date ↓':
                return filtered.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
            case 'Date ↑':
            default:
                return filtered.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        }
    }, [activeFolders, data, sortMethod, searchFileName, assetFilter, assetTags]);

    const pageMode: PageMode = mergedSettings.pageMode ?? 'endless';
    const pageCount = pageMode === 'endless'
        ? 1
        : Math.max(1, Math.ceil(imagesDetailsList.length / pageMode));

    useEffect(() => {
        setPageIndex(0);
    }, [activeFolderSignature, currentFolder, searchFileName, sortMethod, pageMode, assetFilter]);

    useEffect(() => {
        setPageIndex((index) => Math.min(index, pageCount - 1));
    }, [pageCount]);

    const selectableImages = useMemo(
        () => imagesDetailsList.filter(image => image.type !== 'divider' && image.type !== 'empty-space'),
        [imagesDetailsList]
    );

    const selectedSet = useMemo(() => new Set(selectedImages), [selectedImages]);

    const imagesUrlsLists = useMemo(
        () => selectableImages.map(image => assetUrl(image)),
        [selectableImages]
    );

    const imagesAutoCompleteNames = useMemo<NonNullable<AutoCompleteProps['options']>>(() => {
        const filtered = [...selectableImages].filter(image => typeof image.name === 'string');
        if (sortMethod === 'Name ↑') {
            filtered.sort((a, b) => (a.name as string).localeCompare(b.name as string));
        } else if (sortMethod === 'Name ↓') {
            filtered.sort((a, b) => (b.name as string).localeCompare(a.name as string));
        } else if (sortMethod === 'Date ↓') {
            filtered.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        } else if (sortMethod === 'Date ↑') {
            filtered.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        }
        return filtered.map(image => ({ value: image.name as string, label: image.name as string }));
    }, [selectableImages, sortMethod]);

    // Drop stale selections when files disappear because of external changes.
    useEffect(() => {
        if (selectedImages.length === 0) return;
        const alive = new Set(selectableImages.map(image => image.url));
        const next = selectedImages.filter(url => alive.has(url));
        if (next.length !== selectedImages.length) {
            setSelectedImages(next);
            if (anchorRef.current && !alive.has(anchorRef.current)) {
                setSelectionAnchor(undefined);
            }
        }
    }, [selectableImages, selectedImages]);

    const selectRange = useCallback((url: string) => {
        const urls = selectableImages.map(image => image.url);
        const anchor = anchorRef.current ?? url;
        const from = urls.indexOf(anchor);
        const to = urls.indexOf(url);
        if (from < 0 || to < 0) {
            setSelectedImages([url]);
            if (!anchorRef.current) setSelectionAnchor(url);
            return;
        }
        const [lo, hi] = from <= to ? [from, to] : [to, from];
        setSelectedImages(urls.slice(lo, hi + 1));
        if (!anchorRef.current) setSelectionAnchor(url);
    }, [selectableImages]);

    const selectImage = useCallback((url: string, modifiers: SelectionModifiers = {}) => {
        if (modifiers.shift) {
            selectRange(url);
            return;
        }
        if (modifiers.ctrl || modifiers.meta) {
            setSelectedImages((previous) => (
                previous.includes(url)
                    ? previous.filter(selected => selected !== url)
                    : [...previous, url]
            ));
            setSelectionAnchor(url);
            return;
        }
        // Plain click: keep a multi-selection when clicking inside it, otherwise
        // select just this asset. The preview still opens on a plain click.
        setSelectedImages((previous) => (previous.includes(url) ? previous : [url]));
        setSelectionAnchor(url);
    }, [selectRange]);

    const selectAllVisible = useCallback(() => {
        setSelectedImages(selectableImages.map(image => image.url));
    }, [selectableImages]);

    const clearSelection = useCallback(() => {
        setSelectedImages([]);
        setSelectionAnchor(undefined);
    }, []);

    const removeAssets = useCallback((urls: string[]) => {
        if (urls.length === 0) return;
        const removed = new Set(urls);
        mutate((oldData: FilesTree | undefined) => {
            if (!oldData || !oldData.folders) return oldData;
            const folders: Record<string, any> = { ...oldData.folders };
            let changed = false;
            for (const folderName of Object.keys(folders)) {
                const folder = folders[folderName];
                if (!folder) continue;
                const folderCopy = { ...folder };
                let folderChanged = false;
                for (const filename of Object.keys(folderCopy)) {
                    if (removed.has(folderCopy[filename]?.url)) {
                        delete folderCopy[filename];
                        folderChanged = true;
                    }
                }
                if (folderChanged) {
                    changed = true;
                    if (Object.keys(folderCopy).length === 0) {
                        delete folders[folderName];
                    } else {
                        folders[folderName] = folderCopy;
                    }
                }
            }
            return changed ? { ...oldData, folders } : oldData;
        });
        setSelectedImages(previous => previous.filter(url => !removed.has(url)));
        if (anchorRef.current && removed.has(anchorRef.current)) {
            setSelectionAnchor(undefined);
        }
        setAssetTags((previous) => {
            if (!previous) return {};
            const next = { ...previous };
            let changed = false;
            for (const url of removed) {
                if (next[url]) {
                    delete next[url];
                    changed = true;
                }
            }
            return changed ? next : previous;
        });
    }, [mutate, setAssetTags]);

    const deleteAssets = useCallback(async (urls: string[]): Promise<DeleteResult> => {
        const result = await ComfyAppApi.deleteImages(urls);
        const requested = new Set(urls);
        const knownDeleted = (result.deleted || []).filter(url => requested.has(url));
        const deleted = knownDeleted.length > 0
            ? knownDeleted
            : (result.failed.length === 0 ? urls : []);
        if (deleted.length > 0) {
            removeAssets(deleted);
        }
        return { ...result, deleted };
    }, [removeAssets]);

    const moveAssetsToFolder = useCallback(async (draggedUrl: string, targetFolder: string): Promise<MoveAssetsResult> => {
        // Dragging a card that is part of the multi-selection moves the whole
        // selection; dragging any other card moves just that card.
        const candidates = selectedImages.includes(draggedUrl) ? selectedImages : [draggedUrl];
        const targetNames = new Set(Object.keys(data?.folders?.[targetFolder] ?? {}));
        const moves: { asset: FileDetails; source: string }[] = [];
        let skipped = 0;
        let failed = 0;
        let firstError: string | undefined;
        for (const url of candidates) {
            const asset = selectableImages.find((item) => item.url === url);
            if (!asset || !asset.folderKey || asset.folderKey === targetFolder) {
                skipped += 1;
                continue;
            }
            if (targetNames.has(asset.name)) {
                failed += 1;
                firstError = firstError ?? `"${asset.name}" already exists in the target folder`;
                continue;
            }
            moves.push({ asset, source: `${asset.folderKey}/${asset.name}` });
        }
        if (moves.length === 0) {
            return { moved: 0, skipped, failed, targetFolder, error: firstError };
        }

        const movedAssets: FileDetails[] = [];
        for (const { asset, source } of moves) {
            const result = await ComfyAppApi.moveImage(source, targetFolder);
            if (result.ok) {
                movedAssets.push(asset);
            } else {
                failed += 1;
                firstError = firstError ?? result.error;
            }
        }

        if (movedAssets.length > 0) {
            // Asset tags are keyed by URL, so carry them over to the new URLs.
            const urlMap = new Map<string, string>();
            for (const asset of movedAssets) {
                urlMap.set(asset.url, movedAssetUrl(targetFolder, asset.name));
            }
            setAssetTags((previous) => {
                const next = { ...(previous ?? {}) };
                let changed = false;
                for (const [oldUrl, newUrl] of urlMap) {
                    const tag = next[oldUrl];
                    if (!tag) continue;
                    next[newUrl] = { ...(next[newUrl] ?? {}), ...tag };
                    delete next[oldUrl];
                    changed = true;
                }
                return changed ? next : (previous ?? {});
            });
            setSelectedImages((previous) => previous.filter((url) => !urlMap.has(url)));
            setSelectionAnchor((anchor) => (anchor && urlMap.has(anchor) ? undefined : anchor));
            await runAsync();
        }

        return {
            moved: movedAssets.length,
            skipped,
            failed,
            targetFolder,
            error: firstError,
        };
    }, [data, runAsync, selectableImages, selectedImages, setAssetTags]);

    const renameAssets = useCallback(async (items: RenameAssetItem[]): Promise<RenameAssetsResult> => {
        const urlMap = new Map<string, string>();
        const nameMap = new Map<string, string>();
        const failed: { url: string; error: string }[] = [];
        let renamed = 0;

        for (const item of items) {
            const located = findAssetLocation(data?.folders, item.url);
            if (!located) {
                failed.push({ url: item.url, error: 'Asset not found' });
                continue;
            }
            if (located.asset.name === item.newName) continue;
            const result = await ComfyAppApi.renameAsset(`${located.folderKey}/${located.asset.name}`, item.newName);
            if (!result.ok) {
                failed.push({ url: item.url, error: result.error || 'Rename failed' });
                continue;
            }
            renamed += 1;
            urlMap.set(item.url, movedAssetUrl(located.folderKey, item.newName));
            nameMap.set(located.asset.name, item.newName);
        }

        if (renamed > 0) {
            // Keep local tags on the renamed asset.
            setAssetTags((previous) => {
                const next = { ...(previous ?? {}) };
                let changed = false;
                for (const [oldUrl, newUrl] of urlMap) {
                    const tag = next[oldUrl];
                    if (!tag) continue;
                    next[newUrl] = { ...(next[newUrl] ?? {}), ...tag };
                    delete next[oldUrl];
                    changed = true;
                }
                return changed ? next : (previous ?? {});
            });
            const replaceUrl = (url: string) => urlMap.get(url) ?? url;
            setSelectedImages((previous) => previous.map(replaceUrl));
            setSelectionAnchor((anchor) => (anchor ? replaceUrl(anchor) : anchor));
            setPreviewAssetUrl((url) => (url ? replaceUrl(url) : url));
            setImageInfoUrl((url) => (url ? replaceUrl(url) : url));
            setHoveredAssetUrl((url) => (url ? replaceUrl(url) : url));
            setPreviewingVideo((name) => (name && nameMap.has(name) ? nameMap.get(name)! : name));
            await runAsync();
        }

        return {
            renamed,
            failed,
            urlMap: Object.fromEntries(urlMap),
            error: failed[0]?.error,
        };
    }, [data, runAsync, setAssetTags]);

    const renameAsset = useCallback(async (url: string, newName: string) => {
        const result = await renameAssets([{ url, newName }]);
        return {
            ok: result.renamed > 0 || result.failed.length === 0,
            error: result.error,
            url: result.urlMap[url],
        };
    }, [renameAssets]);

    const saveSettings = useCallback((newSettings: SettingsState) => {
        setThemePreview(null);
        setPerfEnabled(FORCE_PERF || !!newSettings.debugPerf);
        setSettings(newSettings);
        ComfyAppApi.saveSettings(newSettings);
        syncToComfySettings(newSettings);
    }, [setSettings]);

    const setPageMode = useCallback((mode: PageMode) => {
        setPageIndex(0);
        saveSettings({ ...settingsRef.current, pageMode: mode });
    }, [saveSettings]);

    useEventListener('keydown', (event: KeyboardEvent) => {
        const target = event.target as HTMLElement | null;
        const typing = !!target?.closest('input, textarea, select, [contenteditable="true"]');
        if (mergedSettings.openGalleryShortcut && matchesShortcut(event, mergedSettings.openGalleryShortcut)) {
            try {
                event.preventDefault();
                event.stopPropagation();
                event.stopImmediatePropagation();
                document.getElementById(OPEN_BUTTON_ID)?.click();
            } catch { }
            return;
        }
        if (!open || typing) return;
        const anotherModalOpen = () => Array.from(document.querySelectorAll<HTMLElement>('.ant-modal-wrap'))
            .filter((element) => element.getAttribute('style')?.includes('display: none') !== true && getComputedStyle(element).display !== 'none')
            .length > 1;
        const previewRootOpen = () => !!document.querySelector('.ant-image-preview-root');
        // Another dialog (settings, confirmation or the metadata overlay) owns
        // the keyboard while it is open.
        const overlayOwnsKeyboard = () => anotherModalOpen() || !!document.querySelector('.gallery-info-overlay');
        if (!event.repeat && matchesShortcut(event, mergedSettings.transparencyShortcut)) {
            if (overlayOwnsKeyboard()) return;
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            const key = previewRootOpen()
                ? 'showPreviewTransparencyPattern'
                : 'showCardTransparencyPattern';
            saveSettings({
                ...settingsRef.current,
                [key]: !settingsRef.current[key],
            });
            return;
        }
        // Ctrl/Cmd+C copies a single selected image as a real clipboard image.
        // Never steal the shortcut while text is selected or an input is focused.
        if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.code === 'KeyC') {
            const textSelection = window.getSelection()?.toString() ?? '';
            if (textSelection.length > 0) return;
            if (overlayOwnsKeyboard()) return;
            const asset = selectedImages.length === 1
                ? imagesDetailsList.find((item) => item.url === selectedImages[0])
                : undefined;
            if (!asset || asset.type !== 'image') return;
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            void (async () => {
                try {
                    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
                        staticMessage.error('This browser cannot copy images to the clipboard');
                        return;
                    }
                    const response = await fetch(assetUrl(asset));
                    if (!response.ok) throw new Error(`HTTP ${response.status}`);
                    const png = await toPngBlob(await response.blob());
                    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
                    staticMessage.success('Image copied to clipboard');
                } catch (error) {
                    staticMessage.error(
                        error instanceof Error ? error.message : 'Could not copy the image',
                    );
                }
            })();
            return;
        }
        // Configurable rename shortcuts: batch rename runs first so its chord
        // does not fall through to the single-asset rename.
        if (!event.repeat && matchesShortcut(event, mergedSettings.batchRenameShortcut)) {
            if (overlayOwnsKeyboard()) return;
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            if (selectedImages.length > 0) setBatchRenameOpen(true);
            return;
        }
        if (!event.repeat && matchesShortcut(event, mergedSettings.renameShortcut)) {
            if (overlayOwnsKeyboard()) return;
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            const target = previewRootOpen()
                ? previewAssetUrl
                : (hoveredAssetUrl ?? (selectedImages.length === 1 ? selectedImages[0] : undefined));
            if (target) setRenameAssetUrl(target);
            return;
        }
        // Configurable multi-selection marks: apply the tag to every selected
        // asset. Runs before the single-asset Space/Backspace/F shortcuts so
        // Shift+Backspace and Shift+F do not fall through to them.
        const multiTrash = !event.repeat && matchesShortcut(event, mergedSettings.multiTrashShortcut);
        const multiFavorite = !event.repeat && !multiTrash && matchesShortcut(event, mergedSettings.multiFavoriteShortcut);
        if ((multiTrash || multiFavorite) && selectedImages.length > 0) {
            if (overlayOwnsKeyboard()) return;
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            toggleAssetTagForUrls(selectedImages, multiTrash ? 'trash' : 'favorite');
            return;
        }
        // Space is the preview toggle: open the card under the pointer, or
        // close the preview that is already open.
        if (!event.repeat && matchesShortcut(event, mergedSettings.previewShortcut)) {
            if (overlayOwnsKeyboard()) return;
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            if (previewRootOpen()) {
                // The close button lives in a separate operations portal, not
                // inside the preview dialog root.
                document.querySelector<HTMLElement>('.ant-image-preview-operations-wrapper .ant-image-preview-close')?.click();
            } else if (hoveredAssetUrl) {
                const hoveredItem = imagesDetailsList.find((item) => item.url === hoveredAssetUrl);
                document.getElementById(hoveredAssetUrl)?.click();
                // Mirror the preview's own navigation so media previews hide
                // the image-only zoom toolbar.
                setPreviewingVideo(
                    hoveredItem && (hoveredItem.type === 'media' || hoveredItem.type === 'audio' || hoveredItem.type === '3d')
                        ? hoveredItem.name
                        : undefined,
                );
            }
            return;
        }
        // Backspace toggles the trash mark. Inside the preview it targets the
        // previewed asset; in the grid it targets the asset under the pointer.
        // The active multi-selection is deliberately never used here.
        if (!event.repeat && matchesShortcut(event, mergedSettings.trashShortcut)) {
            if (overlayOwnsKeyboard()) return;
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            const previewOpen = previewRootOpen();
            const targetUrl = previewOpen ? previewAssetUrl : hoveredAssetUrl;
            if (!targetUrl) return;
            const result = toggleAssetTag(targetUrl, 'trash');
            if (previewOpen && result) {
                window.dispatchEvent(new CustomEvent('gallery:preview-advance'));
            }
            return;
        }
        if (!event.repeat && matchesShortcut(event, mergedSettings.favoriteShortcut)) {
            const previewOpen = previewRootOpen();
            const targetUrls = previewOpen
                ? (previewAssetUrl ? [previewAssetUrl] : [])
                : (selectedImages.length > 0
                    ? selectedImages
                    : (hoveredAssetUrl ? [hoveredAssetUrl] : []));
            if (targetUrls.length === 0) return;
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            if (targetUrls.length === 1) {
                toggleAssetTag(targetUrls[0], 'favorite');
            } else {
                toggleAssetTagForUrls(targetUrls, 'favorite');
            }
            return;
        }
        if (matchesShortcut(event, mergedSettings.selectAllShortcut)) {
            event.preventDefault();
            selectAllVisible();
            return;
        }
        if (selectedImages.length > 0 && matchesShortcut(event, mergedSettings.clearSelectionShortcut)) {
            // Image preview and nested modals own their Escape handling.
            if (document.querySelector('.ant-image-preview-root')) return;
            if (anotherModalOpen()) return;
            event.preventDefault();
            clearSelection();
            return;
        }
        if (event.code === 'Escape') {
            if (document.querySelector('.ant-image-preview-root')) return;
            if (anotherModalOpen()) return;
            setOpen(false);
            return;
        }
        if (selectedImages.length > 0 && matchesShortcut(event, mergedSettings.deleteShortcut)) {
            // A plain preview is a read-only viewer: Delete must not touch the
            // selection while it is open. Selection previews explicitly allow it.
            if (document.querySelector('.ant-image-preview-root') && previewModeRef.current !== 'selection') {
                event.preventDefault();
                return;
            }
            event.preventDefault();
            window.dispatchEvent(new CustomEvent('gallery:delete-selected'));
        }
    });

    const value = useMemo(() => ({
        currentFolder, setCurrentFolder,
        selectedFolders, setSelectedFolders,
        activeFolders,
        hasSiblingFolders,
        hasChildFolders,
        searchFileName, setSearchFileName,
        showSettings, setShowSettings,
        showRawMetadata, setShowRawMetadata,
        showPerf, setShowPerf,
        sortMethod, setSortMethod,
        imageInfoUrl, setImageInfoUrl,
        open, setOpen,
        previewingVideo, setPreviewingVideo,
        previewMode, setPreviewMode, getPreviewMode,
        previewAssetUrl, setPreviewAssetUrl,
        hoveredAssetUrl, setHoveredAssetUrl,
        assetTags: assetTags ?? {},
        isAssetTrashed, isAssetFavorite,
        toggleAssetTag, toggleAssetTagForUrls,
        assetFilter, setAssetFilter,
        size, imagesBoxSize,
        data, dataRevision, error, loading, runAsync, mutate,
        imagesDetailsList,
        selectableImages,
        imagesUrlsLists,
        imagesAutoCompleteNames,
        autoCompleteOptions,
        setAutoCompleteOptions,
        settings: mergedSettings,
        setSettings: saveSettings,
        themePreview,
        setThemePreview,
        effectiveDarkMode,
        pageMode,
        setPageMode,
        pageIndex,
        setPageIndex,
        pageCount,
        selectedImages,
        selectedSet,
        setSelectedImages,
        selectionAnchor,
        selectImage,
        selectRange,
        selectAllVisible,
        clearSelection,
        removeAssets,
        deleteAssets,
        moveAssetsToFolder,
        renameAssetUrl, setRenameAssetUrl,
        batchRenameOpen, setBatchRenameOpen,
        editAssetUrl, setEditAssetUrl,
        renameAsset, renameAssets,
        scanInfo,
        siderCollapsed,
        setSiderCollapsed,
    }), [
        currentFolder,
        selectedFolders,
        activeFolders,
        hasSiblingFolders,
        hasChildFolders,
        searchFileName,
        showSettings,
        showRawMetadata,
        showPerf,
        sortMethod,
        imageInfoUrl,
        open,
        previewingVideo,
        previewMode,
        setPreviewMode,
        getPreviewMode,
        previewAssetUrl,
        hoveredAssetUrl,
        assetTags,
        isAssetTrashed,
        isAssetFavorite,
        toggleAssetTag,
        toggleAssetTagForUrls,
        assetFilter,
        size,
        imagesBoxSize,
        data,
        dataRevision,
        error,
        loading,
        runAsync,
        mutate,
        imagesDetailsList,
        selectableImages,
        imagesUrlsLists,
        imagesAutoCompleteNames,
        autoCompleteOptions,
        mergedSettings,
        saveSettings,
        themePreview,
        effectiveDarkMode,
        pageMode,
        setPageMode,
        pageIndex,
        pageCount,
        selectedImages,
        selectedSet,
        selectionAnchor,
        selectImage,
        selectRange,
        selectAllVisible,
        clearSelection,
        removeAssets,
        deleteAssets,
        moveAssetsToFolder,
        renameAssetUrl,
        batchRenameOpen,
        editAssetUrl,
        renameAsset,
        renameAssets,
        scanInfo,
        siderCollapsed,
    ]);

    return (
        <GalleryContext.Provider value={value}>
            {children}
        </GalleryContext.Provider>
    );
}

export function useGalleryContext() {
    const ctx = useContext(GalleryContext);
    if (!ctx) throw new Error('useGalleryContext must be used within a GalleryProvider');
    return ctx;
}
