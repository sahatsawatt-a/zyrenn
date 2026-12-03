import { computed, ref, watch } from 'vue';
import type { useLayerWorkspace } from './useLayerWorkspace';

type Workspace = ReturnType<typeof useLayerWorkspace>;
type HandTool = Workspace['handTools'][number];

// Tools alike share one button down the side, as other editors have them:
// the one last in hand of each is the one it takes up, and the bar over the
// picture has the others.

const FAMILIES: { id: string; label: string; tools: string[] }[] = [
    { id: 'move', label: 'Move layers', tools: ['select-tool-move'] },
    {
        id: 'box',
        label: 'Choose a box or an ellipse',
        tools: ['select-tool-box', 'select-tool-ellipse'],
    },
    {
        id: 'lasso',
        label: 'Choose by drawing or clicking round it',
        tools: ['select-tool-lasso', 'select-tool-polygon'],
    },
    {
        id: 'wand',
        label: 'Choose what is alike, or a colour',
        tools: ['select-tool-wand', 'select-tool-colour'],
    },
    {
        id: 'eyedropper',
        label: 'Eyedropper',
        tools: ['paint-tool-eyedropper'],
    },
    {
        id: 'heal',
        label: 'Spot healing and red eye',
        tools: ['paint-tool-heal', 'paint-tool-redeye'],
    },
    { id: 'brush', label: 'Brush', tools: ['paint-tool-brush'] },
    { id: 'clone', label: 'Clone stamp', tools: ['paint-tool-clone'] },
    {
        id: 'eraser',
        label: 'Eraser, and show again',
        tools: ['paint-tool-eraser', 'paint-tool-restore'],
    },
    {
        id: 'fill',
        label: 'Paint bucket and gradient',
        tools: ['paint-tool-bucket', 'paint-tool-gradient'],
    },
    {
        id: 'light',
        label: 'Dodge and burn',
        tools: ['paint-tool-dodge', 'paint-tool-burn'],
    },
    {
        id: 'blur',
        label: 'Blur, sharpen and smudge',
        tools: ['paint-tool-blur', 'paint-tool-sharpen', 'paint-tool-smudge'],
    },
];

export function useToolFamilies(workspace: Workspace) {
    const { handTools, holding, takeUp, testId, keyName } = workspace;
    const toolOf = (id: string) =>
        handTools.find((each) => testId(each.hand) === id)!;

    const families = FAMILIES.map((each) => ({
        ...each,
        tools: each.tools.map(toolOf),
    }));
    type Family = (typeof families)[number];

    /** The tool in hand, and the family it is of. */
    const held = computed<HandTool>(
        () => handTools.find((each) => holding(each.hand)) ?? handTools[0],
    );
    const heldFamily = computed<Family>(
        () =>
            families.find((each) => each.tools.includes(held.value)) ??
            families[0],
    );

    /** Of each family, the tool last in hand. */
    const last = ref<Record<string, string>>({});
    watch(
        held,
        (now) => {
            last.value = {
                ...last.value,
                [heldFamily.value.id]: testId(now.hand),
            };
        },
        { immediate: true },
    );
    const frontOf = (family: Family): HandTool =>
        family.tools.find(
            (each) => testId(each.hand) === last.value[family.id],
        ) ?? family.tools[0];

    const keysOf = (family: Family) => {
        const key = keyName(family.tools[0]);

        return key ? `${family.label} (${key})` : family.label;
    };

    return { families, held, heldFamily, frontOf, keysOf, takeUp, testId };
}
