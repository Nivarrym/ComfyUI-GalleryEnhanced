import { useEffect, useMemo, useState } from 'react';
import { App, Input, InputNumber, Modal, Typography } from 'antd';
import SearchOutlined from '@ant-design/icons/lib/icons/SearchOutlined';
import { useGalleryContext } from './GalleryContext';
import { buildBatchName, findAssetLocation, splitAssetName, validateAssetName } from './renameUtils';
import type { BatchRenameOptions } from './renameUtils';

const RENAME_Z_INDEX = 2147483002;

export function GalleryRenameModal() {
    const { renameAssetUrl, setRenameAssetUrl, data, renameAsset } = useGalleryContext();
    const { message } = App.useApp();
    const [base, setBase] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const located = useMemo(
        () => findAssetLocation(data?.folders, renameAssetUrl ?? ''),
        [data, renameAssetUrl],
    );
    const asset = located?.asset;
    const extension = asset ? splitAssetName(asset.name).extension : '';

    useEffect(() => {
        if (!asset) {
            setBase('');
            return;
        }
        setBase(splitAssetName(asset.name).base);
        setError(null);
    }, [asset?.url]);

    if (!renameAssetUrl) return null;

    const newName = `${base}${extension}`;
    const validation = !base.trim() ? 'Name is required' : validateAssetName(newName);

    const handleOk = async () => {
        if (!asset || validation) return;
        setSaving(true);
        setError(null);
        const result = await renameAsset(renameAssetUrl, newName);
        setSaving(false);
        if (result.ok) {
            message.success(`Renamed to ${newName}`);
            setRenameAssetUrl(undefined);
        } else {
            setError(result.error || 'Rename failed');
        }
    };

    return (
        <Modal
            zIndex={RENAME_Z_INDEX}
            title="Rename asset"
            open={!!renameAssetUrl}
            onOk={handleOk}
            onCancel={() => setRenameAssetUrl(undefined)}
            okText="Rename"
            confirmLoading={saving}
            okButtonProps={{ disabled: !!validation || !asset }}
            destroyOnClose
        >
            {asset ? (
                <div className="gallery-rename-dialog">
                    <Typography.Text type="secondary">
                        Folder: {located?.folderKey}
                    </Typography.Text>
                    <Input
                        autoFocus
                        value={base}
                        addonAfter={extension || undefined}
                        onChange={(event) => setBase(event.target.value)}
                        onPressEnter={handleOk}
                        status={validation ? 'error' : undefined}
                    />
                    <Typography.Text type="secondary">
                        Full name: <strong>{newName}</strong>
                    </Typography.Text>
                    {(validation || error) && (
                        <Typography.Text type="danger">{validation || error}</Typography.Text>
                    )}
                </div>
            ) : (
                <Typography.Text type="danger">The asset no longer exists.</Typography.Text>
            )}
        </Modal>
    );
}

export function GalleryBatchRenameModal({
    open,
    urls,
    onClose,
    zIndex = RENAME_Z_INDEX,
}: {
    open: boolean;
    urls: string[];
    onClose: () => void;
    zIndex?: number;
}) {
    const { data, renameAssets } = useGalleryContext();
    const { message } = App.useApp();
    const [prefix, setPrefix] = useState('');
    const [suffix, setSuffix] = useState('');
    const [find, setFind] = useState('');
    const [replace, setReplace] = useState('');
    const [start, setStart] = useState(1);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;
        setPrefix('');
        setSuffix('');
        setFind('');
        setReplace('');
        setStart(1);
        setError(null);
    }, [open]);

    const options: BatchRenameOptions = { prefix, suffix, find, replace, start };
    const items = useMemo(
        () => urls
            .map((url) => {
                const located = findAssetLocation(data?.folders, url);
                if (!located) return null;
                return { url, folderKey: located.folderKey, oldName: located.asset.name };
            })
            .filter((item): item is { url: string; folderKey: string; oldName: string } => !!item),
        [data, urls],
    );
    const generated = useMemo(
        () => items.map((item, index) => ({
            ...item,
            newName: buildBatchName(item.oldName, options, index),
        })),
        [items, prefix, suffix, find, replace, start],
    );

    const validation = useMemo(() => {
        const seen = new Set<string>();
        for (const item of generated) {
            const nameError = validateAssetName(item.newName);
            if (nameError) return `${item.oldName}: ${nameError}`;
            const key = `${item.folderKey}\u0000${item.newName.toLowerCase()}`;
            if (seen.has(key)) return `Duplicate result name: ${item.newName}`;
            seen.add(key);
            const folder = data?.folders?.[item.folderKey];
            if (folder && item.newName !== item.oldName && folder[item.newName]) {
                return `${item.newName} already exists in this folder`;
            }
        }
        return null;
    }, [data, generated]);

    const changed = generated.filter((item) => item.newName !== item.oldName).length;

    const handleOk = async () => {
        if (validation || changed === 0) return;
        setSaving(true);
        setError(null);
        const result = await renameAssets(generated.map(({ url, newName }) => ({ url, newName })));
        setSaving(false);
        if (result.renamed > 0) {
            message.success(`Renamed ${result.renamed} asset${result.renamed === 1 ? '' : 's'}`);
        }
        if (result.failed.length > 0) {
            message.error(result.failed[0]?.error || `Failed to rename ${result.failed.length} asset(s)`);
        }
        if (result.renamed > 0 || result.failed.length === 0) {
            onClose();
        } else {
            setError(result.error || 'Rename failed');
        }
    };

    return (
        <Modal
            zIndex={zIndex}
            title="Batch rename selected assets"
            open={open}
            onOk={handleOk}
            onCancel={onClose}
            okText={`Rename (${changed})`}
            confirmLoading={saving}
            okButtonProps={{ disabled: !!validation || changed === 0 }}
            destroyOnClose
            width={640}
        >
            <div className="gallery-rename-dialog">
                <div className="gallery-rename-grid">
                    <label>
                        <span>Prefix</span>
                        <Input size="small" value={prefix} onChange={(event) => setPrefix(event.target.value)} placeholder="e.g. scene_###_" />
                    </label>
                    <label>
                        <span>Suffix</span>
                        <Input size="small" value={suffix} onChange={(event) => setSuffix(event.target.value)} placeholder="e.g. _###" />
                    </label>
                    <label>
                        <span>Find (literal)</span>
                        <Input
                            size="small"
                            value={find}
                            onChange={(event) => setFind(event.target.value)}
                            prefix={<SearchOutlined />}
                            placeholder="Text to replace"
                        />
                    </label>
                    <label>
                        <span>Replace with</span>
                        <Input size="small" value={replace} onChange={(event) => setReplace(event.target.value)} placeholder="Replacement" />
                    </label>
                    <label>
                        <span>Start number</span>
                        <InputNumber
                            size="small"
                            min={0}
                            precision={0}
                            value={start}
                            onChange={(value) => setStart(typeof value === 'number' ? value : 0)}
                            style={{ width: '100%' }}
                        />
                    </label>
                </div>
                <Typography.Text type="secondary" className="gallery-settings-hint">
                    The extension is preserved. Runs of # become the counter, zero-padded to their length
                    (### with 7 → 007). Find/replace is a literal match on the name without extension.
                </Typography.Text>
                {generated.length > 0 && (
                    <div className="gallery-rename-preview">
                        {generated.slice(0, 8).map((item) => (
                            <div key={item.url} className="gallery-rename-preview-row">
                                <span title={item.oldName}>{item.oldName}</span>
                                <span>→</span>
                                <strong title={item.newName}>{item.newName}</strong>
                            </div>
                        ))}
                        {generated.length > 8 && (
                            <Typography.Text type="secondary">…and {generated.length - 8} more</Typography.Text>
                        )}
                    </div>
                )}
                {(validation || error) && (
                    <Typography.Text type="danger">{validation || error}</Typography.Text>
                )}
                {!validation && changed === 0 && (
                    <Typography.Text type="secondary">Nothing will change with the current options.</Typography.Text>
                )}
            </div>
        </Modal>
    );
}
