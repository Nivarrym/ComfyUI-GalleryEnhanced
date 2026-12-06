import React, { useEffect, useLayoutEffect, useMemo, useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Image, Spin, Button, AutoComplete } from 'antd';
import AimOutlined from '@ant-design/icons/lib/icons/AimOutlined';
import ReloadOutlined from '@ant-design/icons/lib/icons/ReloadOutlined';
import ColumnWidthOutlined from '@ant-design/icons/lib/icons/ColumnWidthOutlined';
import ColumnHeightOutlined from '@ant-design/icons/lib/icons/ColumnHeightOutlined';
import CompressOutlined from '@ant-design/icons/lib/icons/CompressOutlined';
import { useGalleryContext } from './GalleryContext';
import { MetadataView } from './MetadataView';
import type { FileDetails } from './types';
import { ModelViewer } from './ModelViewer';
import { assetUrl } from './assetUrls';
import { useBoxSelection } from './useBoxSelection';
import SelectionToolbar from './SelectionToolbar';
import GalleryGridBody from './GalleryGridBody';
import { BASE_Z_INDEX, ComfyAppApi } from './ComfyAppApi';
import { galleryThemeClass } from './theme';

const PREVIEW_ZOOM_MIN = 5;
const PREVIEW_ZOOM_MAX = 1600;
/** Percentage points per 100 px of wheel delta (one usual mouse notch). */
const PREVIEW_WHEEL_ZOOM_STEP = 10;
const PREVIEW_WHEEL_SHIFT_MULTIPLIER = 3;
const PREVIEW_ZOOM_PRESETS = [
    ...Array.from({ length: 16 }, (_, index) => 25 * (index + 1)),
    500, 600, 800, 1000,
];

const clampPreviewZoom = (value: number) =>
    Math.max(PREVIEW_ZOOM_MIN, Math.min(PREVIEW_ZOOM_MAX, Math.round(value * 10) / 10));

const previewPanLimits = (image: HTMLImageElement, zoom: number) => {
    const displayWidth = image.offsetWidth * (zoom / 100);
    const displayHeight = image.offsetHeight * (zoom / 100);
    const availableWidth = Math.max(1, window.innerWidth - 64);
    const availableHeight = Math.max(1, window.innerHeight - 160);
    // Allow some overscroll past the normal containment edge, but always keep
    // a small piece of the image on screen so it cannot be lost.
    const overscrollX = availableWidth * 0.25;
    const overscrollY = availableHeight * 0.25;
    const keepVisible = 80;
    const limitX = (displayWidth + availableWidth) / 2 - Math.min(displayWidth, keepVisible);
    const limitY = (displayHeight + availableHeight) / 2 - Math.min(displayHeight, keepVisible);
    return {
        maxX: Math.max(0, Math.min(
            Math.abs(displayWidth - availableWidth) / 2 + overscrollX,
            limitX,
        )),
        maxY: Math.max(0, Math.min(
            Math.abs(displayHeight - availableHeight) / 2 + overscrollY,
            limitY,
        )),
    };
};

const GalleryImageGrid = () => {
    const {
        data,
        currentFolder,
        activeFolders,
        settings,
        loading,
        imageInfoUrl,
        setImageInfoUrl,
        setRenameAssetUrl,
        previewingVideo,
        setPreviewingVideo,
        previewMode,
        setPreviewMode,
        getPreviewMode,
        selectImage,
        showRawMetadata,
        setShowRawMetadata,
        imagesDetailsList,
        imagesUrlsLists,
        selectableImages,
        selectedImages,
        setSelectedImages,
        clearSelection,
        previewAssetUrl,
        setPreviewAssetUrl,
        isAssetTrashed,
    } = useGalleryContext();
    const containerRef = useRef<HTMLDivElement>(null);
    const [previewOpen, setPreviewOpen] = useState(false);
    const [previewCurrent, setPreviewCurrent] = useState<number | undefined>(undefined);
    const [previewZoom, setPreviewZoom] = useState(100);
    const previewZoomRef = useRef(100);
    const [previewZoomInput, setPreviewZoomInput] = useState('100%');
    const [previewZoomOffset, setPreviewZoomOffset] = useState({ x: 0, y: 0 });
    const previewZoomOffsetRef = useRef({ x: 0, y: 0 });
    const previewPanMovedRef = useRef(false);

    const applyPreviewZoomOffset = useCallback((offset: { x: number; y: number }) => {
        previewZoomOffsetRef.current = offset;
        setPreviewZoomOffset(offset);
    }, []);
    const [previewInfo, setPreviewInfo] = useState<{
        resolution?: string;
        size?: string;
        date?: string;
    }>({});
    const selectableImagesRef = useRef(selectableImages);
    selectableImagesRef.current = selectableImages;

    // Preview header metadata: resolution, file size and creation date.
    useEffect(() => {
        let alive = true;
        setPreviewInfo({});
        if (!previewAssetUrl) return;
        const asset = selectableImagesRef.current.find((item) => item.url === previewAssetUrl);
        if (!asset) return;
        const fileinfo = asset.metadata?.fileinfo;
        setPreviewInfo({
            resolution: fileinfo?.resolution,
            size: fileinfo?.size,
            date: asset.date,
        });
        const probe = new window.Image();
        probe.onload = () => {
            if (alive) {
                setPreviewInfo((previous) => ({
                    ...previous,
                    resolution: `${probe.naturalWidth}×${probe.naturalHeight}`,
                }));
            }
        };
        probe.src = assetUrl(asset);
        if (!fileinfo) {
            ComfyAppApi.fetchMetadata(asset.url)
                .then((metadata: { fileinfo?: { resolution?: string; size?: string; date?: string } }) => {
                    if (!alive) return;
                    const fetched = metadata?.fileinfo;
                    if (!fetched) return;
                    setPreviewInfo((previous) => ({
                        ...previous,
                        resolution: fetched.resolution ?? previous.resolution,
                        size: fetched.size ?? previous.size,
                        date: previous.date ?? fetched.date,
                    }));
                })
                .catch(() => { });
        }
        return () => { alive = false; };
    }, [previewAssetUrl]);
    const previewMetaText = [previewInfo.resolution, previewInfo.size, previewInfo.date]
        .filter(Boolean)
        .join(' · ');

    const handleInfoClick = useCallback((image: FileDetails) => {
        setPreviewMode('plain');
        if (image.type === 'media' || image.type === 'audio' || image.type === '3d') {
            setPreviewingVideo(image.name);
        } else {
            setPreviewingVideo(undefined);
        }
        setImageInfoUrl(image.url);
    }, [setImageInfoUrl, setPreviewMode, setPreviewingVideo]);

    const handleVideoClick = useCallback((imageName: string | undefined) => {
        setPreviewMode('plain');
        setPreviewingVideo(imageName);
    }, [setPreviewMode, setPreviewingVideo]);

    const { marquee, onPointerDown } = useBoxSelection({
        containerRef,
        selected: selectedImages,
        onChange: setSelectedImages,
        onClear: clearSelection,
        enabled: !previewingVideo,
    });

    // Memoized previewable images for InfoView navigation and rendering
    const previewableImages = useMemo(() =>
        imagesDetailsList.filter(img => img.type === "image" || img.type === "media" || img.type === "audio" || img.type === "3d"),
        [imagesDetailsList]
    );
    // The info view is looked up in the folder tree, not in the filtered grid,
    // so changing the search/filter does not close an open metadata view.
    const infoImage = useMemo(() => {
        if (!imageInfoUrl) return undefined;
        for (const folderKey of activeFolders) {
            const folder = data?.folders?.[folderKey];
            if (!folder) continue;
            const found = Object.values(folder).find((item) => item.url === imageInfoUrl);
            if (found) return { ...found, folderKey };
        }
        return undefined;
    }, [activeFolders, data, imageInfoUrl]);

    const closeInfo = useCallback(() => {
        setImageInfoUrl(undefined);
        setPreviewingVideo(undefined);
        setPreviewMode(null);
    }, [setImageInfoUrl, setPreviewingVideo, setPreviewMode]);

    const stopPropagation = useCallback((e: React.SyntheticEvent) => {
        e.stopPropagation();
        e.nativeEvent.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
    }, []);

    const closePreview = useCallback(() => {
        document.querySelector<HTMLElement>(
            '.ant-image-preview-operations-wrapper .ant-image-preview-close',
        )?.click();
    }, []);

    useEffect(() => {
        if (!previewOpen) {
            previewZoomRef.current = 100;
            setPreviewZoom(100);
            applyPreviewZoomOffset({ x: 0, y: 0 });
        }
    }, [applyPreviewZoomOffset, previewOpen]);

    useEffect(() => {
        applyPreviewZoomOffset({ x: 0, y: 0 });
    }, [applyPreviewZoomOffset, previewAssetUrl]);

    const changePreviewZoom = useCallback((
        value: number | null,
        anchor?: { x: number; y: number },
    ) => {
        if (value === null || Number.isNaN(value)) return;
        const current = previewZoomRef.current;
        const next = clampPreviewZoom(value);
        const previous = previewZoomOffsetRef.current;
        const raw = anchor && current > 0
            ? {
                x: anchor.x - (anchor.x - previous.x) * (next / current),
                y: anchor.y - (anchor.y - previous.y) * (next / current),
            }
            : { x: 0, y: 0 };
        const image = document.querySelector<HTMLImageElement>(
            '.ant-image-preview-root .gallery-preview-image-shell .ant-image-preview-img',
        );
        if (image) {
            const { maxX, maxY } = previewPanLimits(image, next);
            applyPreviewZoomOffset({
                x: Math.max(-maxX, Math.min(maxX, raw.x)),
                y: Math.max(-maxY, Math.min(maxY, raw.y)),
            });
        } else {
            applyPreviewZoomOffset(raw);
        }
        previewZoomRef.current = next;
        setPreviewZoom(next);
    }, [applyPreviewZoomOffset]);

    const startPreviewPan = useCallback((event: React.MouseEvent<HTMLImageElement>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        const startX = event.clientX;
        const startY = event.clientY;
        const startOffset = previewZoomOffsetRef.current;
        const image = event.currentTarget;
        const zoom = previewZoomRef.current;
        const baseTransform = image.dataset.galleryBaseTransform ?? '';
        let currentOffset = startOffset;
        let frame = 0;
        const paint = () => {
            frame = 0;
            image.style.transform = `${baseTransform}translate(${currentOffset.x}px, ${currentOffset.y}px) scale(${zoom / 100})`;
        };
        previewPanMovedRef.current = false;
        image.style.willChange = 'transform';
        const onMove = (moveEvent: MouseEvent) => {
            const dx = moveEvent.clientX - startX;
            const dy = moveEvent.clientY - startY;
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) previewPanMovedRef.current = true;
            const { maxX, maxY } = previewPanLimits(image, zoom);
            currentOffset = {
                x: Math.max(-maxX, Math.min(maxX, startOffset.x + dx)),
                y: Math.max(-maxY, Math.min(maxY, startOffset.y + dy)),
            };
            if (!frame) frame = window.requestAnimationFrame(paint);
        };
        const onUp = () => {
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
            if (frame) {
                window.cancelAnimationFrame(frame);
                paint();
            }
            image.style.willChange = '';
            applyPreviewZoomOffset(currentOffset);
            window.setTimeout(() => { previewPanMovedRef.current = false; }, 100);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
    }, [applyPreviewZoomOffset]);

    useEffect(() => {
        setPreviewZoomInput(`${previewZoom}%`);
    }, [previewZoom]);

    const applyPreviewZoomInput = useCallback(() => {
        const parsed = Number.parseFloat(previewZoomInput.replace(/[^0-9.]/g, ''));
        if (Number.isFinite(parsed)) {
            changePreviewZoom(parsed);
        } else {
            setPreviewZoomInput(`${previewZoom}%`);
        }
    }, [changePreviewZoom, previewZoom, previewZoomInput]);

    const fitPreviewImage = useCallback((mode: 'width' | 'height') => {
        const image = document.querySelector<HTMLImageElement>(
            '.ant-image-preview-root .gallery-preview-image-shell .ant-image-preview-img',
        );
        if (!image || image.offsetWidth <= 0 || image.offsetHeight <= 0) return;
        // Leave room for the preview header, the zoom panel and the close button.
        const availableWidth = Math.max(1, window.innerWidth - 64);
        const availableHeight = Math.max(1, window.innerHeight - 160);
        const target = mode === 'width'
            ? (availableWidth / image.offsetWidth) * 100
            : (availableHeight / image.offsetHeight) * 100;
        changePreviewZoom(target);
    }, [changePreviewZoom]);

    const fitPreviewDefault = useCallback(() => {
        const image = document.querySelector<HTMLImageElement>(
            '.ant-image-preview-root .gallery-preview-image-shell .ant-image-preview-img',
        );
        if (!image || image.offsetWidth <= 0 || image.offsetHeight <= 0) return;
        const naturalWidth = image.naturalWidth || image.offsetWidth;
        const naturalHeight = image.naturalHeight || image.offsetHeight;
        const availableWidth = Math.max(1, window.innerWidth - 64);
        const availableHeight = Math.max(1, window.innerHeight - 160);
        const containScale = Math.min(
            availableWidth / naturalWidth,
            availableHeight / naturalHeight,
        );
        // Large images shrink to fit; small images keep their native pixels.
        // Only a tiny image (under 100 px on either side) is gently enlarged.
        let targetWidth = naturalWidth;
        let targetHeight = naturalHeight;
        if (containScale < 1) {
            targetWidth *= containScale;
            targetHeight *= containScale;
        } else if (Math.min(naturalWidth, naturalHeight) < 100) {
            const upscale = 100 / Math.min(naturalWidth, naturalHeight);
            targetWidth *= upscale;
            targetHeight *= upscale;
        }
        const target = Math.min(
            targetWidth / image.offsetWidth,
            targetHeight / image.offsetHeight,
        ) * 100;
        changePreviewZoom(target);
    }, [changePreviewZoom]);

    // Wheel zoom listens on the whole preview overlay, so it also works when
    // the pointer is over the backdrop or a transparent pixel of the image.
    useEffect(() => {
        if (!previewOpen) return;
        const onWheel = (event: WheelEvent) => {
            const origin = event.target as HTMLElement | null;
            if (!origin?.closest('.ant-image-preview-root')) return;
            if (origin.closest('.gallery-preview-zoom-panel')) return;
            const image = document.querySelector<HTMLImageElement>(
                '.ant-image-preview-root .gallery-preview-image-shell .ant-image-preview-img',
            );
            if (!image) return;
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            const rect = image.getBoundingClientRect();
            let anchor: { x: number; y: number } | undefined;
            if (event.ctrlKey && rect.width > 0 && rect.height > 0) {
                const halfWidth = image.offsetWidth / 2;
                const halfHeight = image.offsetHeight / 2;
                anchor = {
                    x: Math.max(-halfWidth, Math.min(halfWidth,
                        ((event.clientX - rect.left) / rect.width) * image.offsetWidth - halfWidth)),
                    y: Math.max(-halfHeight, Math.min(halfHeight,
                        ((event.clientY - rect.top) / rect.height) * image.offsetHeight - halfHeight)),
                };
            }
            const deltaPixels = event.deltaY
                * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1);
            const step = PREVIEW_WHEEL_ZOOM_STEP
                * (event.shiftKey ? PREVIEW_WHEEL_SHIFT_MULTIPLIER : 1);
            changePreviewZoom(
                previewZoomRef.current - (deltaPixels / 100) * step,
                anchor,
            );
        };
        window.addEventListener('wheel', onWheel, { capture: true, passive: false });
        return () => window.removeEventListener('wheel', onWheel, { capture: true });
    }, [changePreviewZoom, previewOpen]);

    // With the transparency pattern hidden, a click on a fully transparent
    // pixel of the preview image behaves like clicking the backdrop and closes
    // the preview. Opaque pixels keep the normal preview behavior.
    const handlePreviewImageClick = useCallback((event: React.MouseEvent<HTMLImageElement>) => {
        if (previewPanMovedRef.current) return;
        if (settings.showPreviewTransparencyPattern) return;
        const target = event.currentTarget;
        if (!target.naturalWidth || !target.naturalHeight) return;
        const rect = target.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const x = Math.floor(((event.clientX - rect.left) / rect.width) * target.naturalWidth);
        const y = Math.floor(((event.clientY - rect.top) / rect.height) * target.naturalHeight);
        if (x < 0 || y < 0 || x >= target.naturalWidth || y >= target.naturalHeight) return;
        const canvas = document.createElement('canvas');
        canvas.width = 1;
        canvas.height = 1;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return;
        context.drawImage(target, x, y, 1, 1, 0, 0, 1, 1);
        const alpha = context.getImageData(0, 0, 1, 1).data[3];
        if (alpha < 16) closePreview();
    }, [closePreview, settings.showPreviewTransparencyPattern]);

    const customImageRender = useCallback((originalNode: React.ReactElement, info: { current: number }) => {
        const image = previewableImages[info.current];
        if (!image) return originalNode;
        if (image.type === 'image') {
            const showPattern = settings.showPreviewTransparencyPattern;
            const baseStyle = (originalNode.props as { style?: React.CSSProperties }).style ?? {};
            const baseTransform = baseStyle.transform ? `${baseStyle.transform} ` : '';
            const previewNode = React.cloneElement(
                originalNode as React.ReactElement<{
                    style?: React.CSSProperties;
                    onClick?: React.MouseEventHandler<HTMLImageElement>;
                    onDoubleClick?: React.MouseEventHandler<HTMLImageElement>;
                    onMouseDown?: React.MouseEventHandler<HTMLImageElement>;
                    'data-gallery-base-transform'?: string;
                }>,
                {
                    ...(showPattern ? {} : { onClick: handlePreviewImageClick }),
                    onMouseDown: startPreviewPan,
                    'data-gallery-base-transform': baseTransform,
                    onDoubleClick: (event: React.MouseEvent<HTMLImageElement>) => {
                        event.preventDefault();
                        event.stopPropagation();
                        changePreviewZoom(previewZoom === 100 ? 200 : 100);
                    },
                    style: {
                        ...baseStyle,
                        transform: `${baseTransform}${
                            previewZoomOffset.x || previewZoomOffset.y
                                ? `translate(${previewZoomOffset.x}px, ${previewZoomOffset.y}px) `
                                : ''
                        }scale(${previewZoom / 100})`,
                    },
                },
            );
            return (
                <div className={`gallery-preview-image-shell ${galleryThemeClass(settings.darkMode)}${showPattern ? ` gallery-pattern-${settings.transparencyPattern}` : ''}`}>
                    <div className="gallery-preview-header">
                        <div
                            className="gallery-preview-filename"
                            title={`${image.name} — double-click to rename`}
                            onDoubleClick={(event) => {
                                event.stopPropagation();
                                event.preventDefault();
                                setRenameAssetUrl(image.url);
                            }}
                        >
                            {image.name}
                        </div>
                        {previewMetaText && (
                            <div className="gallery-preview-meta">{previewMetaText}</div>
                        )}
                    </div>
                    {previewNode}
                </div>
            );
        }
        if (image.type === 'audio') {
            return (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', pointerEvents: 'none' }}>
                    <h2 style={{ color: 'white', marginBottom: '24px', maxWidth: '80%', textAlign: 'center', wordWrap: 'break-word' }}>
                        {image.name}
                    </h2>
                    <audio
                        key={image.name}
                        style={{ maxWidth: "-webkit-fill-available", width: "80%", pointerEvents: 'auto' }}
                        src={assetUrl(image)}
                        autoPlay={true}
                        controls={true}
                        preload="none"
                        ref={el => {
                            if (el && !settings.autoPlayVideos) {
                                el.pause(); el.currentTime = 0;
                            }
                        }}
                    />
                </div>
            );
        }
        if (image.type === '3d') {
            return (
                <div
                    style={{ width: '80vw', maxWidth: 1000, height: '70vh', cursor: 'grab' }}
                    onMouseDown={stopPropagation}
                    onTouchStart={stopPropagation}
                >
                    <ModelViewer url={assetUrl(image)} type={image.name.split('.').pop()?.toLowerCase() || ''} />
                </div>
            );
        }
        if (image.type === 'media') {
            return (
                <video
                    key={image.name}
                    style={{
                        maxWidth: "fit-content", width: "80%",
                        maxHeight: "fit-content", height: "80%"
                    }}
                    src={assetUrl(image)}
                    autoPlay={true}
                    controls={true}
                    preload="none"
                    ref={el => {
                        if (el && !settings.autoPlayVideos) {
                            el.pause(); el.currentTime = 0;
                        }
                    }}
                />
            );
        }
        return originalNode;
    }, [previewableImages, previewMetaText, previewZoom, previewZoomOffset, changePreviewZoom, startPreviewPan, settings.autoPlayVideos, settings.showPreviewTransparencyPattern, settings.transparencyPattern, handlePreviewImageClick, stopPropagation, setRenameAssetUrl]);

    const imageOnChange = useCallback((current: number) => {
        const image = previewableImages[current];
        setPreviewCurrent(current);
        if (!image) return;
        setPreviewAssetUrl(image.url);
        if (getPreviewMode() === 'selection') {
            // The image currently being viewed is the one Delete must target.
            selectImage(image.url, {});
        }
        if (image.type === 'media' || image.type === 'audio' || image.type === '3d') {
            setPreviewingVideo(image.name);
        } else {
            setPreviewingVideo(undefined);
        }
    }, [getPreviewMode, previewMode, previewableImages, selectImage, setPreviewAssetUrl, setPreviewingVideo]);

    const imageAfterOpenChange = useCallback((open: boolean) => {
        setPreviewOpen(open);
        if (!open) {
            setPreviewingVideo(undefined);
            setPreviewMode(null);
            setPreviewAssetUrl(undefined);
            setPreviewCurrent(undefined);
        }
    }, [setPreviewAssetUrl, setPreviewingVideo, setPreviewMode]);

    // Keep the preview index in range when the list shrinks. Runs before the
    // anchoring effect so an existing previewed asset always wins.
    useLayoutEffect(() => {
        setPreviewCurrent((current) => {
            if (previewableImages.length === 0) return undefined;
            if (current === undefined) return current;
            return current >= previewableImages.length ? 0 : current;
        });
    }, [previewableImages.length]);

    // Anchor the open preview to the asset the user is reviewing. A freshly
    // generated file is inserted at the top of the sorted list, which would
    // otherwise shift the index and swap the large preview mid-review. The
    // preview group items and `selectableImages` share one order.
    useLayoutEffect(() => {
        if (!previewAssetUrl) return;
        const index = selectableImages.findIndex((item) => item.url === previewAssetUrl);
        if (index >= 0) {
            setPreviewCurrent((current) => (current === index ? current : index));
            return;
        }
        // The previewed asset disappeared (deleted while reviewing, or removed
        // by the file monitor). The preview already shows the item that took
        // its place; make that item the active selection so the selection
        // toolbar and Delete keep targeting what is on screen.
        if (selectableImages.length === 0) {
            document.querySelector<HTMLElement>('.ant-image-preview-operations-wrapper .ant-image-preview-close')?.click();
            return;
        }
        const fallbackIndex = Math.min(Math.max(previewCurrent ?? 0, 0), selectableImages.length - 1);
        const next = selectableImages[fallbackIndex];
        setPreviewCurrent(fallbackIndex);
        setPreviewAssetUrl(next.url);
        setPreviewingVideo(
            next.type === 'media' || next.type === 'audio' || next.type === '3d'
                ? next.name
                : undefined,
        );
        selectImage(next.url, {});
    }, [
        previewAssetUrl,
        previewCurrent,
        selectableImages,
        selectImage,
        setPreviewAssetUrl,
        setPreviewingVideo,
    ]);

    // Backspace marks the current preview image as trash and moves to the next
    // image, optionally skipping images that already carry the trash mark. The
    // image the preview lands on becomes the active selection so follow-up
    // actions target what the user is now looking at.
    useEffect(() => {
        const advanceAfterTrash = () => {
            if (!previewOpen || previewableImages.length === 0) return;
            const currentIndex = previewCurrent ?? previewableImages.findIndex((item) => item.url === previewAssetUrl);
            if (currentIndex < 0) return;
            for (let step = 1; step <= previewableImages.length; step += 1) {
                const nextIndex = (currentIndex + step) % previewableImages.length;
                const candidate = previewableImages[nextIndex];
                if (!candidate || candidate.url === previewAssetUrl) continue;
                if (settings.skipTrashWhenAdvancing && isAssetTrashed(candidate.url)) continue;
                setPreviewCurrent(nextIndex);
                setPreviewAssetUrl(candidate.url);
                setPreviewingVideo(
                    candidate.type === 'media' || candidate.type === 'audio' || candidate.type === '3d'
                        ? candidate.name
                        : undefined,
                );
                selectImage(candidate.url, {});
                return;
            }
        };
        window.addEventListener('gallery:preview-advance', advanceAfterTrash);
        return () => window.removeEventListener('gallery:preview-advance', advanceAfterTrash);
    }, [
        previewOpen,
        previewCurrent,
        previewableImages,
        previewAssetUrl,
        settings.skipTrashWhenAdvancing,
        isAssetTrashed,
        selectImage,
        setPreviewAssetUrl,
        setPreviewingVideo,
    ]);

    return (
        <div
            id="imagesBox"
            className="gallery-grid-root"
            style={{ width: '100%', height: '100%', position: 'relative' }}
            ref={containerRef}
            onPointerDown={onPointerDown}
        >
            {loading && (
                <div className="gallery-loading-mask">
                    <Spin size="large" tip="Loading..." />
                </div>
            )}
            <Image.PreviewGroup
                items={imagesUrlsLists}
                preview={{
                    current: previewCurrent,
                    rootClassName: galleryThemeClass(settings.darkMode),
                    movable: false,
                    onChange: imageOnChange,
                    imageRender: customImageRender,
                    toolbarRender: () => previewingVideo != undefined ? null : undefined,
                    maskClosable: true,
                    destroyOnClose: true,
                    transitionName: '',
                    maskTransitionName: '',
                    afterOpenChange: imageAfterOpenChange,
                }}
            >
                <GalleryGridBody
                    imagesDetailsList={imagesDetailsList}
                    currentFolder={currentFolder}
                    onInfoClick={handleInfoClick}
                    onVideoClick={handleVideoClick}
                />
            </Image.PreviewGroup>

            {marquee && (
                <div
                    className="gallery-marquee"
                    style={{
                        left: marquee.left,
                        top: marquee.top,
                        width: marquee.width,
                        height: marquee.height,
                    }}
                />
            )}

            {previewOpen && !previewingVideo && previewAssetUrl && createPortal(
                <div
                    className={`gallery-preview-zoom-panel ${galleryThemeClass(settings.darkMode)}`}
                    style={{ zIndex: 2147483000 }}
                    onPointerDown={stopPropagation}
                    onMouseDown={stopPropagation}
                    onClick={stopPropagation}
                >
                    <Button
                        size="small"
                        onClick={() => changePreviewZoom(previewZoom - 25)}
                        disabled={previewZoom <= PREVIEW_ZOOM_MIN}
                        aria-label="Zoom out"
                    >
                        −
                    </Button>
                    <div className="gallery-preview-zoom-field">
                        <AutoComplete
                            size="small"
                            value={previewZoomInput}
                            options={PREVIEW_ZOOM_PRESETS.map((value) => ({ value: `${value}%` }))}
                            filterOption={false}
                            onChange={(value) => setPreviewZoomInput(value)}
                            onSelect={(value) => {
                                const parsed = Number.parseFloat(String(value).replace('%', ''));
                                if (Number.isFinite(parsed)) changePreviewZoom(parsed);
                            }}
                            onBlur={applyPreviewZoomInput}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                    event.preventDefault();
                                    applyPreviewZoomInput();
                                }
                            }}
                            style={{ width: '100%' }}
                            aria-label="Preview zoom percentage and presets"
                        />
                        <span className="gallery-preview-zoom-caret" aria-hidden="true">▾</span>
                    </div>
                    <Button
                        size="small"
                        onClick={() => changePreviewZoom(previewZoom + 25)}
                        disabled={previewZoom >= PREVIEW_ZOOM_MAX}
                        aria-label="Zoom in"
                    >
                        +
                    </Button>
                    <Button
                        size="small"
                        icon={<AimOutlined />}
                        onClick={() => applyPreviewZoomOffset({ x: 0, y: 0 })}
                        title="Center image (keep zoom)"
                        aria-label="Center image without changing zoom"
                    />
                    <Button
                        size="small"
                        icon={<ReloadOutlined />}
                        onClick={() => changePreviewZoom(100)}
                        title="Reset zoom to 100%"
                        aria-label="Reset zoom to 100 percent"
                    />
                    <Button
                        size="small"
                        icon={<ColumnWidthOutlined />}
                        onClick={() => fitPreviewImage('width')}
                        title="Fit width"
                        aria-label="Fit image width"
                    />
                    <Button
                        size="small"
                        icon={<ColumnHeightOutlined />}
                        onClick={() => fitPreviewImage('height')}
                        title="Fit height"
                        aria-label="Fit image height"
                    />
                    <Button
                        size="small"
                        icon={<CompressOutlined />}
                        onClick={fitPreviewDefault}
                        title="Default fit (large images shrink, small keep their size)"
                        aria-label="Reset to the default comfortable fit"
                    />
                </div>,
                document.body,
            )}

            <SelectionToolbar overlay={previewOpen && previewMode === 'selection'} />

            {infoImage && createPortal(
                <div
                    className={`gallery-info-overlay ${galleryThemeClass(settings.darkMode)}`}
                    style={{ zIndex: BASE_Z_INDEX + 1 }}
                    onClick={(event) => {
                        if (event.target === event.currentTarget) closeInfo();
                    }}
                >
                    <button
                        type="button"
                        className="gallery-info-close"
                        aria-label="Close info view"
                        onClick={closeInfo}
                    >
                        ×
                    </button>
                    <MetadataView
                        image={infoImage}
                        onShowRaw={() => setShowRawMetadata(true)}
                        showRawMetadata={showRawMetadata}
                        setShowRawMetadata={setShowRawMetadata}
                        onRequestClose={closeInfo}
                    />
                </div>,
                document.body,
            )}
        </div>
    );
};

export default GalleryImageGrid;
