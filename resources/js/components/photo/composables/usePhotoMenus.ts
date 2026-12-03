import { computed } from 'vue';
import type { Ref } from 'vue';
import type LayerAdd from '@/components/graphic/LayerAdd.vue';
import type { EditorMenu } from '@/components/graphic/menus';
import { useLayerItems } from '@/components/graphic/useLayerItems';
import type { useLayerWorkspace } from '@/components/graphic/useLayerWorkspace';
import { FILTERS, MOST_FILTERS, newFilter } from '@/lib/graphic/filters';
import type { FilterKind } from '@/lib/graphic/filters';
import { SHAPES } from '@/lib/graphic/layers';
import type { Layers } from '@/lib/graphic/layers';
import type { PaintTool } from '@/lib/graphic/paint';

/**
 * The photo editor's menus along its top: all it can do by name, with its
 * keys, beside where each is in the tools and panels. Only what works is in
 * them; what can't be done just now is faint.
 */
export function usePhotoMenus(options: {
    workspace: ReturnType<typeof useLayerWorkspace>;
    layers: Ref<Layers | null>;
    adding: Ref<InstanceType<typeof LayerAdd> | null>;
    record: (name?: string) => void;
    ready: () => boolean;
    page: () => boolean;
    changed: () => boolean;
    saving: () => boolean;
    replaceable: () => boolean;
    unedited: () => boolean;
    canUndo: Ref<boolean>;
    canRedo: Ref<boolean>;
    zoomed: () => boolean;
    /** The layers brought out on the stage, once they are there. */
    openLayers: () => Promise<void>;
    saveAs: (how: 'new' | 'replace') => void;
    showSaveOptions: () => void;
    close: () => void;
    undo: () => void;
    redo: () => void;
    reset: () => void;
    turnBy: (clockwise: boolean) => void;
    flipAcross: (across: 'x' | 'y') => void;
    pick: (tool: 'crop' | 'hide' | 'mark') => void;
    develop: () => void;
    properties: () => void;
    zoomIn: () => void;
    zoomOut: () => void;
    actualSize: () => void;
    fit: () => void;
}) {
    const { workspace } = options;
    const { selection, cutout, chosen, layerItems, photoFilters } = workspace;
    const items = useLayerItems({
        items: layerItems,
        chosen,
        size: () => options.layers.value?.size ?? { width: 1, height: 1 },
        settle: () => options.record(),
    });

    /** With the layers out first: choosing and painting are done there. */
    const inLayers = (what: () => unknown) => async () => {
        await options.openLayers();
        await what();
    };
    const touchUp = (id: PaintTool) =>
        inLayers(() => {
            chosen.value = null;
            workspace.takeUp({ kind: 'paint', id });
        });

    /** A filter put on the chosen picture or paint layer, or on the photo. */
    const addFilter = (kind: FilterKind) =>
        inLayers(() => {
            const layer = items.layer.value;

            if (layer?.kind === 'picture' || layer?.kind === 'paint') {
                items.changeChosen({
                    filters: [...(layer.filters ?? []), newFilter(kind)],
                });
            } else {
                chosen.value = null;
                photoFilters.value = [
                    ...(photoFilters.value ?? []),
                    newFilter(kind),
                ];
                options.record();
            }

            options.properties();
        });

    return computed<EditorMenu[]>(() => {
        const layer = items.layer.value;
        const has = selection.has.value;
        const ready = options.ready();
        const masked = !!options.layers.value?.photoMask;
        const stack = layerItems.value;
        const filters =
            layer?.kind === 'picture' || layer?.kind === 'paint'
                ? layer.filters
                : photoFilters.value;

        return [
            {
                label: 'File',
                items: [
                    {
                        label: 'Save as a new picture',
                        off: !ready || !options.changed() || options.saving(),
                        run: () => options.saveAs('new'),
                    },
                    {
                        label: 'Replace this picture',
                        off:
                            !ready ||
                            !options.changed() ||
                            !options.replaceable() ||
                            options.saving(),
                        run: () => options.saveAs('replace'),
                    },
                    {
                        label: 'Size and format…',
                        off: !ready,
                        run: options.showSaveOptions,
                    },
                    '-',
                    {
                        label: options.page() ? 'Back' : 'Close',
                        keys: options.page() ? undefined : 'Esc',
                        run: options.close,
                    },
                ],
            },
            {
                label: 'Edit',
                items: [
                    {
                        label: 'Undo',
                        keys: 'Ctrl+Z',
                        off: !options.canUndo.value,
                        run: options.undo,
                    },
                    {
                        label: 'Redo',
                        keys: 'Ctrl+Shift+Z',
                        off: !options.canRedo.value,
                        run: options.redo,
                    },
                    '-',
                    {
                        label: 'Back to the original',
                        off: !ready || options.unedited(),
                        run: options.reset,
                        test: 'photo-reset',
                    },
                ],
            },
            {
                label: 'Image',
                items: [
                    {
                        label: 'Crop and straighten',
                        off: !ready,
                        run: () => options.pick('crop'),
                    },
                    {
                        label: 'Turn left',
                        off: !ready,
                        run: () => options.turnBy(false),
                    },
                    {
                        label: 'Turn right',
                        off: !ready,
                        run: () => options.turnBy(true),
                    },
                    {
                        label: 'Flip left to right',
                        off: !ready,
                        run: () => options.flipAcross('x'),
                    },
                    {
                        label: 'Flip upside down',
                        off: !ready,
                        run: () => options.flipAcross('y'),
                    },
                    '-',
                    {
                        label: 'Light and colour',
                        off: !ready,
                        run: options.develop,
                    },
                    {
                        label: 'Hide part of it',
                        off: !ready,
                        run: () => options.pick('hide'),
                    },
                    {
                        label: 'Number, label and point at things',
                        off: !ready,
                        run: () => options.pick('mark'),
                    },
                ],
            },
            {
                label: 'Layer',
                items: [
                    {
                        label: 'Add words',
                        off: !ready || items.full.value,
                        run: () => options.adding.value?.addText(),
                    },
                    {
                        label: 'Add a shape',
                        off: !ready || items.full.value,
                        items: SHAPES.map((each) => ({
                            label: each.label,
                            run: () => options.adding.value?.addShape(each.id),
                        })),
                    },
                    {
                        label: 'Add a picture from the Drive…',
                        off: !ready || items.full.value,
                        run: () => options.adding.value?.pickFromDrive(),
                    },
                    {
                        label: 'Upload a picture…',
                        off: !ready || items.full.value,
                        run: () => options.adding.value?.pickUpload(),
                    },
                    '-',
                    {
                        label: 'Copy it',
                        keys: 'Ctrl+J',
                        off: !layer || items.full.value,
                        run: () => layer && items.duplicate(layer.id),
                    },
                    {
                        label: 'Take it away',
                        keys: 'Delete',
                        off: !layer,
                        run: () => layer && items.remove(layer.id),
                    },
                    {
                        label: 'Higher',
                        off: !layer || stack[stack.length - 1]?.id === layer.id,
                        run: () => layer && items.move(layer.id, 1),
                    },
                    {
                        label: 'Lower',
                        off: !layer || stack[0]?.id === layer.id,
                        run: () => layer && items.move(layer.id, -1),
                    },
                    '-',
                    {
                        label: 'Take its mask off',
                        off: layer ? !layer.mask : !masked,
                        run: selection.unmask,
                    },
                ],
            },
            {
                label: 'Select',
                items: [
                    {
                        label: 'All',
                        keys: 'Ctrl+A',
                        off: !ready,
                        run: inLayers(selection.all),
                    },
                    {
                        label: 'None',
                        keys: 'Ctrl+D',
                        off: !has,
                        run: selection.none,
                    },
                    {
                        label: 'The rest',
                        keys: 'Ctrl+Shift+I',
                        off: !ready,
                        run: inLayers(selection.flip),
                    },
                    '-',
                    {
                        label: 'Copy to a layer',
                        keys: 'Ctrl+J',
                        off: !has,
                        run: () => selection.copyOut(false),
                    },
                    {
                        label: 'Cut to a layer',
                        keys: 'Ctrl+Shift+J',
                        off: !has,
                        run: () => selection.copyOut(true),
                    },
                    {
                        label: 'Hide it',
                        keys: 'Delete',
                        off: !has,
                        run: selection.hide,
                    },
                    {
                        label: 'Keep only it',
                        off: !has,
                        run: selection.keepOnly,
                    },
                ],
            },
            {
                label: 'Filter',
                items: FILTERS.map((each) => ({
                    label: each.label,
                    off: !ready || (filters?.length ?? 0) >= MOST_FILTERS,
                    run: addFilter(each.kind),
                })),
            },
            {
                label: 'Extras',
                items: [
                    ...(cutout.on
                        ? ([
                              {
                                  label: 'Remove background',
                                  off: !ready || cutout.busy.value,
                                  run: inLayers(() => {
                                      options.properties();

                                      return cutout.remove();
                                  }),
                              },
                          ] as const)
                        : []),
                    {
                        label: 'Show again what is hidden',
                        keys: 'Shift+E',
                        off: !masked,
                        run: touchUp('restore'),
                    },
                    {
                        label: 'Hide more',
                        keys: 'E',
                        off: !masked,
                        run: touchUp('eraser'),
                    },
                    '-',
                    {
                        label: 'Red eye',
                        keys: 'Shift+J',
                        off: !ready,
                        run: inLayers(() =>
                            workspace.takeUp({ kind: 'paint', id: 'redeye' }),
                        ),
                    },
                ],
            },
            {
                label: 'View',
                items: [
                    {
                        label: 'Zoom in',
                        keys: 'Ctrl+=',
                        off: !ready,
                        run: options.zoomIn,
                    },
                    {
                        label: 'Zoom out',
                        keys: 'Ctrl+−',
                        off: !options.zoomed(),
                        run: options.zoomOut,
                    },
                    {
                        label: 'Actual size',
                        off: !ready,
                        run: options.actualSize,
                    },
                    {
                        label: 'Fit',
                        keys: 'Ctrl+0',
                        off: !options.zoomed(),
                        run: options.fit,
                    },
                ],
            },
        ];
    });
}
