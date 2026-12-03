import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App, Button, Input, InputNumber, Modal, Select, Tooltip, Typography } from 'antd';
import RotateLeftOutlined from '@ant-design/icons/lib/icons/RotateLeftOutlined';
import RotateRightOutlined from '@ant-design/icons/lib/icons/RotateRightOutlined';
import SwapOutlined from '@ant-design/icons/lib/icons/SwapOutlined';
import ScissorOutlined from '@ant-design/icons/lib/icons/ScissorOutlined';
import ExpandAltOutlined from '@ant-design/icons/lib/icons/ExpandAltOutlined';
import ExportOutlined from '@ant-design/icons/lib/icons/ExportOutlined';
import { useGalleryContext } from './GalleryContext';
import { ComfyAppApi, type EditImageOperation } from './ComfyAppApi';
import { matchesShortcut, shortcutLabel } from './hotkeys';
import {
    CROP_RATIO_OPTIONS,
    MIN_CROP,
    RESAMPLE_OPTIONS,
    RESIZE_PRESETS,
    clampCropRect,
    clampValue,
    fitCropToRatio,
    resizeCropToSize,
    type CropRect,
} from './cropUtils';
import { findAssetLocation, splitAssetName, validateAssetName } from './renameUtils';
import { assetUrl } from './assetUrls';

const EDITOR_Z_INDEX = 2147483005;
const MAX_RESIZE = 16384;

type EditorTool = 'none' | 'crop' | 'resize';
type CropHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';
type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface CropDragState {
    mode: CropHandle;
    startX: number;
    startY: number;
    startCrop: CropRect;
}

interface ResizeDragState {
    mode: ResizeHandle;
    startX: number;
    startY: number;
    startWidth: number;
    startHeight: number;
}

function makeCanvas(width: number, height: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    return canvas;
}

function isFullCrop(crop: CropRect, width: number, height: number): boolean {
    return Math.abs(crop.x) < 0.5
        && Math.abs(crop.y) < 0.5
        && Math.abs(crop.width - width) < 1
        && Math.abs(crop.height - height) < 1;
}

function scaleCanvas(source: HTMLCanvasElement, width: number, height: number): HTMLCanvasElement {
    const next = makeCanvas(width, height);
    const context = next.getContext('2d');
    if (context) {
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = 'high';
        context.drawImage(source, 0, 0, width, height);
    }
    return next;
}

export function GalleryImageEditor() {
    const { editAssetUrl, setEditAssetUrl, data, runAsync, settings } = useGalleryContext();
    const { message } = App.useApp();
    const located = useMemo(
        () => findAssetLocation(data?.folders, editAssetUrl ?? ''),
        [data, editAssetUrl],
    );
    const asset = located?.asset;
    const [image, setImage] = useState<HTMLImageElement | null>(null);
    const [working, setWorking] = useState<HTMLCanvasElement | null>(null);
    const [operations, setOperations] = useState<EditImageOperation[]>([]);
    const [tool, setTool] = useState<EditorTool>('none');
    const [ratioKey, setRatioKey] = useState('free');
    const [crop, setCrop] = useState<CropRect>({ x: 0, y: 0, width: 0, height: 0 });
    const [resizeSize, setResizeSize] = useState({ width: 0, height: 0 });
    const [resizePreset, setResizePreset] = useState('custom');
    const [resample, setResample] = useState('lanczos');
    const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
    const [scale, setScale] = useState(1);
    const [saving, setSaving] = useState(false);
    const [saveAsMode, setSaveAsMode] = useState(false);
    const [saveAsBase, setSaveAsBase] = useState('');
    const [error, setError] = useState<string | null>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const cropDragRef = useRef<CropDragState | null>(null);
    const resizeDragRef = useRef<ResizeDragState | null>(null);

    const ratio = useMemo(
        () => CROP_RATIO_OPTIONS.find((option) => option.value === ratioKey)?.ratio ?? null,
        [ratioKey],
    );

    const resetSurfaces = useCallback((canvas: HTMLCanvasElement) => {
        setCrop({ x: 0, y: 0, width: canvas.width, height: canvas.height });
        setResizeSize({ width: canvas.width, height: canvas.height });
        setResizePreset('custom');
    }, []);

    // Load the selected asset and reset all edit state.
    useEffect(() => {
        setImage(null);
        setWorking(null);
        setOperations([]);
        setTool('none');
        setRatioKey('free');
        setSaveAsMode(false);
        setError(null);
        setCrop({ x: 0, y: 0, width: 0, height: 0 });
        setResizeSize({ width: 0, height: 0 });
        setResizePreset('custom');
        setResample('lanczos');
        if (!asset) return;
        const next = new Image();
        next.decoding = 'async';
        next.onload = () => {
            const canvas = makeCanvas(next.naturalWidth, next.naturalHeight);
            canvas.getContext('2d')?.drawImage(next, 0, 0);
            setImage(next);
            setWorking(canvas);
            setCrop({ x: 0, y: 0, width: canvas.width, height: canvas.height });
            setResizeSize({ width: canvas.width, height: canvas.height });
        };
        next.onerror = () => setError('Could not load the image');
        next.src = assetUrl(asset);
        setSaveAsBase(`${splitAssetName(asset.name).base}_edit`);
    }, [asset?.url]);

    // Paint the working canvas scaled to fit the dialog.
    useEffect(() => {
        if (!working) return;
        const maxWidth = Math.max(320, Math.min(1100, window.innerWidth * 0.8));
        const maxHeight = Math.max(240, Math.min(720, window.innerHeight * 0.6));
        const nextScale = Math.min(maxWidth / working.width, maxHeight / working.height, 2);
        const width = Math.max(1, Math.round(working.width * nextScale));
        const height = Math.max(1, Math.round(working.height * nextScale));
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) return;
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, width, height);
        context.drawImage(working, 0, 0, width, height);
        setCanvasSize({ width, height });
        setScale(nextScale);
    }, [working]);

    /** Bake the active tool (crop or resize) into a canvas + ordered operation. */
    const prepareActiveTool = useCallback((): { canvas: HTMLCanvasElement | null; operations: EditImageOperation[] } => {
        if (!working) return { canvas: null, operations: [] };
        if (tool === 'crop' && !isFullCrop(crop, working.width, working.height)) {
            const rect = clampCropRect(crop, working.width, working.height);
            const canvas = makeCanvas(rect.width, rect.height);
            canvas.getContext('2d')?.drawImage(
                working,
                rect.x, rect.y, rect.width, rect.height,
                0, 0, rect.width, rect.height,
            );
            return { canvas, operations: [{ type: 'crop', ...rect }] };
        }
        if (tool === 'resize'
            && (resizeSize.width !== working.width || resizeSize.height !== working.height)) {
            return {
                canvas: scaleCanvas(working, resizeSize.width, resizeSize.height),
                operations: [{
                    type: 'resize',
                    width: resizeSize.width,
                    height: resizeSize.height,
                    resample,
                }],
            };
        }
        return { canvas: working, operations: [] };
    }, [crop, resample, resizeSize, tool, working]);

    const commitActiveTool = useCallback((nextTool?: EditorTool) => {
        const prepared = prepareActiveTool();
        if (!prepared.canvas) return;
        if (prepared.operations.length > 0) {
            setWorking(prepared.canvas);
            setOperations((previous) => [...previous, ...prepared.operations]);
        }
        resetSurfaces(prepared.canvas);
        if (nextTool !== undefined) setTool(nextTool);
    }, [prepareActiveTool, resetSurfaces]);

    const selectTool = useCallback((next: EditorTool) => {
        if (next === tool) {
            commitActiveTool('none');
            return;
        }
        commitActiveTool(next);
        if (next === 'crop') setRatioKey('free');
    }, [commitActiveTool, tool]);

    const rotate = useCallback((clockwise: boolean) => {
        const prepared = prepareActiveTool();
        if (!prepared.canvas) return;
        const base = prepared.canvas;
        const next = makeCanvas(base.height, base.width);
        const context = next.getContext('2d');
        if (!context) return;
        context.translate(next.width / 2, next.height / 2);
        context.rotate(clockwise ? Math.PI / 2 : -Math.PI / 2);
        context.drawImage(base, -base.width / 2, -base.height / 2);
        setWorking(next);
        setOperations((previous) => [
            ...previous,
            ...prepared.operations,
            { type: 'rotate', value: clockwise ? 90 : 270 },
        ]);
        resetSurfaces(next);
    }, [prepareActiveTool, resetSurfaces]);

    const flip = useCallback((axis: 'h' | 'v') => {
        const prepared = prepareActiveTool();
        if (!prepared.canvas) return;
        const base = prepared.canvas;
        const next = makeCanvas(base.width, base.height);
        const context = next.getContext('2d');
        if (!context) return;
        context.translate(axis === 'h' ? next.width : 0, axis === 'v' ? next.height : 0);
        context.scale(axis === 'h' ? -1 : 1, axis === 'v' ? -1 : 1);
        context.drawImage(base, 0, 0);
        setWorking(next);
        setOperations((previous) => [
            ...previous,
            ...prepared.operations,
            { type: 'flip', axis },
        ]);
        resetSurfaces(next);
    }, [prepareActiveTool, resetSurfaces]);

    const applyActive = useCallback(() => {
        if (tool === 'none') return;
        const prepared = prepareActiveTool();
        if (!prepared.canvas) return;
        if (prepared.operations.length === 0) {
            message.info(tool === 'crop' ? 'Select a crop area first' : 'Set a different output size first');
            return;
        }
        setWorking(prepared.canvas);
        setOperations((previous) => [...previous, ...prepared.operations]);
        resetSurfaces(prepared.canvas);
    }, [message, prepareActiveTool, resetSurfaces, tool]);

    const resetAll = useCallback(() => {
        if (!image) return;
        const canvas = makeCanvas(image.naturalWidth, image.naturalHeight);
        canvas.getContext('2d')?.drawImage(image, 0, 0);
        setWorking(canvas);
        setOperations([]);
        setTool('none');
        setRatioKey('free');
        resetSurfaces(canvas);
        setResample('lanczos');
        setError(null);
    }, [image, resetSurfaces]);

    const selectRatio = (value: string) => {
        setRatioKey(value);
        const option = CROP_RATIO_OPTIONS.find((item) => item.value === value);
        setCrop((current) => {
            if (!working) return current;
            return option?.ratio
                ? fitCropToRatio(current, option.ratio, working.width, working.height)
                : clampCropRect(current, working.width, working.height);
        });
    };

    const setCropWidth = (value: number | null) => {
        if (!working || value === null) return;
        setCrop((current) => resizeCropToSize(
            current,
            value,
            ratio ? value / ratio : current.height,
            ratio,
            working.width,
            working.height,
        ));
    };

    const setCropHeight = (value: number | null) => {
        if (!working || value === null) return;
        setCrop((current) => resizeCropToSize(
            current,
            ratio ? value * ratio : current.width,
            value,
            ratio,
            working.width,
            working.height,
        ));
    };

    const setResizeWidth = (value: number | null) => {
        if (value === null) return;
        setResizeSize((current) => ({ ...current, width: clampValue(Math.round(value), 1, MAX_RESIZE) }));
        setResizePreset('custom');
    };

    const setResizeHeight = (value: number | null) => {
        if (value === null) return;
        setResizeSize((current) => ({ ...current, height: clampValue(Math.round(value), 1, MAX_RESIZE) }));
        setResizePreset('custom');
    };

    const selectResizePreset = (value: string) => {
        setResizePreset(value);
        const preset = RESIZE_PRESETS.find((item) => item.value === value);
        if (preset?.width && preset.height) {
            setResizeSize({ width: preset.width, height: preset.height });
        }
    };

    const swapDimensions = () => {
        if (!working) return;
        if (tool === 'crop') {
            setCrop((current) => resizeCropToSize(
                current,
                current.height,
                current.width,
                null,
                working.width,
                working.height,
            ));
            setRatioKey('free');
        } else if (tool === 'resize') {
            setResizeSize((current) => ({ width: current.height, height: current.width }));
            setResizePreset('custom');
        }
    };

    const startCropDrag = (event: React.PointerEvent, mode: CropHandle) => {
        if (!working) return;
        event.preventDefault();
        event.stopPropagation();
        cropDragRef.current = {
            mode,
            startX: event.clientX,
            startY: event.clientY,
            startCrop: { ...crop },
        };
        const onMove = (moveEvent: PointerEvent) => {
            const drag = cropDragRef.current;
            if (!drag) return;
            const dx = (moveEvent.clientX - drag.startX) / scale;
            const dy = (moveEvent.clientY - drag.startY) / scale;
            const start = drag.startCrop;
            if (drag.mode === 'move') {
                setCrop({
                    ...start,
                    x: clampValue(start.x + dx, 0, working.width - start.width),
                    y: clampValue(start.y + dy, 0, working.height - start.height),
                });
                return;
            }
            const anchorX = drag.mode.includes('w') ? start.x + start.width : start.x;
            const anchorY = drag.mode.includes('n') ? start.y + start.height : start.y;
            const dirX = drag.mode.includes('w') ? -1 : 1;
            const dirY = drag.mode.includes('n') ? -1 : 1;
            const availableWidth = dirX > 0 ? working.width - anchorX : anchorX;
            const availableHeight = dirY > 0 ? working.height - anchorY : anchorY;
            let width = Math.max(MIN_CROP, start.width + dirX * dx);
            let height = Math.max(MIN_CROP, start.height + dirY * dy);
            if (ratio) {
                if (width / ratio >= height) {
                    height = width / ratio;
                } else {
                    width = height * ratio;
                }
                if (width > availableWidth) {
                    width = availableWidth;
                    height = width / ratio;
                }
                if (height > availableHeight) {
                    height = availableHeight;
                    width = height * ratio;
                }
            } else {
                width = Math.min(width, availableWidth);
                height = Math.min(height, availableHeight);
            }
            const x = dirX > 0 ? anchorX : anchorX - width;
            const y = dirY > 0 ? anchorY : anchorY - height;
            setCrop({ x, y, width, height });
        };
        const onUp = () => {
            cropDragRef.current = null;
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    };

    const startResizeDrag = (event: React.PointerEvent, mode: ResizeHandle) => {
        event.preventDefault();
        event.stopPropagation();
        resizeDragRef.current = {
            mode,
            startX: event.clientX,
            startY: event.clientY,
            startWidth: resizeSize.width,
            startHeight: resizeSize.height,
        };
        const onMove = (moveEvent: PointerEvent) => {
            const drag = resizeDragRef.current;
            if (!drag) return;
            const dx = (moveEvent.clientX - drag.startX) / scale;
            const dy = (moveEvent.clientY - drag.startY) / scale;
            let width = drag.startWidth;
            let height = drag.startHeight;
            if (drag.mode.includes('e')) width = drag.startWidth + dx;
            if (drag.mode.includes('w')) width = drag.startWidth - dx;
            if (drag.mode.includes('s')) height = drag.startHeight + dy;
            if (drag.mode.includes('n')) height = drag.startHeight - dy;
            setResizeSize({
                width: clampValue(Math.round(width), 1, MAX_RESIZE),
                height: clampValue(Math.round(height), 1, MAX_RESIZE),
            });
            setResizePreset('custom');
        };
        const onUp = () => {
            resizeDragRef.current = null;
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    };

    const saveAsName = asset ? `${saveAsBase}${splitAssetName(asset.name).extension}` : '';
    const saveAsValidation = !saveAsBase.trim() ? 'Name is required' : validateAssetName(saveAsName);
    const existingNames = located ? data?.folders?.[located.folderKey] ?? {} : {};

    const performSave = useCallback(async (asNew: boolean) => {
        if (!asset || !located || !working || saving) return;
        if (asNew) {
            if (saveAsValidation) return;
            if (existingNames[saveAsName] && saveAsName !== asset.name) {
                setError(`${saveAsName} already exists in this folder`);
                return;
            }
        }
        setSaving(true);
        setError(null);
        const finalOperations: EditImageOperation[] = [...operations];
        if (tool === 'crop' && !isFullCrop(crop, working.width, working.height)) {
            finalOperations.push({ type: 'crop', ...clampCropRect(crop, working.width, working.height) });
        }
        if (tool === 'resize'
            && (resizeSize.width !== working.width || resizeSize.height !== working.height)) {
            finalOperations.push({
                type: 'resize',
                width: resizeSize.width,
                height: resizeSize.height,
                resample,
            });
        }
        const result = await ComfyAppApi.editImage(
            `${located.folderKey}/${asset.name}`,
            finalOperations,
            asNew ? saveAsName : undefined,
        );
        setSaving(false);
        if (!result.ok) {
            setError(result.error || 'Save failed');
            return;
        }
        message.success(asNew ? `Saved as ${saveAsName}` : `Saved ${asset.name}`);
        await runAsync();
        setEditAssetUrl(undefined);
    }, [
        asset, crop, existingNames, located, message, operations, resample, resizeSize,
        runAsync, saveAsName, saveAsValidation, saving, setEditAssetUrl, tool, working,
    ]);

    const saveRef = useRef(performSave);
    saveRef.current = performSave;

    // Configurable save shortcuts; Save as is checked first so its chord does
    // not fall through to Save.
    useEffect(() => {
        if (!editAssetUrl) return;
        const onKeyDown = (event: KeyboardEvent) => {
            const isSaveAs = matchesShortcut(event, settings.saveAsShortcut);
            const isSave = !isSaveAs && matchesShortcut(event, settings.saveShortcut);
            if (!isSaveAs && !isSave) return;
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            if (isSaveAs) {
                setSaveAsMode(true);
            } else {
                void saveRef.current(saveAsMode);
            }
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [editAssetUrl, saveAsMode, settings.saveAsShortcut, settings.saveShortcut]);

    const sendToEditor = async () => {
        if (!editAssetUrl) return;
        const result = await ComfyAppApi.openAssetInEditor(editAssetUrl);
        if (result.ok) {
            message.success('Sent to the external editor');
        } else {
            message.error(result.error || 'Could not open the external editor');
        }
    };

    if (!editAssetUrl) return null;

    const activeWidth = tool === 'resize' ? resizeSize.width : crop.width;
    const activeHeight = tool === 'resize' ? resizeSize.height : crop.height;
    const resizeFrame = tool === 'resize' && canvasSize.width > 0
        ? {
            width: Math.min(canvasSize.width, Math.max(24, resizeSize.width * scale)),
            height: Math.min(canvasSize.height, Math.max(24, resizeSize.height * scale)),
        }
        : { width: 0, height: 0 };

    return (
        <Modal
            zIndex={EDITOR_Z_INDEX}
            title={asset ? `Quick edit — ${asset.name}` : 'Quick edit'}
            open={!!editAssetUrl}
            onCancel={() => setEditAssetUrl(undefined)}
            footer={null}
            width={1180}
            style={{ maxWidth: '96vw', top: 16 }}
            destroyOnClose
        >
            {!asset || !working ? (
                <div className="gallery-editor">
                    {error
                        ? <Typography.Text type="danger">{error}</Typography.Text>
                        : <Typography.Text type="secondary">Loading image…</Typography.Text>}
                </div>
            ) : (
                <div className="gallery-editor">
                    <div className="gallery-editor-toolbar">
                        <Tooltip title="Rotate 90° counter-clockwise">
                            <Button size="small" icon={<RotateLeftOutlined />} onClick={() => rotate(false)} />
                        </Tooltip>
                        <Tooltip title="Rotate 90° clockwise">
                            <Button size="small" icon={<RotateRightOutlined />} onClick={() => rotate(true)} />
                        </Tooltip>
                        <Tooltip title="Flip horizontal">
                            <Button size="small" icon={<SwapOutlined />} onClick={() => flip('h')} />
                        </Tooltip>
                        <Tooltip title="Flip vertical">
                            <Button size="small" icon={<SwapOutlined rotate={90} />} onClick={() => flip('v')} />
                        </Tooltip>
                        <Button
                            size="small"
                            type={tool === 'crop' ? 'primary' : 'default'}
                            icon={<ScissorOutlined />}
                            onClick={() => selectTool('crop')}
                        >
                            Crop
                        </Button>
                        <Button
                            size="small"
                            type={tool === 'resize' ? 'primary' : 'default'}
                            icon={<ExpandAltOutlined />}
                            onClick={() => selectTool('resize')}
                        >
                            Resize
                        </Button>
                        {tool === 'crop' && (
                            <Select
                                size="small"
                                value={ratioKey}
                                onChange={selectRatio}
                                options={CROP_RATIO_OPTIONS.map(({ value, label }) => ({ value, label }))}
                                style={{ width: 116 }}
                                aria-label="Crop aspect ratio"
                            />
                        )}
                        {tool === 'resize' && (
                            <>
                                <Select
                                    size="small"
                                    value={resizePreset}
                                    onChange={selectResizePreset}
                                    options={RESIZE_PRESETS.map(({ value, label }) => ({ value, label }))}
                                    style={{ width: 136 }}
                                    aria-label="Resize preset"
                                />
                                <Select
                                    size="small"
                                    value={resample}
                                    onChange={setResample}
                                    options={RESAMPLE_OPTIONS}
                                    style={{ width: 112 }}
                                    aria-label="Resampling mode"
                                />
                            </>
                        )}
                        <InputNumber
                            size="small"
                            min={1}
                            max={tool === 'resize' ? MAX_RESIZE : working.width}
                            precision={0}
                            addonBefore="W"
                            value={Math.round(activeWidth)}
                            disabled={tool === 'none'}
                            onChange={tool === 'resize' ? setResizeWidth : setCropWidth}
                            style={{ width: 120 }}
                            aria-label="Width"
                        />
                        <InputNumber
                            size="small"
                            min={1}
                            max={tool === 'resize' ? MAX_RESIZE : working.height}
                            precision={0}
                            addonBefore="H"
                            value={Math.round(activeHeight)}
                            disabled={tool === 'none'}
                            onChange={tool === 'resize' ? setResizeHeight : setCropHeight}
                            style={{ width: 120 }}
                            aria-label="Height"
                        />
                        <Tooltip title="Swap width and height">
                            <Button
                                size="small"
                                icon={<SwapOutlined rotate={90} />}
                                disabled={tool === 'none'}
                                onClick={swapDimensions}
                                aria-label="Swap width and height"
                            />
                        </Tooltip>
                        <Button
                            size="small"
                            type="primary"
                            disabled={tool === 'none'}
                            onClick={applyActive}
                        >
                            {tool === 'resize' ? 'Apply resize' : 'Apply crop'}
                        </Button>
                        <Button size="small" onClick={resetAll}>Reset all</Button>
                        <span className="gallery-editor-crop-size">
                            {working.width} × {working.height} px
                        </span>
                    </div>

                    <div
                        className="gallery-editor-stage"
                        style={{ width: canvasSize.width, height: canvasSize.height }}
                    >
                        <canvas ref={canvasRef} className="gallery-editor-canvas" />
                        {tool === 'crop' && (
                            <div
                                className="gallery-editor-crop"
                                style={{
                                    left: crop.x * scale,
                                    top: crop.y * scale,
                                    width: crop.width * scale,
                                    height: crop.height * scale,
                                }}
                                onPointerDown={(event) => startCropDrag(event, 'move')}
                            >
                                {(['nw', 'ne', 'sw', 'se'] as CropHandle[]).map((corner) => (
                                    <span
                                        key={corner}
                                        className={`gallery-editor-crop-handle is-${corner}`}
                                        onPointerDown={(event) => startCropDrag(event, corner)}
                                    />
                                ))}
                            </div>
                        )}
                        {tool === 'resize' && (
                            <div
                                className="gallery-editor-resize"
                                style={{
                                    left: (canvasSize.width - resizeFrame.width) / 2,
                                    top: (canvasSize.height - resizeFrame.height) / 2,
                                    width: resizeFrame.width,
                                    height: resizeFrame.height,
                                }}
                            >
                                {(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as ResizeHandle[]).map((handle) => (
                                    <span
                                        key={handle}
                                        className={`gallery-editor-resize-handle is-${handle}`}
                                        onPointerDown={(event) => startResizeDrag(event, handle)}
                                    />
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="gallery-editor-footer">
                        {saveAsMode ? (
                            <div className="gallery-editor-saveas">
                                <span>Save as</span>
                                <Input
                                    autoFocus
                                    size="small"
                                    addonAfter={splitAssetName(asset.name).extension || undefined}
                                    value={saveAsBase}
                                    status={saveAsValidation ? 'error' : undefined}
                                    onChange={(event) => setSaveAsBase(event.target.value)}
                                    onPressEnter={() => void performSave(true)}
                                    style={{ width: 320 }}
                                />
                                <Button size="small" type="primary" loading={saving} disabled={!!saveAsValidation} onClick={() => void performSave(true)}>
                                    Save as
                                </Button>
                                <Button size="small" onClick={() => setSaveAsMode(false)}>Cancel</Button>
                            </div>
                        ) : (
                            <div className="gallery-editor-saveas">
                                <Button size="small" type="primary" loading={saving} onClick={() => void performSave(false)}>
                                    Save ({shortcutLabel(settings.saveShortcut)})
                                </Button>
                                <Button size="small" onClick={() => setSaveAsMode(true)}>
                                    Save as ({shortcutLabel(settings.saveAsShortcut)})
                                </Button>
                                <Button size="small" icon={<ExportOutlined />} onClick={() => void sendToEditor()}>
                                    Send to editor
                                </Button>
                                <Button size="small" onClick={() => setEditAssetUrl(undefined)}>Close</Button>
                            </div>
                        )}
                        {saveAsMode && saveAsValidation && (
                            <Typography.Text type="danger">{saveAsValidation}</Typography.Text>
                        )}
                        {error && <Typography.Text type="danger">{error}</Typography.Text>}
                        <Typography.Text type="secondary" className="gallery-settings-hint">
                            Crop and Resize are tools: activate one to see its handles. Rotation,
                            flips and Apply commit the active tool into the working image; Save also
                            commits a pending tool. PNG workflow/prompt metadata is preserved.
                        </Typography.Text>
                    </div>
                </div>
            )}
        </Modal>
    );
}
