import type { SettingsState } from './GalleryContext';

/**
 * Settings mirrored into ComfyUI's own Settings dialog. They are registered as
 * an extension `settings` array under the "GalleryEnhanced" category and kept
 * in sync with the pack's user_settings.json through /Gallery/settings/patch.
 */
export interface ComfyGallerySetting {
    id: string;
    key: keyof SettingsState;
    type: 'text' | 'boolean';
    category: string[];
    name: string;
    tooltip: string;
    defaultValue: string | boolean;
}

const CATEGORY_PATHS = ['GalleryEnhanced', 'Paths'];
const CATEGORY_SHORTCUTS = ['GalleryEnhanced', 'Shortcuts'];

export const COMFY_GALLERY_SETTINGS: ComfyGallerySetting[] = [
    {
        id: 'GalleryEnhanced.Paths.ViewerPath',
        key: 'viewerPath',
        type: 'text',
        category: CATEGORY_PATHS,
        name: 'Viewer executable path',
        tooltip: 'Executable used by Open in default viewer. Leave empty to use the system default viewer.',
        defaultValue: '',
    },
    {
        id: 'GalleryEnhanced.Paths.UseSystemViewer',
        key: 'useSystemViewer',
        type: 'boolean',
        category: CATEGORY_PATHS,
        name: 'Use system default viewer',
        tooltip: 'Ignore the viewer path and open assets with the viewer associated with the file type.',
        defaultValue: true,
    },
    {
        id: 'GalleryEnhanced.Paths.EditorPath',
        key: 'externalEditor',
        type: 'text',
        category: CATEGORY_PATHS,
        name: 'Editor executable path',
        tooltip: 'Executable used by Send to editor. Leave empty to disable Send to editor unless the system default editor is enabled.',
        defaultValue: '',
    },
    {
        id: 'GalleryEnhanced.Paths.UseSystemEditor',
        key: 'useSystemEditor',
        type: 'boolean',
        category: CATEGORY_PATHS,
        name: 'Use system default editor',
        tooltip: 'Open assets with the editor associated with the file type when Send to editor is used.',
        defaultValue: false,
    },
    {
        id: 'GalleryEnhanced.Paths.VideoEditorPath',
        key: 'videoEditor',
        type: 'text',
        category: CATEGORY_PATHS,
        name: 'Video editor executable path',
        tooltip: 'Executable used by Send to editor for video files. Leave empty to use the system default editor when enabled.',
        defaultValue: '',
    },
    {
        id: 'GalleryEnhanced.Paths.UseSystemVideoEditor',
        key: 'useSystemVideoEditor',
        type: 'boolean',
        category: CATEGORY_PATHS,
        name: 'Use system default video editor',
        tooltip: 'Open video files with the editor associated with the file type when Send to editor is used.',
        defaultValue: false,
    },
    {
        id: 'GalleryEnhanced.Paths.Model3dEditorPath',
        key: 'model3dEditor',
        type: 'text',
        category: CATEGORY_PATHS,
        name: '3D editor executable path',
        tooltip: 'Executable used by Send to editor for 3D files. Leave empty to use the system default editor when enabled.',
        defaultValue: '',
    },
    {
        id: 'GalleryEnhanced.Paths.UseSystemModel3dEditor',
        key: 'useSystemModel3dEditor',
        type: 'boolean',
        category: CATEGORY_PATHS,
        name: 'Use system default 3D editor',
        tooltip: 'Open 3D files with the editor associated with the file type when Send to editor is used.',
        defaultValue: false,
    },
    {
        id: 'GalleryEnhanced.Shortcuts.OpenGallery',
        key: 'openGalleryShortcut',
        type: 'text',
        category: CATEGORY_SHORTCUTS,
        name: 'Open gallery',
        tooltip: 'Shortcut that opens the gallery from anywhere, e.g. Ctrl+KeyG.',
        defaultValue: 'Ctrl+KeyG',
    },
    {
        id: 'GalleryEnhanced.Shortcuts.Rename',
        key: 'renameShortcut',
        type: 'text',
        category: CATEGORY_SHORTCUTS,
        name: 'Rename asset',
        tooltip: 'Rename the previewed, hovered or single selected asset, e.g. F2.',
        defaultValue: 'F2',
    },
    {
        id: 'GalleryEnhanced.Shortcuts.BatchRename',
        key: 'batchRenameShortcut',
        type: 'text',
        category: CATEGORY_SHORTCUTS,
        name: 'Batch rename selected',
        tooltip: 'Open the batch rename dialog for the selection, e.g. Shift+F2.',
        defaultValue: 'Shift+F2',
    },
    {
        id: 'GalleryEnhanced.Shortcuts.Trash',
        key: 'trashShortcut',
        type: 'text',
        category: CATEGORY_SHORTCUTS,
        name: 'Toggle trash mark',
        tooltip: 'Toggle the trash mark for the previewed asset or the card under the pointer.',
        defaultValue: 'Backspace',
    },
    {
        id: 'GalleryEnhanced.Shortcuts.Favorite',
        key: 'favoriteShortcut',
        type: 'text',
        category: CATEGORY_SHORTCUTS,
        name: 'Toggle favorite mark',
        tooltip: 'Toggle the favorite mark for the previewed asset or the selection.',
        defaultValue: 'KeyF',
    },
    {
        id: 'GalleryEnhanced.Shortcuts.Preview',
        key: 'previewShortcut',
        type: 'text',
        category: CATEGORY_SHORTCUTS,
        name: 'Open/close preview',
        tooltip: 'Open the preview of the card under the pointer or close the preview.',
        defaultValue: 'Space',
    },
    {
        id: 'GalleryEnhanced.Shortcuts.MultiTrash',
        key: 'multiTrashShortcut',
        type: 'text',
        category: CATEGORY_SHORTCUTS,
        name: 'Mark selected as trash',
        tooltip: 'Apply the trash mark to every selected asset.',
        defaultValue: 'Shift+Backspace',
    },
    {
        id: 'GalleryEnhanced.Shortcuts.MultiFavorite',
        key: 'multiFavoriteShortcut',
        type: 'text',
        category: CATEGORY_SHORTCUTS,
        name: 'Mark selected as favorite',
        tooltip: 'Apply the favorite mark to every selected asset.',
        defaultValue: 'Shift+KeyF',
    },
    {
        id: 'GalleryEnhanced.Shortcuts.SelectAll',
        key: 'selectAllShortcut',
        type: 'text',
        category: CATEGORY_SHORTCUTS,
        name: 'Select all',
        tooltip: 'Select every visible asset.',
        defaultValue: 'Ctrl+KeyA',
    },
    {
        id: 'GalleryEnhanced.Shortcuts.Delete',
        key: 'deleteShortcut',
        type: 'text',
        category: CATEGORY_SHORTCUTS,
        name: 'Delete selected',
        tooltip: 'Delete the selected assets after confirmation.',
        defaultValue: 'Delete',
    },
    {
        id: 'GalleryEnhanced.Shortcuts.ClearSelection',
        key: 'clearSelectionShortcut',
        type: 'text',
        category: CATEGORY_SHORTCUTS,
        name: 'Clear selection',
        tooltip: 'Clear the current selection.',
        defaultValue: 'Escape',
    },
    {
        id: 'GalleryEnhanced.Shortcuts.Save',
        key: 'saveShortcut',
        type: 'text',
        category: CATEGORY_SHORTCUTS,
        name: 'Quick edit: save',
        tooltip: 'Save the edited image in place from the Quick edit dialog.',
        defaultValue: 'Ctrl+KeyS',
    },
    {
        id: 'GalleryEnhanced.Shortcuts.SaveAs',
        key: 'saveAsShortcut',
        type: 'text',
        category: CATEGORY_SHORTCUTS,
        name: 'Quick edit: save as',
        tooltip: 'Open the Save as field in the Quick edit dialog.',
        defaultValue: 'Ctrl+Shift+KeyS',
    },
    {
        id: 'GalleryEnhanced.Shortcuts.Transparency',
        key: 'transparencyShortcut',
        type: 'text',
        category: CATEGORY_SHORTCUTS,
        name: 'Toggle transparency pattern',
        tooltip: 'Toggle the card pattern in the grid, or the preview pattern while the preview is open.',
        defaultValue: 'KeyT',
    },
];

export function buildComfyGallerySettings(
    onChange: (patch: Partial<SettingsState>) => void,
): Array<Record<string, unknown>> {
    return COMFY_GALLERY_SETTINGS.map(({ key, ...definition }) => ({
        ...definition,
        onChange: (value: string | boolean, oldValue?: string | boolean) => {
            // addSetting() fires onChange with no old value while registering;
            // ignore those calls so defaults never overwrite saved settings.
            if (oldValue === undefined) return;
            onChange({ [key]: value } as Partial<SettingsState>);
        },
    }));
}

/** Push the pack's current values into ComfyUI's settings store. */
export function syncToComfySettings(values: SettingsState): void {
    const ui = (window as unknown as {
        app?: {
            ui?: {
                settings?: {
                    getSettingValue: (id: string) => unknown;
                    setSettingValue: (id: string, value: unknown) => void;
                };
            };
        };
    }).app?.ui?.settings;
    if (!ui?.getSettingValue || !ui?.setSettingValue) return;
    for (const definition of COMFY_GALLERY_SETTINGS) {
        const value = values[definition.key];
        if (value === undefined || value === null) continue;
        try {
            if (ui.getSettingValue(definition.id) !== value) {
                ui.setSettingValue(definition.id, value);
            }
        } catch {
            // The ComfyUI setting is not registered yet; the next sync retries.
        }
    }
}
