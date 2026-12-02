import type { FileDetails } from './types';

export type GalleryGraphAssetType = 'image' | 'media' | 'audio';

export interface GalleryGraphImage {
    url: string;
    name: string;
    type: GalleryGraphAssetType;
}

export interface GalleryGraphResult {
    ok: boolean;
    added: number;
    error?: string;
    nodes?: any[];
}

const NODE_CONFIG: Record<GalleryGraphAssetType, { type: string; widget: string }> = {
    image: { type: 'LoadImageFromGallery', widget: 'image' },
    media: { type: 'LoadVideoFromGallery', widget: 'video' },
    audio: { type: 'LoadAudioFromGallery', widget: 'audio' },
};
const STATIC_PREFIX = '/static_gallery/';

// File widgets are matched by node type when it is a known loader, and otherwise
// by the file types listed in their combo options. This keeps Replace working
// for standard ComfyUI loaders, gallery loaders and third-party loader nodes.
const ASSET_EXTENSIONS: Record<GalleryGraphAssetType, ReadonlySet<string>> = {
    image: new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tif', '.tiff', '.avif']),
    media: new Set(['.mp4', '.webm', '.mov', '.mkv', '.avi', '.m4v', '.mpg', '.mpeg']),
    audio: new Set(['.wav', '.mp3', '.m4a', '.flac', '.ogg', '.aac', '.opus', '.wma', '.aiff']),
};

const FILE_WIDGET_NAMES: Record<GalleryGraphAssetType, ReadonlySet<string>> = {
    image: new Set(['image', 'image_path', 'image_file']),
    media: new Set(['video', 'video_path', 'video_file', 'videofile', 'file', 'filename', 'path']),
    audio: new Set(['audio', 'audio_path', 'audio_file', 'audiofile', 'file', 'filename', 'path']),
};

const UPLOAD_TYPES: Record<GalleryGraphAssetType, string> = {
    image: 'image',
    media: 'video',
    audio: 'audio',
};

const KNOWN_LOADER_WIDGETS: Record<string, Partial<Record<GalleryGraphAssetType, string[]>>> = {
    LoadImage: { image: ['image'] },
    LoadImageMask: { image: ['image'] },
    LoadImageOutput: { image: ['image'] },
    LoadImageFromGallery: { image: ['image'] },
    LoadVideo: { media: ['file'] },
    LoadVideoFromGallery: { media: ['video'] },
    LoadAudio: { audio: ['audio'] },
    LoadAudioFromGallery: { audio: ['audio'] },
};

/**
 * Convert a gallery URL (relative to the currently selected gallery root) to a
 * path relative to ComfyUI's output directory, which is what the Load Image From
 * Gallery node stores in its combo widget.
 */
export function toOutputRelativePath(imageUrl: string, relativePath: string): string {
    let relative = decodeURIComponent(imageUrl.split('?')[0]);
    if (relative.startsWith(STATIC_PREFIX)) {
        relative = relative.slice(STATIC_PREFIX.length);
    } else {
        relative = relative.replace(/^\/+/, '');
    }

    let root = (relativePath || './').replace(/\\/g, '/').trim();
    root = root.replace(/^\.\/+/, '').replace(/^\/+/, '').replace(/\/+$/, '');
    if (root && root !== '.') {
        relative = `${root}/${relative}`;
    }
    return relative.replace(/\/+/g, '/').replace(/^\/+/, '');
}

function getGraphApi() {
    const comfy = (window as any).comfyAPI?.app?.app ?? (window as any).app;
    const liteGraph = (window as any).LiteGraph;
    if (!comfy || !liteGraph) return null;

    const canvas = comfy.canvas;
    const graphs = [
        canvas?.subgraph?.graph,
        canvas?.subgraph,
        canvas?.graph,
        comfy.graph,
    ];
    const graph = graphs.find((candidate) => candidate && typeof candidate.add === 'function');
    if (!graph) return null;
    return { comfy, liteGraph, canvas, graph };
}

function graphInsertionPoint(canvas: any): [number, number] {    try {
        const element = canvas?.canvas;
        if (element && typeof canvas.convertOffsetToCanvas === 'function') {
            const rect = element.getBoundingClientRect();
            const point = canvas.convertOffsetToCanvas([rect.width / 2, rect.height / 2]);
            if (point && point.length === 2
                && Number.isFinite(point[0]) && Number.isFinite(point[1])) {
                return [point[0], point[1]];
            }
        }
    } catch {
        // Fall through to the last mouse position.
    }
    if (canvas?.graph_mouse && Array.isArray(canvas.graph_mouse)) {
        return [canvas.graph_mouse[0], canvas.graph_mouse[1]];
    }
    return [200, 200];
}

function findFreeInsertionPoint(
    graph: any,
    canvas: any,
    start: [number, number],
    count: number,
    width: number,
    height: number,
): [number, number] {
    const existing = graph?._nodes ?? graph?.nodes ?? [];
    const collides = (x: number, y: number) => Array.from({ length: count }, (_, index) => [
        x + (index % 3) * (width + 28),
        y + Math.floor(index / 3) * (height + 28),
    ]).some(([px, py]) => existing.some((node: any) => {
        if (!Array.isArray(node?.pos)) return false;
        const nodeWidth = node.size?.[0] ?? width;
        const nodeHeight = node.size?.[1] ?? height;
        return Math.abs(node.pos[0] - px) < nodeWidth + 20
            && Math.abs(node.pos[1] - py) < nodeHeight + 20;
    }));

    // Prefer a free slot inside the currently visible viewport. Shifting to the
    // right forever can place the node off-screen or under the side panel.
    const visible = canvas?.ds?.visible_area;
    if (visible && visible.length === 4
        && Number.isFinite(visible[0]) && Number.isFinite(visible[1])
        && Number.isFinite(visible[2]) && Number.isFinite(visible[3])) {
        const [vx, vy, vw, vh] = visible;
        const marginX = 80;
        const marginY = 100;
        const stepX = width + 28;
        const stepY = height + 28;
        const columns = Math.max(1, Math.floor((vw - marginX * 2 + 28) / stepX));
        const rows = Math.max(1, Math.floor((vh - marginY * 2 + 28) / stepY));
        for (let row = 0; row < rows; row += 1) {
            for (let column = 0; column < columns; column += 1) {
                const x = vx + marginX + column * stepX;
                const y = vy + marginY + row * stepY;
                const right = x + Math.min(3, count) * stepX;
                const bottom = y + Math.ceil(count / 3) * stepY;
                if (right > vx + vw - 20 || bottom > vy + vh - 20) continue;
                if (!collides(x, y)) return [x, y];
            }
        }
        // Nothing free in view: put the group in the middle of the viewport
        // instead of pushing it off-screen or under the side panel.
        return [
            vx + vw / 2 - Math.min(3, count) * stepX / 2,
            vy + vh / 2 - Math.ceil(count / 3) * stepY / 2,
        ];
    }

    return start;
}

/**
 * Add one Load Image From Gallery node per image to the graph that is currently
 * active (including subgraphs). Returns a partial-success result when some nodes
 * could not be created.
 */
export function addGalleryImagesToGraph(
    images: GalleryGraphImage[],
    relativePath: string,
): GalleryGraphResult {
    if (images.length === 0) {
        return { ok: false, added: 0, error: 'No images selected' };
    }

    const api = getGraphApi();
    if (!api) {
        return {
            ok: false,
            added: 0,
            error: 'ComfyUI graph API is unavailable. Reload ComfyUI and try again.',
        };
    }

    const [baseX, baseY] = findFreeInsertionPoint(
        api.graph,
        api.canvas,
        graphInsertionPoint(api.canvas),
        images.length,
        320,
        160,
    );
    let added = 0;
    let lastAddedNode: any = null;
    const addedNodes: any[] = [];
    const failures: string[] = [];

    images.forEach((image, index) => {
        const config = NODE_CONFIG[image.type];
        if (!config) {
            failures.push(`Unsupported gallery asset type: ${image.type}`);
            return;
        }
        let node: any = null;
        try {
            node = api.liteGraph.createNode(config.type);
        } catch (error) {
            failures.push(String(error));
            return;
        }
        if (!node) {
            failures.push(`Node type ${config.type} is not registered`);
            return;
        }

        try {
            api.graph.add(node);

            const imagePath = toOutputRelativePath(image.url, relativePath);
            const widgetValue = image.type === 'image' ? `${imagePath} [output]` : imagePath;
            const widget = node.widgets?.find((item: any) => item.name === config.widget);
            if (widget) {
                const values = widget.options?.values;
                if (Array.isArray(values) && !values.includes(widgetValue)) {
                    try {
                        values.push(widgetValue);
                    } catch {
                        // A read-only combo still accepts the current value.
                    }
                }
                widget.value = widgetValue;
                try {
                    widget.callback?.(widgetValue, api.canvas, node, {}, {});
                } catch {
                    // Preview installation below is the authoritative update.
                }
            }
            (window as any).__galleryAttachImagePreview?.(node);

            const width = node.size?.[0] ?? 320;
            const height = node.size?.[1] ?? 120;
            // Keep the registered title ("Load Image From Gallery"). Overriding
            // it with the filename made the same node look like a second,
            // unnamed node type in the graph.
            node.pos = [
                baseX + (index % 3) * (width + 28),
                baseY + Math.floor(index / 3) * (height + 28),
            ];
            added += 1;
            lastAddedNode = node;
            addedNodes.push(node);
        } catch (error) {
            try {
                api.graph.remove(node);
            } catch {
                // Ignore cleanup failures.
            }
            failures.push(String(error));
        }
    });

    try {
        api.graph.setDirtyCanvas?.(true, true);
        api.graph.change?.();
        api.canvas?.setDirty?.(true, true);
        if (lastAddedNode) {
            api.canvas?.selectNode?.(lastAddedNode, false);
        }
    } catch {
        // The graph still contains the nodes even if a redraw request fails.
    }

    if (added === 0) {
        return {
            ok: false,
            added,
            error: failures[0] || 'Could not create a Load Image From Gallery node',
        };
    }
    return { ok: true, added, nodes: addedNodes };
}

export function galleryImagesFromSelection(images: FileDetails[], selectedUrls: string[]): GalleryGraphImage[] {
    const byUrl = new Map(images.map((image) => [image.url, image]));
    return selectedUrls
        .map((url) => byUrl.get(url))
        .filter((image): image is FileDetails => !!image && (
            image.type === 'image' || image.type === 'media' || image.type === 'audio'
        ))
        .map((image) => ({
            url: image.url,
            name: image.name,
            type: image.type as GalleryGraphAssetType,
        }));
}

function selectedGraphNodes(canvas: any): any[] {
    if (canvas?.selectedItems instanceof Set) {
        return Array.from(canvas.selectedItems);
    }
    if (Array.isArray(canvas?.selectedItems)) {
        return canvas.selectedItems;
    }
    if (canvas?.selected_nodes && typeof canvas.selected_nodes === 'object') {
        return Object.values(canvas.selected_nodes);
    }
    return [];
}

function extensionOf(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const clean = value.replace(/\s*\[(input|output|temp)\]\s*$/i, '').trim();
    const dot = clean.lastIndexOf('.');
    if (dot < 0 || dot === clean.length - 1) return null;
    const extension = clean.slice(dot).toLowerCase();
    return /^[.][a-z0-9]+$/.test(extension) ? extension : null;
}

function widgetValues(widget: any): string[] | null {
    const values = widget?.options?.values ?? widget?.options?.options;
    return Array.isArray(values) ? values : null;
}

function nodeInputDefinitions(node: any): Record<string, any> {
    const data = node?.constructor?.nodeData ?? node?.nodeData;
    const inputs = data?.input;
    return { ...(inputs?.required ?? {}), ...(inputs?.optional ?? {}) };
}

function definitionSupportsAsset(definition: any, assetType: GalleryGraphAssetType): boolean {
    if (!definition) return false;
    const declaredType = Array.isArray(definition) ? definition[0] : undefined;
    const options = Array.isArray(definition) ? definition[1] : undefined;
    if (options?.image_upload === true || options?.image_folder) {
        return assetType === 'image';
    }
    const upload = options?.upload;
    if (upload === true) return true;
    if (typeof upload === 'string' && upload.toLowerCase() === UPLOAD_TYPES[assetType]) return true;
    if (Array.isArray(declaredType)) {
        return declaredType.some((value) => {
            const extension = extensionOf(value);
            return !!extension && ASSET_EXTENSIONS[assetType].has(extension);
        });
    }
    return false;
}

// A definition can describe a file widget without matching the current asset
// type (for example a video uploader while an image is being replaced). In that
// case the widget-name fallback must not claim it.
function definitionHasFileHint(definition: any): boolean {
    if (!definition) return false;
    const declaredType = Array.isArray(definition) ? definition[0] : undefined;
    const options = Array.isArray(definition) ? definition[1] : undefined;
    if (options?.image_upload === true || options?.image_folder || options?.upload) return true;
    if (options?.remote?.route && /\/files\//i.test(String(options.remote.route))) return true;
    if (Array.isArray(declaredType)) {
        return declaredType.some((value) => !!extensionOf(value));
    }
    return false;
}

function nodeLooksLikeLoader(node: any): boolean {
    const data = node?.constructor?.nodeData ?? node?.nodeData;
    const label = data?.name ?? data?.display_name ?? node?.type ?? node?.title ?? '';
    const category = data?.category ?? '';
    return /load|import|open|input|file/i.test(String(label))
        || /load|import|input|file/i.test(String(category));
}

function findAssetLoaderWidgets(node: any, assetType: GalleryGraphAssetType): any[] {
    const widgets = Array.isArray(node?.widgets) ? node.widgets : [];
    if (widgets.length === 0) return [];

    const known = KNOWN_LOADER_WIDGETS[String(node?.type ?? '')];
    if (known?.[assetType]) {
        const named = known[assetType]
            .map((name) => widgets.find((widget: any) => String(widget?.name) === name))
            .filter(Boolean);
        if (named.length > 0) return named;
    }

    const definitions = nodeInputDefinitions(node);
    const loaderLike = nodeLooksLikeLoader(node);
    const extensions = ASSET_EXTENSIONS[assetType];
    const fileNames = FILE_WIDGET_NAMES[assetType];
    const found: any[] = [];
    for (const widget of widgets) {
        const name = String(widget?.name ?? '');
        const values = widgetValues(widget);
        const definition = definitions[name];
        if (definitionSupportsAsset(definition, assetType)) {
            found.push(widget);
            continue;
        }
        if (values && values.some((value) => {
            const extension = extensionOf(value);
            return !!extension && extensions.has(extension);
        })) {
            found.push(widget);
            continue;
        }
        // Only use the widget-name heuristic when the schema does not already
        // describe a different kind of file widget.
        if (!definitionHasFileHint(definition)
            && values
            && loaderLike
            && fileNames.has(name.toLowerCase())) {
            found.push(widget);
        }
    }
    return found;
}

function applyWidgetValue(node: any, widget: any, value: string, canvas: any) {
    const values = widgetValues(widget);
    if (Array.isArray(values) && !values.includes(value)) {
        try {
            values.push(value);
        } catch {
            // A read-only combo still accepts the current value.
        }
    }
    widget.value = value;
    try {
        widget.callback?.(value, canvas, node, {}, {});
    } catch {
        // The preview installer below is authoritative for images.
    }
}

export interface GalleryGraphReplaceResult {
    ok: boolean;
    replaced: number;
    skipped: number;
    error?: string;
    nodes?: any[];
}

const ASSET_TYPE_LABEL: Record<GalleryGraphAssetType, string> = {
    image: 'image',
    media: 'video',
    audio: 'audio',
};

/**
 * Replace the asset on every selected graph node that loads the matching data
 * type. Works for the gallery loaders, standard ComfyUI loaders (LoadImage,
 * LoadVideo, LoadAudio) and third-party loader nodes; never creates a node and
 * never changes node titles.
 */
export function replaceSelectedGalleryNodes(
    image: GalleryGraphImage,
    relativePath: string,
): GalleryGraphReplaceResult {
    const api = getGraphApi();
    if (!api) {
        return {
            ok: false,
            replaced: 0,
            skipped: 0,
            error: 'ComfyUI graph API is unavailable. Reload ComfyUI and try again.',
        };
    }

    const selected = selectedGraphNodes(api.canvas).filter((node) => node && typeof node === 'object');
    if (selected.length === 0) {
        return {
            ok: false,
            replaced: 0,
            skipped: 0,
            error: 'Select at least one node on the graph',
        };
    }

    const assetPath = toOutputRelativePath(image.url, relativePath);
    // ComfyUI resolves [output] annotations in file widgets, so the same value
    // works for standard loaders and the gallery loaders.
    const widgetValue = `${assetPath} [output]`;
    const replacedNodes: any[] = [];
    let skipped = 0;
    for (const node of selected) {
        const widgets = findAssetLoaderWidgets(node, image.type);
        if (widgets.length === 0) {
            skipped += 1;
            continue;
        }
        try {
            widgets.forEach((widget) => applyWidgetValue(node, widget, widgetValue, api.canvas));
            if (image.type === 'image') {
                (window as any).__galleryAttachImagePreview?.(node);
            }
            replacedNodes.push(node);
        } catch {
            skipped += 1;
        }
    }

    if (replacedNodes.length === 0) {
        return {
            ok: false,
            replaced: 0,
            skipped,
            error: `Selected node${selected.length === 1 ? ' does' : 's do'} not load ${ASSET_TYPE_LABEL[image.type]} assets`,
        };
    }

    try {
        api.graph.setDirtyCanvas?.(true, true);
        api.graph.change?.();
        api.canvas?.setDirty?.(true, true);
    } catch {
        // The nodes are updated even if a redraw request fails.
    }
    return { ok: true, replaced: replacedNodes.length, skipped, nodes: replacedNodes };
}
