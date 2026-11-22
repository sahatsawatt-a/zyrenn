<script setup lang="ts">
import { Head } from '@inertiajs/vue3';
import { nextTick, onMounted, ref, useTemplateRef } from 'vue';
import { loadManifold } from '@/features/designs/engine/manifold';
import { storeyShape, wallsTop } from '@/features/floorplans/geometry';
import type { PlanItem, PlanSettings } from '@/features/floorplans/model';
import {
    builtBy,
    isWall,
    piecesOn,
    settingsOf,
    storeyOf,
} from '@/features/floorplans/model';
import HouseView from '@/features/houses/HouseView.vue';
import type { Ask, View } from '@/features/houses/views';
import {
    aboveView,
    askedView,
    ceilingView,
    footprintOf,
    wants3d,
    outsideViews,
    roomViews,
} from '@/features/houses/views';

// A house pictured for the server's browser (App\Support\FloorPlan\HouseViews)
// and nothing else: built once, then shot from each view asked for -- a
// room's corners, above it, round the outside, points given -- and the
// shots laid out on one sheet, each named. What it made is written on the
// page's root (data-run-done) for the browser to take back.
const props = defineProps<{
    items: PlanItem[];
    settings: Partial<PlanSettings> | null;
    ask: Ask;
    title: string;
}>();

// As built by the phase asked for, or whole
const items = builtBy(props.items, props.ask.phase ?? null);

const WIDTH = 800;
const HEIGHT = 520;
const MOST = 10;

const house = useTemplateRef<InstanceType<typeof HouseView>>('house');
const host = useTemplateRef<HTMLElement>('host');
const roof = ref(true);
/** The room looked at, in numbers. */
const about = ref<Record<string, unknown> | null>(null);
const storey = ref<string | null>(null);

const done = (said: object) => {
    document.documentElement.dataset.runDone = JSON.stringify(said);
};

const frame = () =>
    new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** Built: the view's root counts the houses built. */
const built = async () => {
    for (let k = 0; k < 900; k++) {
        const builds = Number(
            host.value
                ?.querySelector('.house-view')
                ?.getAttribute('data-builds') ?? 0,
        );

        if (builds >= 1) {
            return;
        }

        await new Promise((resolve) => setTimeout(resolve, 200));
    }

    throw new Error('The house was not built in three minutes.');
};

/** What is to be pictured, from what was asked. */
const views = async (): Promise<View[]> => {
    const settings = settingsOf(props.settings);
    const storeys = [...settings.storeys].sort(
        (a, b) => a.elevation - b.elevation,
    );
    const on = storeys.find((one) => one.id === props.ask.storey) ?? storeys[0];
    const walls = items.filter(isWall);
    const boxOf = (points: { x: number; y: number }[]) => ({
        x1: Math.min(...points.map((p) => p.x)),
        y1: Math.min(...points.map((p) => p.y)),
        x2: Math.max(...points.map((p) => p.x)),
        y2: Math.max(...points.map((p) => p.y)),
    });
    const all: View[] = [];

    if (props.ask.room) {
        const wanted = props.ask.room.trim().toLowerCase();
        let found = null;

        for (const one of storeys) {
            const shape = storeyShape(
                await loadManifold(),
                piecesOn(items, one.id),
            );
            const room = shape.rooms.find((r) =>
                r.labels.some(
                    (label) =>
                        label.id === props.ask.room ||
                        label.text.trim().toLowerCase() === wanted,
                ),
            );

            if (room) {
                found = { room, storey: one };
                break;
            }
        }

        if (!found) {
            throw new Error(`No room is called "${props.ask.room}".`);
        }

        const name = found.room.room?.text || props.ask.room;
        // Stood clear of what stands on the floor (not a rug or a floor's marks)
        const blocks = piecesOn(items, found.storey.id)
            .furniture.filter(
                (piece) =>
                    (piece.plan.height ?? 0) > 20 && !(piece.plan.lift ?? 0),
            )
            .map(footprintOf);
        all.push(
            ...roomViews(name, found.room.outline, found.storey.id, blocks),
        );
        const up = ceilingView(name, found.room.outline, found.storey.id);

        if (up) {
            all.push(up);
        }

        // Said back with the pictures: how high its ceiling is, and its walls
        const part = found.room.room?.plan;
        const top = wallsTop(
            found.room.outline,
            piecesOn(items, found.storey.id).walls,
            found.storey.height,
        );
        about.value = {
            name,
            storey: found.storey.id,
            area_m2: Math.round(found.room.area / 100) / 100,
            open_to_roof: !!part?.open,
            ceiling_cm: part?.open
                ? null
                : (part?.ceiling ?? top ?? found.storey.height),
            ceiling_own: part?.ceiling !== undefined,
            walls_top_cm: top ?? found.storey.height,
            storey_height_cm: found.storey.height,
        };

        if (props.ask.above !== false) {
            all.push(
                aboveView(
                    name,
                    boxOf(found.room.outline),
                    found.storey.elevation / 100 + (settings.raised ?? 0) / 100,
                    found.storey.id,
                ),
            );
        }
    } else if (props.ask.above) {
        const mine = walls.filter((wall) => wall.plan.storey === on.id);
        all.push(
            aboveView(
                on.name,
                boxOf(mine.flatMap((wall) => [wall.plan.a, wall.plan.b])),
                on.elevation / 100 + (settings.raised ?? 0) / 100,
                on.id,
            ),
        );
    }

    (props.ask.views ?? []).forEach((asked, index) =>
        all.push(askedView(asked, on.id, index)),
    );

    if (props.ask.outside || all.length === 0) {
        all.push(
            ...outsideViews(
                boxOf(walls.flatMap((wall) => [wall.plan.a, wall.plan.b])),
            ),
        );
    }

    return all.slice(0, MOST);
};

/** Each shot on one sheet, two to a row, named in its corner. */
const sheet = async (shots: { view: View; picture: string }[]) => {
    const across = shots.length > 1 ? 2 : 1;
    const rows = Math.ceil(shots.length / across);
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH * across;
    canvas.height = HEIGHT * rows;
    const pen = canvas.getContext('2d')!;
    pen.fillStyle = '#f4f4f5';
    pen.fillRect(0, 0, canvas.width, canvas.height);

    for (const [index, { view, picture }] of shots.entries()) {
        const x = (index % across) * WIDTH;
        const y = Math.floor(index / across) * HEIGHT;
        const image = new Image();
        image.src = picture;
        await image.decode();
        pen.drawImage(image, x, y, WIDTH, HEIGHT);
        const label = `${index + 1}. ${view.name}`;
        pen.font = '600 15px system-ui, sans-serif';
        const wide = pen.measureText(label).width + 20;
        pen.fillStyle = 'rgba(0,0,0,0.62)';
        pen.fillRect(x + 8, y + 8, wide, 26);
        pen.fillStyle = '#fff';
        pen.fillText(label, x + 18, y + 26);
        pen.strokeStyle = '#ffffff';
        pen.lineWidth = 2;
        pen.strokeRect(x + 1, y + 1, WIDTH - 2, HEIGHT - 2);
    }

    return canvas.toDataURL('image/jpeg', 0.85);
};

/**
 * The storey's plan as its printable sheet draws it (exchange/svg): walls
 * cut, doors swung, rooms named with their areas, dimensioned, at a scale --
 * made a picture 2000 pixels across.
 */
const planPicture = async (): Promise<string> => {
    const { planSheet } = await import('@/features/floorplans/exchange/svg');
    const settings = settingsOf(props.settings);
    const storeys = [...settings.storeys].sort(
        (a, b) => a.elevation - b.elevation,
    );
    const on = storeys.find((one) => one.id === props.ask.storey) ?? storeys[0];
    // Upright or across, as the plan is
    const points = items
        .filter(
            (item) =>
                storeyOf(item) === on.id &&
                (item.kind === 'wall' || item.kind === 'fence'),
        )
        .flatMap((item) => {
            const part = item.plan as {
                a: { x: number; y: number };
                b: { x: number; y: number };
            };

            return [part.a, part.b];
        });
    const tall =
        points.length > 0 &&
        Math.max(...points.map((p) => p.y)) -
            Math.min(...points.map((p) => p.y)) >
            Math.max(...points.map((p) => p.x)) -
                Math.min(...points.map((p) => p.x));
    const svg = await planSheet(items, props.settings ?? {}, on.id, {
        title: `${props.title}${props.ask.phase ? ` -- phase ${props.ask.phase}` : ''}`,
        paper: 'A3',
        orientation: tall ? 'portrait' : 'landscape',
        scale: 'fit',
    });
    const box = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
    const across = 2000;
    const down = box
        ? Math.round((across * Number(box[2])) / Number(box[1]))
        : 1414;
    const sized = svg.replace(
        /width="[\d.]+mm" height="[\d.]+mm"/,
        `width="${across}" height="${down}"`,
    );
    const image = new Image();
    image.src = URL.createObjectURL(
        new Blob([sized], { type: 'image/svg+xml' }),
    );
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = across;
    canvas.height = down;
    const pen = canvas.getContext('2d')!;
    pen.fillStyle = '#ffffff';
    pen.fillRect(0, 0, across, down);
    pen.drawImage(image, 0, 0, across, down);

    return canvas.toDataURL('image/jpeg', 0.9);
};

onMounted(async () => {
    try {
        const plan = props.ask.plan ? await planPicture() : null;

        if (!wants3d(props.ask)) {
            done({ plan, views: [] });

            return;
        }

        const wanted = await views();
        await built();
        // Let its textures and lights settle
        await frame();
        await frame();
        const shots: { view: View; picture: string }[] = [];

        for (const view of wanted) {
            roof.value = !view.roofless;
            storey.value = view.roofless ? view.storey : null;
            await nextTick();
            await frame();
            const picture = house.value?.shoot(view.shot);

            if (picture) {
                shots.push({ view, picture });
            }
        }

        if (!shots.length) {
            throw new Error('Nothing could be drawn.');
        }

        done({
            plan,
            image: await sheet(shots),
            ...(about.value ? { room: about.value } : {}),
            views: shots.map(({ view }) => ({
                name: view.name,
                at: view.at,
                toward: view.toward,
                storey: view.storey,
            })),
        });
    } catch (error) {
        done({ error: (error as Error).message || 'It could not be drawn.' });
    }
});
</script>

<template>
    <Head :title="title || 'House'" />

    <div
        v-if="wants3d(ask)"
        ref="host"
        class="house-views"
        :style="{ width: `${WIDTH}px`, height: `${HEIGHT}px` }"
    >
        <HouseView
            ref="house"
            :items="items"
            :settings="settings"
            quality="high"
            :roof="roof"
            :storey="storey"
            :lights="true"
        />
    </div>
</template>

<style scoped>
.house-views {
    position: relative;
    overflow: hidden;
}
</style>
