import type { ManifoldToplevel } from 'manifold-3d/manifold';
import { onThisPage } from '@/lib/onThisPage';

// Manifold, the solid-geometry engine (WebAssembly, about 1 MB): fetched the
// first time a design is built, then kept for the page. Round things are cut
// into sides no more than 6° apart, or 0.4 mm (buildDesign sets that in the
// design's own units), so a small post stays light and a large one round.
let loading: Promise<ManifoldToplevel> | null = null;

export function loadManifold(): Promise<ManifoldToplevel> {
    loading ??= (async () => {
        const { default: Module } = await import('manifold-3d/manifold');
        // In the browser the engine comes from where Vite put it, on the
        // page's own address (the renderer pictures designs for MCP); under
        // Node (the unit tests) it is found beside its script
        const where =
            typeof window === 'undefined'
                ? undefined
                : onThisPage(
                      (await import('manifold-3d/manifold.wasm?url')).default,
                  );
        const wasm = await Module(
            where ? { locateFile: () => where } : undefined,
        );
        wasm.setup();
        wasm.setMinCircularAngle(6);

        return wasm;
    })();

    loading.catch(() => (loading = null));

    return loading;
}
