<script setup lang="ts">
import { router } from '@inertiajs/vue3';
import { Download, HardDrive, LoaderCircle, Scissors } from '@lucide/vue';
import { computed, ref, shallowRef, watch } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { useMediaViewer } from '@/composables/useMediaViewer';
import { uploadToDrive } from '@/lib/drive';
import { owned } from '@/lib/projects';
import { store as cadStore } from '@/routes/cad';
import { store as projectCadStore } from '@/routes/projects/cad';
import type { DesignPlan } from '../composables/useDesign';
import type { ToMake } from './make';
import { madeName, sheetMaterial } from './make';

// What of a design is made rather than bought (#157), each part on its
// own, laid flat to print: as one 3MF of named parts for a slicer, a zip of
// STLs, or one STL; and the plates thin enough to cut sent to a new Laser
// CAD drawing, outlines and holes, one drawing for each thickness.
const props = defineProps<{ plan: DesignPlan }>();
const open = defineModel<boolean>('open', { default: false });

const viewer = useMediaViewer();
const parts = shallowRef<ToMake[]>([]);
const working = ref(false);
const busy = ref(false);

watch(open, async (now) => {
    if (!now) {
        return;
    }

    working.value = true;
    parts.value = [];

    try {
        const { partsToMake } = await import('./make');
        parts.value = await partsToMake(
            props.plan.worked.value.parts,
            props.plan.mmPerUnit.value,
            props.plan.components.value,
        );
    } catch (error) {
        toast.error((error as Error).message || 'Its parts couldn’t be built.');
    } finally {
        working.value = false;
    }
});

const title = () => props.plan.title.value || 'Design';
const safe = (name: string) => name.replace(/[\\/:*?"<>|]+/g, '-').trim();
const size = (made: ToMake) =>
    made.size.map((n) => Math.round(n * 10) / 10).join(' × ');

/** The plates, by how thick: a drawing for each. */
const sheets = computed(() => {
    const by = new Map<number, ToMake[]>();

    for (const made of parts.value) {
        if (made.plate) {
            by.set(made.plate.thickness, [
                ...(by.get(made.plate.thickness) ?? []),
                made,
            ]);
        }
    }

    return [...by.entries()]
        .sort(([a], [b]) => a - b)
        .map(([thickness, plates]) => ({
            thickness,
            plates,
            count: plates.reduce((sum, plate) => sum + plate.count, 0),
        }));
});

const save = (file: File) => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
};

const oneStl = async (made: ToMake) => {
    const { toStl } = await import('../engine/export');
    save(
        new File(
            [toStl(made.mesh, madeName(made))],
            `${safe(`${title()} - ${madeName(made)}`)}.stl`,
            { type: 'model/stl' },
        ),
    );
};

const zipOfStls = async () => {
    busy.value = true;

    try {
        const { partsZip } = await import('../engine/export');
        save(
            await partsZip(
                parts.value.map((made) => ({
                    name: madeName(made),
                    mesh: made.mesh,
                })),
                `${title()} parts to make`,
            ),
        );
    } finally {
        busy.value = false;
    }
};

const threeMfToDrive = async () => {
    busy.value = true;

    try {
        const { partsTo3mf } = await import('../engine/export');
        const stored = await uploadToDrive(
            await partsTo3mf(
                parts.value.map((made) => ({
                    name: madeName(made),
                    mesh: made.mesh,
                })),
                `${title()} parts to make`,
            ),
        );
        toast.success(`${stored.name} is in the Drive.`, {
            action: {
                label: 'Look at it',
                onClick: () =>
                    viewer.open([
                        { type: 'model', src: stored.url, title: stored.name },
                    ]),
            },
        });
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        busy.value = false;
    }
};

const toLaser = async (sheet: (typeof sheets.value)[number]) => {
    busy.value = true;
    const { drawingOf } = await import('./laser');
    const drawing = drawingOf(
        sheets.value.length > 1
            ? `${title()}, plates ${sheet.thickness} mm`
            : `${title()}, plates`,
        sheet.plates.map((made) => ({
            name: made.name,
            count: made.count,
            outline: made.plate!.outline,
        })),
        sheet.thickness,
        sheetMaterial(sheet.plates[0].color),
    );

    router.post(owned(cadStore, projectCadStore).url(), drawing, {
        onError: (errors) =>
            toast.error(
                Object.values(errors)[0] || 'The drawing couldn’t be made.',
            ),
        onFinish: () => (busy.value = false),
    });
};
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent
            class="flex max-h-[90dvh] flex-col sm:max-w-xl"
            data-test="parts-to-make"
            :data-count="parts.length"
        >
            <DialogHeader>
                <DialogTitle>Parts to make</DialogTitle>
                <DialogDescription>
                    Each part that isn’t bought, laid flat on its biggest face
                    to print. Copies are made once, counted.
                </DialogDescription>
            </DialogHeader>

            <div
                v-if="working"
                class="text-muted-foreground flex items-center gap-2 text-sm"
            >
                <LoaderCircle class="size-4 animate-spin" /> Building each part…
            </div>
            <p v-else-if="!parts.length" class="text-muted-foreground text-sm">
                Everything in it is bought: there is nothing to make.
            </p>

            <ul v-else class="-mx-1 min-h-0 overflow-y-auto">
                <li
                    v-for="(made, i) in parts"
                    :key="made.name"
                    class="flex items-center gap-2 rounded-md px-1 py-1 text-sm"
                    :data-test="`make-part-${i}`"
                    :data-name="madeName(made)"
                    :data-plate="made.plate ? made.plate.thickness : ''"
                    :data-holes="
                        made.plate ? made.plate.outline.length - 1 : ''
                    "
                >
                    <span class="min-w-0 flex-1 truncate">
                        <span class="font-medium">{{ made.name }}</span>
                        <span
                            v-if="made.count > 1"
                            class="text-muted-foreground"
                        >
                            × {{ made.count }}</span
                        >
                    </span>
                    <span
                        v-if="made.plate"
                        class="bg-muted rounded px-1.5 py-0.5 text-xs"
                        >{{ made.plate.thickness }} mm plate</span
                    >
                    <span
                        class="text-muted-foreground hidden text-xs tabular-nums sm:inline"
                        >{{ size(made) }} mm</span
                    >
                    <Button
                        size="icon"
                        variant="ghost"
                        class="size-8"
                        :aria-label="`Download ${madeName(made)} as STL`"
                        :data-test="`make-stl-${i}`"
                        @click="oneStl(made)"
                    >
                        <Download class="size-4" />
                    </Button>
                </li>
            </ul>

            <div v-if="parts.length" class="flex flex-wrap gap-2">
                <Button
                    size="sm"
                    :disabled="busy"
                    data-test="make-3mf-drive"
                    @click="threeMfToDrive"
                >
                    <HardDrive class="size-4" /> 3MF to the Drive
                </Button>
                <Button
                    size="sm"
                    variant="outline"
                    :disabled="busy"
                    data-test="make-stl-zip"
                    @click="zipOfStls"
                >
                    <Download class="size-4" /> STLs in a zip
                </Button>
                <Button
                    v-for="sheet in sheets"
                    :key="sheet.thickness"
                    size="sm"
                    variant="outline"
                    :disabled="busy"
                    :data-test="`make-laser-${sheet.thickness}`"
                    @click="toLaser(sheet)"
                >
                    <Scissors class="size-4" /> To Laser CAD:
                    {{ sheet.count }}
                    {{ sheet.count > 1 ? 'plates' : 'plate' }},
                    {{ sheet.thickness }} mm
                </Button>
            </div>
        </DialogContent>
    </Dialog>
</template>
