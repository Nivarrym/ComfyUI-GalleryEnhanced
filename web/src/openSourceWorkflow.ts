/**
 * Open an embedded ComfyUI workflow (PNG text chunk or video container tag)
 * in a new workflow tab of the current ComfyUI session.
 */
export async function openWorkflowInNewTab(assetName: string, rawWorkflow: unknown): Promise<void> {
    const workflow = typeof rawWorkflow === 'string'
        ? JSON.parse(rawWorkflow)
        : rawWorkflow;

    const app = (window as any).comfyAPI?.app?.app ?? (window as any).app;
    const manager = app?.extensionManager?.workflow;
    if (!manager || typeof manager.createTemporary !== 'function'
        || typeof manager.openWorkflow !== 'function') {
        throw new Error('The ComfyUI workflow tab API is unavailable');
    }

    const baseName = assetName.replace(/\.[^.]+$/, '') || 'gallery';
    const tab = manager.createTemporary(`Source - ${baseName}.json`, workflow);
    // createTemporary only stores the JSON. Force the workflow object to
    // parse it into an activeState; otherwise openWorkflow can fall back
    // to the currently active graph.
    tab.content = JSON.stringify(workflow);
    tab.originalContent = tab.content;
    await tab.load({ force: true });
    if (!tab.activeState) {
        throw new Error('The workflow could not be parsed');
    }
    const state = tab.activeState;
    await manager.openWorkflow(tab);
    // The workflow store's openWorkflow only switches the active tab;
    // load the parsed state into the canvas explicitly.
    if (typeof app.loadGraphData === 'function') {
        await app.loadGraphData(state, true, true, tab, {
            checkForRerouteMigration: false,
            deferWarnings: true,
            skipAssetScans: false,
        });
    }
}
