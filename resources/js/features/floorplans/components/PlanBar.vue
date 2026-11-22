<script setup lang="ts">
// A floor plan's own bar on its page (#140): the house in 3D on its own page;
// the plan out -- printed or as a PDF at a true scale, SVG, DXF for CAD, IFC
// for architects' programs, Sweet Home 3D -- and in: a sample house to start
// from, or a DXF drawing laid under the plan to trace.
import { router } from '@inertiajs/vue3';
import { Download, FileUp, House, LoaderCircle, Printer } from '@lucide/vue';
import { computed, ref } from 'vue';
import { toast } from 'vue-sonner';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { useBoard } from '@/features/boards/canvas/useBoard';
import type { Item } from '@/features/boards/model/items';
import { deliver } from '@/lib/exporting';
import { show as houseShow } from '@/routes/houses';
import { update } from '@/routes/floorplans';
import type { PlanSettings } from '../model';
import { isPlanKind, settingsOf } from '../model';
import { SAMPLES, sampleItems } from '../samples';

const props = defineProps<{
    refId: string;
    plan: Partial<PlanSettings>;
    board: ReturnType<typeof useBoard> | null;
    title: string;
    canChange: boolean;
    /** The storey drawn on just now, for what goes out a storey at a time. */
    storey?: string;
}>();

const busy = ref<string | null>(null);
const items = () => props.board?.items.value ?? [];
const empty = computed(() => !items().some((item) => isPlanKind(item.kind)));
const storeyId = () => props.storey ?? settingsOf(props.plan).storeys[0].id;

const fileName = (ending: string) =>
    `${(props.title || 'House').replace(/[/\\:*?"<>|]+/g, '-')}.${ending}`;

const run = async (what: string, job: () => Promise<void>) => {
    if (busy.value) {
        return;
    }

    busy.value = what;

    try {
        await job();
    } catch (error) {
        toast.error(
            error instanceof Error ? error.message : 'That went wrong.',
        );
    } finally {
        busy.value = null;
    }
};

// ------------------------------------------------------------------- Out
const sheet = async (paper: 'A4' | 'A3') => {
    const { planSheet } = await import('../exchange/svg');

    return planSheet(items(), props.plan, storeyId(), {
        title: props.title,
        paper,
        scale: 'fit',
    });
};

/** Printed at its true scale, or saved as a PDF from the print dialog. */
const print = (paper: 'A4' | 'A3') =>
    run('print', async () => {
        const svg = await sheet(paper);
        const page = window.open('', '_blank');

        if (!page) {
            throw new Error(
                'The print window was blocked: allow pop-ups for this site.',
            );
        }

        page.document.write(
            `<!doctype html><title>${props.title.replace(/</g, '&lt;')}</title>` +
                `<style>@page{size:${paper} landscape;margin:0}html,body{margin:0}svg{display:block}</style>${svg}`,
        );
        page.document.close();
        page.focus();
        setTimeout(() => page.print(), 300);
    });

const saveText = (text: string, ending: string, type: string) =>
    deliver(new File([text], fileName(ending), { type }), 'download');

const exportSvg = () =>
    run('svg', async () => saveText(await sheet('A3'), 'svg', 'image/svg+xml'));

const exportDxf = () =>
    run('dxf', async () => {
        const { exportDxf: write } = await import('../exchange/dxf');
        await saveText(
            await write(items(), props.plan, storeyId(), {
                title: props.title,
            }),
            'dxf',
            'image/vnd.dxf',
        );
    });

const exportIfc = () =>
    run('ifc', async () => {
        const { exportIfc: write } = await import('../exchange/ifc');
        await saveText(
            await write(items(), props.plan, props.title, {
                salt: props.refId,
            }),
            'ifc',
            'application/x-step',
        );
    });

const exportSh3d = () =>
    run('sh3d', async () => {
        const { exportSh3d: write } = await import('../exchange/sh3d');
        const bytes = await write(items(), props.plan, props.title);
        const kept = bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength,
        ) as ArrayBuffer;
        await deliver(
            new File([kept], fileName('sh3d'), { type: 'application/zip' }),
            'download',
        );
    });

// -------------------------------------------------------------------- In
/** A sample house put on this empty plan, its storeys and roof with it. */
const useSample = (id: string) => {
    const board = props.board;
    const sample = SAMPLES.find((one) => one.id === id);

    if (!board || !sample) {
        return;
    }

    const { settings, items: made } = sampleItems(sample);
    router.patch(update(props.refId).url, settings, {
        preserveScroll: true,
        preserveState: true,
        only: ['plan'],
    });
    board.commit();
    // New ids from the board, its walls first and the doors pointing at them
    const ids = new Map(
        made.map((item) => [
            item.id,
            board.makeItem(item.kind as Item['kind'], 0, 0).id,
        ]),
    );
    board.items.value.push(
        ...made.map((item) => {
            const plan = item.plan as Record<string, unknown> | undefined;
            const made: Item = {
                ...board.makeItem(item.kind as Item['kind'], 0, 0),
                ...item,
                id: ids.get(item.id)!,
            } as Item;

            if (plan && typeof plan.wall === 'string') {
                made.plan = {
                    ...plan,
                    wall: ids.get(plan.wall) ?? plan.wall,
                } as Item['plan'];
            }

            return made;
        }),
    );
};

const dxfInput = ref<HTMLInputElement | null>(null);

/** A DXF drawing laid under the plan, faint and locked, to draw its walls over. */
const traceDxf = (event: Event) => {
    const file = (event.target as HTMLInputElement).files?.[0];
    (event.target as HTMLInputElement).value = '';
    const board = props.board;

    if (!file || !board) {
        return;
    }

    void run('trace', async () => {
        const { importDxf } = await import('../exchange/dxf');
        const read = importDxf(await file.text(), storeyId());
        const byLayer = new Map<string, string[]>();
        let left = Infinity;
        let top = Infinity;
        let right = -Infinity;
        let bottom = -Infinity;

        for (const shape of read.shapes) {
            if (shape.kind === 'text') {
                continue;
            }

            for (const p of shape.points) {
                left = Math.min(left, p.x);
                top = Math.min(top, p.y);
                right = Math.max(right, p.x);
                bottom = Math.max(bottom, p.y);
            }
        }

        if (!Number.isFinite(left)) {
            throw new Error('Nothing to trace was found in that DXF.');
        }

        for (const shape of read.shapes) {
            if (shape.kind === 'text' || shape.points.length < 2) {
                continue;
            }

            const [first, ...rest] = shape.points;
            const path =
                `M${(first.x - left).toFixed(1)},${(first.y - top).toFixed(1)}` +
                rest
                    .map(
                        (p) =>
                            `L${(p.x - left).toFixed(1)},${(p.y - top).toFixed(1)}`,
                    )
                    .join('') +
                (shape.closed ? 'Z' : '');
            byLayer.set(shape.layer, [
                ...(byLayer.get(shape.layer) ?? []),
                path,
            ]);
        }

        board.commit();

        // One faint, locked line drawing a layer, under everything
        for (const paths of byLayer.values()) {
            const item = board.makeItem('path', left, top);
            Object.assign(item, {
                width: Math.max(1, right - left),
                height: Math.max(1, bottom - top),
                viewWidth: Math.max(1, right - left),
                viewHeight: Math.max(1, bottom - top),
                d: paths.join(''),
                fill: 'transparent',
                stroke: '#94a3b8',
                lineWidth: 1,
                locked: true,
                opacity: 0.8,
            });
            board.items.value.unshift(item);
        }

        toast.success(
            `Laid ${byLayer.size} ${byLayer.size === 1 ? 'layer' : 'layers'} of the drawing under the plan, locked: draw the walls over it.`,
        );
    });
};
</script>

<template>
    <div class="flex items-center gap-1" data-test="plan-bar">
        <Tip text="The house in 3D, on its own page">
            <Button
                variant="ghost"
                size="sm"
                as-child
                data-test="plan-open-house"
            >
                <a :href="houseShow(refId).url"
                    ><House /> <span class="hidden md:inline">3D</span></a
                >
            </Button>
        </Tip>

        <DropdownMenu>
            <DropdownMenuTrigger as-child>
                <Button
                    variant="ghost"
                    size="sm"
                    data-test="plan-files"
                    :disabled="!!busy"
                >
                    <LoaderCircle v-if="busy" class="animate-spin" />
                    <Download v-else />
                    <span class="hidden md:inline">Plan</span>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" class="w-64">
                <DropdownMenuLabel>Out</DropdownMenuLabel>
                <DropdownMenuItem data-test="plan-print" @select="print('A4')"
                    ><Printer /> Print or PDF, A4 to scale</DropdownMenuItem
                >
                <DropdownMenuItem @select="print('A3')"
                    ><Printer /> Print or PDF, A3 to scale</DropdownMenuItem
                >
                <DropdownMenuItem data-test="plan-svg" @select="exportSvg"
                    >SVG sheet</DropdownMenuItem
                >
                <DropdownMenuItem data-test="plan-dxf" @select="exportDxf"
                    >DXF, for CAD (this storey)</DropdownMenuItem
                >
                <DropdownMenuItem data-test="plan-ifc" @select="exportIfc"
                    >IFC, for architects' programs</DropdownMenuItem
                >
                <DropdownMenuItem data-test="plan-sh3d" @select="exportSh3d"
                    >Sweet Home 3D</DropdownMenuItem
                >
                <template v-if="canChange">
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>In</DropdownMenuLabel>
                    <DropdownMenuItem
                        data-test="plan-trace"
                        @select="dxfInput?.click()"
                        ><FileUp /> A DXF drawing to trace
                        over</DropdownMenuItem
                    >
                    <template v-if="empty">
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel
                            >Start from a sample</DropdownMenuLabel
                        >
                        <DropdownMenuItem
                            v-for="sample in SAMPLES"
                            :key="sample.id"
                            :data-test="`plan-sample-${sample.id}`"
                            @select="useSample(sample.id)"
                        >
                            {{ sample.title }}
                        </DropdownMenuItem>
                    </template>
                </template>
            </DropdownMenuContent>
        </DropdownMenu>
        <input
            ref="dxfInput"
            type="file"
            accept=".dxf"
            class="hidden"
            @change="traceDxf"
        />
    </div>
</template>
