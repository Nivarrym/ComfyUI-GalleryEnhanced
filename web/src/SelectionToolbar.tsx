import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { App, Button, Tooltip } from 'antd';
import DeleteOutlined from '@ant-design/icons/lib/icons/DeleteOutlined';
import CheckSquareOutlined from '@ant-design/icons/lib/icons/CheckSquareOutlined';
import CloseOutlined from '@ant-design/icons/lib/icons/CloseOutlined';
import PlusSquareOutlined from '@ant-design/icons/lib/icons/PlusSquareOutlined';
import SwapOutlined from '@ant-design/icons/lib/icons/SwapOutlined';
import HighlightOutlined from '@ant-design/icons/lib/icons/HighlightOutlined';
import StarFilled from '@ant-design/icons/lib/icons/StarFilled';
import StarOutlined from '@ant-design/icons/lib/icons/StarOutlined';
import DeleteFilled from '@ant-design/icons/lib/icons/DeleteFilled';
import FormOutlined from '@ant-design/icons/lib/icons/FormOutlined';
import EditOutlined from '@ant-design/icons/lib/icons/EditOutlined';
import ScissorOutlined from '@ant-design/icons/lib/icons/ScissorOutlined';
import EyeOutlined from '@ant-design/icons/lib/icons/EyeOutlined';
import BgColorsOutlined from '@ant-design/icons/lib/icons/BgColorsOutlined';
import { BASE_Z_INDEX, ComfyAppApi } from './ComfyAppApi';
import { useGalleryContext } from './GalleryContext';
import { addGalleryImagesToGraph, galleryImagesFromSelection } from './GalleryGraph';
import { shortcutLabel } from './hotkeys';
import { galleryThemeClass } from './theme';
import GalleryComparison from './GalleryComparison';
import { openMaskEditor } from './GalleryMask';

/**
 * Floating selection actions: marks, rename, quick edit, editor/viewer,
 * mask, compare, batch delete, select all and clear.
 * The same delete flow is triggered by the Delete keyboard shortcut.
 */
const SelectionToolbar = ({ overlay = false }: { overlay?: boolean }) => {
    const {
        selectedImages,
        selectableImages,
        selectAllVisible,
        clearSelection,
        deleteAssets,
        settings,
        setSettings,
        effectiveDarkMode,
        setOpen,
        isAssetTrashed,
        isAssetFavorite,
        toggleAssetTagForUrls,
        setBatchRenameOpen,
        setEditAssetUrl,
    } = useGalleryContext();
    const { modal, message } = App.useApp();
    const [compareOpen, setCompareOpen] = useState(false);

    const count = selectedImages.length;
    const selectedAssets = selectedImages
        .map((url) => selectableImages.find((asset) => asset.url === url))
        .filter((asset): asset is NonNullable<typeof asset> => !!asset);
    // Only two assets of the same kind can be compared; image/video mix and
    // audio/3D pairs are not supported by the comparison stage.
    const comparableType = selectedAssets.length === 2 ? selectedAssets[0].type : undefined;
    const canCompare = selectedAssets.length === 2
        && (comparableType === 'image' || comparableType === 'media')
        && selectedAssets[1].type === comparableType;
    const comparisonAssets = canCompare ? selectedAssets : [];
    const maskAsset = selectedAssets.length === 1 && selectedAssets[0].type === 'image'
        ? selectedAssets[0]
        : null;
    const allTrashed = selectedImages.length > 0 && selectedImages.every(isAssetTrashed);
    const allFavorite = selectedImages.length > 0 && selectedImages.every(isAssetFavorite);
    const quickEditAsset = selectedAssets.length === 1 && selectedAssets[0].type === 'image'
        ? selectedAssets[0]
        : null;

    useEffect(() => {
        if (compareOpen && !canCompare) setCompareOpen(false);
    }, [canCompare, compareOpen]);

    const confirmDelete = useCallback(() => {
        if (selectedImages.length === 0) return;
        const urls = [...selectedImages];
        modal.confirm({
            zIndex: overlay ? 2147483002 : BASE_Z_INDEX + 10,
            title: `Delete ${urls.length} asset${urls.length === 1 ? '' : 's'}?`,
            content: 'This permanently removes the selected files from disk. This cannot be undone.',
            okText: `Delete (${urls.length})`,
            okType: 'danger',
            cancelText: 'Cancel',
            centered: true,
            onOk: async () => {
                const result = await deleteAssets(urls);
                if (result.deleted.length > 0) {
                    message.success(`Deleted ${result.deleted.length} asset${result.deleted.length === 1 ? '' : 's'}`);
                }
                if (result.failed.length > 0) {
                    message.error(`Failed to delete ${result.failed.length} asset${result.failed.length === 1 ? '' : 's'}: ${result.failed[0]?.error ?? 'unknown error'}`);
                }
                if (result.deleted.length === 0 && result.failed.length === 0) {
                    message.error('Nothing was deleted');
                }
            },
        });
    }, [deleteAssets, message, modal, overlay, selectedImages]);

    useEffect(() => {
        const handler = () => confirmDelete();
        window.addEventListener('gallery:delete-selected', handler);
        return () => window.removeEventListener('gallery:delete-selected', handler);
    }, [confirmDelete]);

    const addSelectedToGraph = useCallback(() => {
        const images = galleryImagesFromSelection(selectableImages, selectedImages);
        if (images.length === 0) {
            message.warning('Select at least one image, video or audio asset');
            return;
        }
        const result = addGalleryImagesToGraph(images, settings.relativePath);
        if (result.ok) {
            message.success(`Added ${result.added} asset${result.added === 1 ? '' : 's'} to the active graph`);
        } else {
            message.error(result.error || 'Could not add the images to the graph');
        }
    }, [message, selectableImages, selectedImages, settings.relativePath]);

    const editSelectedMask = useCallback(async () => {
        if (!maskAsset) return;
        const result = await openMaskEditor(maskAsset, settings.relativePath, () => setOpen(false));
        if (result.ok) {
            message.success('Mask editor opened');
        } else {
            message.error(result.error || 'Could not open the mask editor');
        }
    }, [maskAsset, message, setOpen, settings.relativePath]);

    const sendSelectedToEditor = useCallback(async () => {
        if (selectedImages.length === 0) return;
        let failed = 0;
        let firstError: string | undefined;
        for (const url of selectedImages) {
            const result = await ComfyAppApi.openAssetInEditor(url);
            if (!result.ok) {
                failed += 1;
                firstError = firstError ?? result.error;
            }
        }
        if (failed > 0) {
            message.error(firstError || `Could not open ${failed} asset(s) in the editor`);
        } else {
            message.success(`Sent ${selectedImages.length} asset${selectedImages.length === 1 ? '' : 's'} to the editor`);
        }
    }, [message, selectedImages]);

    const openSelectedExternally = useCallback(async () => {
        if (selectedImages.length === 0) return;
        let failed = 0;
        let firstError: string | undefined;
        for (const url of selectedImages) {
            const result = await ComfyAppApi.openAsset(url);
            if (!result.ok) {
                failed += 1;
                firstError = firstError ?? result.error;
            }
        }
        if (failed > 0) {
            message.error(firstError || `Could not open ${failed} asset(s)`);
        } else {
            message.success(`Opened ${selectedImages.length} asset${selectedImages.length === 1 ? '' : 's'} in the default viewer`);
        }
    }, [message, selectedImages]);

    if (count === 0) return null;

    const toolbar = (
        <div
            className={`gallery-selection-toolbar${overlay ? ` gallery-selection-toolbar-overlay ${galleryThemeClass(effectiveDarkMode)}` : ''}`}
            style={overlay ? { position: 'fixed', zIndex: 2147483000 } : undefined}
            onClick={(event) => event.stopPropagation()}
        >
            <span className="gallery-selection-count">{count} selected</span>
            <Tooltip title={`${allFavorite ? 'Remove favorite from' : 'Mark favorite'} selected (${shortcutLabel(settings.multiFavoriteShortcut)})`}>
                <Button
                    size="small"
                    className={`gallery-mark-favorite${allFavorite ? ' is-active' : ''}`}
                    icon={allFavorite ? <StarFilled /> : <StarOutlined />}
                    onClick={() => toggleAssetTagForUrls(selectedImages, 'favorite')}
                    aria-label={allFavorite ? 'Remove favorite from selected assets' : 'Mark selected assets as favorite'}
                />
            </Tooltip>
            <Tooltip title={`${allTrashed ? 'Remove trash mark from' : 'Mark as trash'} selected (${shortcutLabel(settings.multiTrashShortcut)})`}>
                <Button
                    size="small"
                    className={`gallery-mark-trash${allTrashed ? ' is-active' : ''}`}
                    icon={<DeleteFilled />}
                    onClick={() => toggleAssetTagForUrls(selectedImages, 'trash')}
                    aria-label={allTrashed ? 'Remove trash mark from selected assets' : 'Mark selected assets as trash'}
                />
            </Tooltip>
            {count < selectableImages.length && (
                <Tooltip title={`Select all visible assets (${shortcutLabel(settings.selectAllShortcut)})`}>
                    <Button size="small" icon={<CheckSquareOutlined />} onClick={selectAllVisible}>
                        Select all
                    </Button>
                </Tooltip>
            )}
            <Tooltip title="Add selected assets to the active graph">
                <Button
                    size="small"
                    icon={<PlusSquareOutlined />}
                    onClick={addSelectedToGraph}
                >
                    Add to graph
                </Button>
            </Tooltip>
            <Tooltip title="Batch rename the selected assets">
                <Button
                    size="small"
                    icon={<FormOutlined />}
                    onClick={() => setBatchRenameOpen(true)}
                >
                    Rename
                </Button>
            </Tooltip>
            <Tooltip title={quickEditAsset ? 'Quick edit: crop, rotate, flip, save as' : 'Select exactly one image to quick edit'}>
                <Button
                    size="small"
                    icon={<ScissorOutlined />}
                    disabled={!quickEditAsset}
                    onClick={() => quickEditAsset && setEditAssetUrl(quickEditAsset.url)}
                >
                    Quick edit
                </Button>
            </Tooltip>
            <Tooltip title="Send the selected assets to the external editor">
                <Button size="small" icon={<EditOutlined />} onClick={sendSelectedToEditor}>
                    Send to editor
                </Button>
            </Tooltip>
            <Tooltip title="Open the selected assets in the default viewer">
                <Button size="small" icon={<EyeOutlined />} onClick={openSelectedExternally}>
                    Open viewer
                </Button>
            </Tooltip>
            <Tooltip title={maskAsset ? 'Edit mask for the selected image' : 'Select exactly one image to edit its mask'}>
                <Button
                    size="small"
                    icon={<HighlightOutlined />}
                    disabled={!maskAsset}
                    onClick={editSelectedMask}
                >
                    Mask
                </Button>
            </Tooltip>
            <Tooltip title={canCompare ? 'Compare selected assets' : 'Select exactly two assets of the same type (images or videos) to compare'}>
                <Button
                    size="small"
                    icon={<SwapOutlined />}
                    disabled={!canCompare}
                    onClick={() => setCompareOpen(true)}
                >
                    Compare
                </Button>
            </Tooltip>
            <Tooltip title={settings.showPreviewTransparencyPattern ? 'Hide preview transparency pattern' : 'Show preview transparency pattern'}>
                <Button
                    size="small"
                    type={settings.showPreviewTransparencyPattern ? 'primary' : 'default'}
                    icon={<BgColorsOutlined />}
                    onClick={() => setSettings({
                        ...settings,
                        showPreviewTransparencyPattern: !settings.showPreviewTransparencyPattern,
                    })}
                    aria-label={settings.showPreviewTransparencyPattern ? 'Hide preview transparency pattern' : 'Show preview transparency pattern'}
                    aria-pressed={settings.showPreviewTransparencyPattern}
                />
            </Tooltip>
            <Tooltip title="Delete selected assets">
                <Button
                    size="small"
                    danger
                    type="primary"
                    icon={<DeleteOutlined />}
                    onClick={confirmDelete}
                    aria-label="Delete selected assets"
                />
            </Tooltip>
            <Tooltip title="Clear selection (Esc)">
                <Button
                    className="gallery-selection-clear"
                    size="small"
                    type="text"
                    icon={<CloseOutlined />}
                    onClick={clearSelection}
                    aria-label="Clear selection"
                />
            </Tooltip>
        </div>
    );

    return (
        <>
            {overlay ? createPortal(toolbar, document.body) : toolbar}
            {compareOpen && canCompare && (
                <GalleryComparison
                    left={comparisonAssets[0]}
                    right={comparisonAssets[1]}
                    dark={effectiveDarkMode}
                    onClose={() => setCompareOpen(false)}
                />
            )}
        </>
    );
};

export default SelectionToolbar;
