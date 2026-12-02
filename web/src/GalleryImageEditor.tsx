import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App, Button, Input, InputNumber, Modal, Select, Tooltip, Typography } from 'antd';
import RotateLeftOutlined from '@ant-design/icons/lib/icons/RotateLeftOutlined';
import RotateRightOutlined from '@ant-design/icons/lib/icons/RotateRightOutlined';
import SwapOutlined from '@ant-design/icons/lib/icons/SwapOutlined';
import ExportOutlined from '@ant-design/icons/lib/icons/ExportOutlined';
import { useGalleryContext } from './GalleryContext';
import { ComfyAppApi, type EditImageOperation } from './ComfyAppApi';
import {
    CROP_RATIO_OPTIONS,
    MIN_CROP,
    clampCropRect,
    clampValue,
    fitCropToRatio,
    resizeCropToSize,
    type CropRect,
} from './cropUtils';
import { findAssetLocation, splitAssetName, validateAssetName } from './renameUtils';
import { assetUrl } from './assetUrls';

const EDITOR_Z_INDEX = 2147483005;

type DragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se';

interface DragState {
    mode: DragMode;
    startX: number;
    startY: number;
    startCrop: CropRect;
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

export function GalleryImageEditor() {
    const { editAssetUrl, setEditAssetUrl, data, runAsync } = useGalleryContext();
    const { message } = App.useApp();
    const located = useMemo(
        () => findAssetLocation(data?.folders, editAssetUrl ?? ''),
        [data, editAssetUrl],
    );
    const asset = located?.asset;
    const [image, setImage] = useState<HTMLImageElement | null>(null);
    const [working, setWorking] = useState<HTMLCanvasElement | null>(null);
    const [operations, setOperations] = useState<EditImageOperation[]>([]);
    const [ratioKey, setRatioKey] = useState('free');
    const [crop, setCrop] = useState<CropRect>({ x: 0, y: 0, width: 0, height: 0 });
    const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
    const [scale, setScale] = useState(1);
    const [saving, setSaving] = useState(false);
    const [saveAsMode, setSaveAsMode] = useState(false);
    const [saveAsBase, setSaveAsBase] = useState('');
    const [error, setError] = useState<string | null>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const dragRef = useRef<DragState | null>(null);

    const ratio = useMemo(
        () => CROP_RATIO_OPTIONS.find((option) => option.value === ratioKey)?.ratio ?? null,
        [ratioKey],
    );

    const defaultCrop = useCallback((width: number, height: number): CropRect => {
        const full = { x: 0, y: 0, width, height };
        return ratio ? fitCropToRatio(full, ratio, width, height) : full;
    }, [ratio]);

    // Load the selected asset and reset all edit state.
    useEffect(() => {
        setImage(null);
        setWorking(null);
        setOperations([]);
        setRatioKey('free');
        setSaveAsMode(false);
        setError(null);
        setCrop({ x: 0, y: 0, width: 0, height: 0 });
        if (!asset) return;
        const next = new Image();
        next.decoding = 'async';
        next.onload = () => {
            const canvas = makeCanvas(next.naturalWidth, next.naturalHeight);
            canvas.getContext('2d')?.drawImage(next, 0, 0);
            setImage(next);
            setWorking(canvas);
            setCrop({ x: 0, y: 0, width: canvas.width, height: canvas.height });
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

    /** Bake the current crop selection into a new working canvas. */
    const commitCrop = useCallback((source: HTMLCanvasElement) => {
        if (isFullCrop(crop, source.width, source.height)) {
            return { canvas: source, operation: null as EditImageOperation | null };
        }
        const rect = clampCropRect(crop, source.width, source.height);
        const next = makeCanvas(rect.width, rect.height);
        next.getContext('2d')?.drawImage(
            source,
            rect.x, rect.y, rect.width, rect.height,
            0, 0, rect.width, rect.height,
        );
        return {
            canvas: next,
            operation: { type: 'crop', ...rect } as EditImageOperation,
        };
    }, [crop]);

    const rotate = useCallback((clockwise: boolean) => {
        if (!working) return;
        const committed = commitCrop(working);
        const base = committed.canvas;
        const next = makeCanvas(base.height, base.width);
        const context = next.getContext('2d');
        if (!context) return;
        context.translate(next.width / 2, next.height / 2);
        context.rotate(clockwise ? Math.PI / 2 : -Math.PI / 2);
        context.drawImage(base, -base.width / 2, -base.height / 2);
        setWorking(next);
        setOperations((previous) => [
            ...previous,
            ...(committed.operation ? [committed.operation] : []),
            { type: 'rotate', value: clockwise ? 90 : 270 },
        ]);
        setCrop(defaultCrop(next.width, next.height));
    }, [commitCrop, defaultCrop, working]);

    const flip = useCallback((axis: 'h' | 'v') => {
        if (!working) return;
        const committed = commitCrop(working);
        const base = committed.canvas;
        const next = makeCanvas(base.width, base.height);
        const context = next.getContext('2d');
        if (!context) return;
        context.translate(axis === 'h' ? next.width : 0, axis === 'v' ? next.height : 0);
        context.scale(axis === 'h' ? -1 : 1, axis === 'v' ? -1 : 1);
        context.drawImage(base, 0, 0);
        setWorking(next);
        setOperations((previous) => [
            ...previous,
            ...(committed.operation ? [committed.operation] : []),
            { type: 'flip', axis },
        ]);
        setCrop(defaultCrop(next.width, next.height));
    }, [commitCrop, defaultCrop, working]);

    const applyCrop = useCallback(() => {
        if (!working) return;
        if (isFullCrop(crop, working.width, working.height)) {
            message.info('Select a crop area first');
            return;
        }
        const committed = commitCrop(working);
        if (!committed.operation) return;
        setWorking(committed.canvas);
        setOperations((previous) => [...previous, committed.operation as EditImageOperation]);
        setCrop(defaultCrop(committed.canvas.width, committed.canvas.height));
    }, [commitCrop, crop, defaultCrop, message, working]);

    const resetAll = useCallback(() => {
        if (!image) return;
        const canvas = makeCanvas(image.naturalWidth, image.naturalHeight);
        canvas.getContext('2d')?.drawImage(image, 0, 0);
        setWorking(canvas);
        setOperations([]);
        setRatioKey('free');
        setCrop({ x: 0, y: 0, width: canvas.width, height: canvas.height });
        setError(null);
    }, [image]);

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

    const startDrag = (event: React.PointerEvent, mode: DragMode) => {
        event.preventDefault();
        event.stopPropagation();
        dragRef.current = {
            mode,
            startX: event.clientX,
            startY: event.clientY,
            startCrop: { ...crop },
        };
        const onMove = (moveEvent: PointerEvent) => {
            const drag = dragRef.current;
            if (!drag || !working) return;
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
            dragRef.current = null;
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
        if (!isFullCrop(crop, working.width, working.height)) {
            finalOperations.push({ type: 'crop', ...clampCropRect(crop, working.width, working.height) });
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
        asset, crop, existingNames, located, message, operations, runAsync, saveAsName,
        saveAsValidation, saving, setEditAssetUrl, working,
    ]);

    const saveRef = useRef(performSave);
    saveRef.current = performSave;

    // Ctrl+S saves in place; Ctrl+Shift+S opens the Save as field.
    useEffect(() => {
        if (!editAssetUrl) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (!(event.ctrlKey || event.metaKey) || event.code !== 'KeyS') return;
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            if (event.shiftKey) {
                setSaveAsMode(true);
            } else {
                void saveRef.current(saveAsMode);
            }
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [editAssetUrl, saveAsMode]);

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
                        <Select
                            size="small"
                            value={ratioKey}
                            onChange={selectRatio}
                            options={CROP_RATIO_OPTIONS.map(({ value, label }) => ({ value, label }))}
                            style={{ width: 116 }}
                            aria-label="Crop aspect ratio"
                        />
                        <InputNumber
                            size="small"
                            min={1}
                            max={working.width}
                            precision={0}
                            addonBefore="W"
                            value={Math.round(crop.width)}
                            onChange={setCropWidth}
                            style={{ width: 120 }}
                            aria-label="Crop width"
                        />
                        <InputNumber
                            size="small"
                            min={1}
                            max={working.height}
                            precision={0}
                            addonBefore="H"
                            value={Math.round(crop.height)}
                            onChange={setCropHeight}
                            style={{ width: 120 }}
                            aria-label="Crop height"
                        />
                        <Button size="small" type="primary" onClick={applyCrop}>Apply crop</Button>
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
                        <div
                            className="gallery-editor-crop"
                            style={{ left: crop.x * scale, top: crop.y * scale, width: crop.width * scale, height: crop.height * scale }}
                            onPointerDown={(event) => startDrag(event, 'move')}
                        >
                            {(['nw', 'ne', 'sw', 'se'] as DragMode[]).map((corner) => (
                                <span
                                    key={corner}
                                    className={`gallery-editor-crop-handle is-${corner}`}
                                    onPointerDown={(event) => startDrag(event, corner)}
                                />
                            ))}
                        </div>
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
                                    Save (Ctrl+S)
                                </Button>
                                <Button size="small" onClick={() => setSaveAsMode(true)}>
                                    Save as (Ctrl+Shift+S)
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
                            Rotation, flips and Apply crop update the working image immediately; Save
                            also commits a pending crop. PNG workflow/prompt metadata is preserved.
                            Save overwrites the asset, Save as writes a new file next to it.
                        </Typography.Text>
                    </div>
                </div>
            )}
        </Modal>
    );
}
