import { useEventListener, useIntervalFn, watchDebounced } from '@vueuse/core';
import type Konva from 'konva';
import type { Ref } from 'vue';
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import type { useBoard } from '../canvas/useBoard';
import type { Item, Tool } from '../model/items';
import {
    hasLogic,
    isOperable,
    isPressable,
    newMemory,
    simulate,
} from './logic';
import { isSymbol, snapped, symbolOf, turned } from './symbols';
import { boardValues } from './values';
import {
    hasBench,
    runBench,
    withTolerance,
} from '@/features/circuits/simulate';
import type {
    Bench,
    BenchState,
    PinDrive,
    PinDrives,
} from '@/features/circuits/simulate';
import { showBench } from '@/features/circuits/twin';
import { world } from '@/features/circuits/world';

type Circuit = {
    board: ReturnType<typeof useBoard>;
    tool: Ref<Tool>;
    presenting: Ref<boolean>;
    /** The stage, for the pointer over a part that answers a click. */
    stage: () => Konva.Stage | undefined;
    /** What a click does when it is not on a switch: the canvas's own. */
    click: (event: Konva.KonvaEventObject<MouseEvent>) => void;
};

/**
 * A circuit drawn on the board: its voltages and currents worked out for
 * whoever asks, its parts turned a quarter at a time, and its logic live --
 * a switch flipped, a push-button held, a clock ticking, and the gates
 * between them working out what follows.
 */
export function useBoardCircuit({
    board,
    tool,
    presenting,
    stage,
    click,
}: Circuit) {
    // Shown once there is a circuit to read: a board of sticky notes has none
    const hasCircuit = computed(() => board.items.value.some(isSymbol));

    // A circuit with something to drive it can be worked out: its voltages and
    // currents written on it, for whoever asks. A board with none has no button.
    const canWorkOut = computed(() =>
        board.items.value.some((item) => {
            const symbol = isSymbol(item) ? symbolOf(item.symbol) : undefined;

            return !!symbol && (symbol.source || symbol.role === 'power');
        }),
    );
    const showValues = ref(false);
    const worked = computed(() =>
        showValues.value && canWorkOut.value
            ? boardValues(board.items.value)
            : null,
    );

    /** A quarter turn for each selected part, about its own middle. */
    const turnSelection = () => {
        const parts = board.selected.value.filter(isSymbol);

        if (!parts.length) {
            return false;
        }

        board.commit();
        parts.forEach((item) => {
            Object.assign(item, turned(item));
            // A turn can leave pins between grid points: back onto it
            Object.assign(item, snapped(item));
        });

        return true;
    };

    // ---------------------------------------------------------- Live parts
    // Some things on a board do something: a logic input is a switch, a clock
    // ticks, and the gates between them work out what follows. They answer a
    // click directly -- while the board is being drawn as well as while it is
    // presented -- so there is no mode to turn on first. What is high is
    // worked out all the time, and a circuit shows what it does while it is
    // being built.
    const logical = computed(() => hasLogic(board.items.value));
    const beat = ref(false);
    const memory = newMemory();

    // The push-buttons held down just now: on for as long as they are, and
    // nothing of it kept
    const held = ref(new Map<string, boolean>());

    const signals = computed(() =>
        logical.value
            ? simulate(board.items.value, {
                  clock: beat.value,
                  inputs: held.value,
                  memory,
              })
            : null,
    );

    // The beat only runs while some clock is switched on
    const ticking = computed(() =>
        board.items.value.some(
            (item) => item.on && symbolOf(item.symbol)?.logic === 'clock',
        ),
    );

    useIntervalFn(() => {
        if (ticking.value) {
            beat.value = !beat.value;
        }
    }, 500);

    /** What is under the pointer, if it is something that answers it. */
    const partAt = (
        event: Konva.KonvaEventObject<Event>,
        answers: (item: Item) => boolean,
    ) => {
        const id = event.target.id() || event.target.getParent()?.id();
        const item = id ? board.byId.value.get(id) : undefined;

        return item && !item.locked && answers(item) ? item : null;
    };

    // A push-button is on from the moment it is pressed until the pointer is
    // let go, wherever that is
    const onStagePress = (event: Konva.KonvaEventObject<Event>) => {
        const button =
            presenting.value || tool.value === 'select'
                ? partAt(event, isPressable)
                : null;

        if (button) {
            held.value = new Map([[button.id, true]]);
        }
    };

    useEventListener(window, ['pointerup', 'pointercancel'], () => {
        if (held.value.size) {
            held.value = new Map();
        }
    });

    const onStageClick = (event: Konva.KonvaEventObject<MouseEvent>) => {
        // A click flips a switch, or starts and stops a clock. With Shift it is
        // only adding to the selection, and with a tool in hand it is drawing
        const item =
            (presenting.value || tool.value === 'select') && !event.evt.shiftKey
                ? partAt(event, isOperable)
                : null;

        // Flipped, and left where it is: a switch is not picked up by being
        // used. It is moved by dragging it, and chosen with Shift or a box
        if (item) {
            item.on = !item.on;

            return;
        }

        // Nor is a push-button by being pressed
        if (!event.evt.shiftKey && partAt(event, isPressable)) {
            return;
        }

        click(event);
    };

    // The pointer says so, over anything that answers a click
    const onStageHover = (event: Konva.KonvaEventObject<MouseEvent>) => {
        const container = stage()?.container();

        if (container) {
            container.style.cursor =
                event.type === 'mouseover' &&
                partAt(event, (item) => isOperable(item) || isPressable(item))
                    ? 'pointer'
                    : '';
        }
    };

    // ---------------------------------------------------------- Breadboard
    // Parts on a breadboard run as they are wired, all the time, as a logic
    // circuit does: an LED lights the moment its loop is closed. What drives
    // an Arduino's pins -- set by hand, or a sketch running -- its knobs, and
    // the buttons held down are this page's, not kept with the board
    const benched = computed(() => hasBench(board.items.value));
    const pinDrives = ref<PinDrives>(new Map());
    const pinPulses = ref(new Map<string, number>());
    const knobs = ref(new Map<string, number>());
    // Time going by, for what charges: each capacitor's charge as last worked
    // out, and the seconds since -- the bench steps from it, and is stepped
    // again each frame while any capacitor is still changing
    // On AC, a cycle at a time: each inductor's current, where the cycle got
    // to, and what the last cycle carried and lit, carried on from too
    const clock = ref<
        Pick<
            BenchState,
            'charges' | 'currents' | 'time' | 'cycle' | 'warm' | 'step'
        >
    >({ charges: new Map<string, number>(), step: 1 / 60 });
    let ticked = performance.now();
    let frame = 0;
    const state = computed<BenchState>(() => ({
        pins: pinDrives.value,
        pulses: pinPulses.value,
        pressed: new Set(
            [...held.value.keys()].filter(
                (id) =>
                    symbolOf(board.byId.value.get(id)?.symbol)?.sim ===
                    'button',
            ),
        ),
        knobs: knobs.value,
        // What its sensors sense, set by a twin's world (circuits/world.ts)
        world: world.value,
        ...clock.value,
    }));
    const stepped = computed(() =>
        benched.value ? runBench(board.items.value, state.value) : null,
    );
    // Once it has settled and a moment has passed, its resistors held to
    // their tolerance: what each reading could be, and what that could harm
    const tolerant = shallowRef<{ from: Bench; bench: Bench } | null>(null);
    watchDebounced(
        stepped,
        (now) => {
            if (now && !now.settling) {
                tolerant.value = {
                    from: now,
                    bench: withTolerance(board.items.value, state.value, now),
                };
            }
        },
        { debounce: 200 },
    );
    const bench = computed(() =>
        tolerant.value && tolerant.value.from === stepped.value
            ? tolerant.value.bench
            : stepped.value,
    );

    // Shown to a twin of the circuit as it is worked out (circuits/twin.ts)
    const shown = {};
    watch(bench, (now) => showBench(shown, now), { immediate: true });
    onScopeDispose(() => showBench(shown, null));

    watch(stepped, (now) => {
        if (!now?.settling || frame) {
            return;
        }

        frame = requestAnimationFrame((time) => {
            frame = 0;
            // No more than a tenth of a second at once: a tab left alone
            // comes back where it was, not all at once
            const step = Math.min(0.1, Math.max(0.001, (time - ticked) / 1000));
            ticked = time;
            const now = stepped.value;

            clock.value = {
                charges: now?.charges ?? new Map(),
                currents: now?.currents,
                time: now?.time,
                cycle: now?.cycle,
                warm: now?.warm,
                step,
            };
        });
    });
    onScopeDispose(() => cancelAnimationFrame(frame));

    /** An Arduino pin driven to so many volts, or (null) left as an input. */
    const drivePin = (key: string, drive: PinDrive) => {
        pinDrives.value = new Map(pinDrives.value).set(key, drive);
    };

    /** Every pin as a sketch drives them, all at once, and how each pulses. */
    const drivePins = (
        drives: PinDrives,
        pulses = new Map<string, number>(),
    ) => {
        pinDrives.value = drives;
        pinPulses.value = pulses;
    };

    const turnKnob = (id: string, to: number) => {
        knobs.value = new Map(knobs.value).set(id, to);
    };

    // The push-buttons held down now: a picked one's 3D pressed too
    const pressed = computed(() => state.value.pressed);

    return {
        benched,
        bench,
        pinDrives,
        knobs,
        pressed,
        drivePin,
        drivePins,
        turnKnob,
        hasCircuit,
        canWorkOut,
        showValues,
        worked,
        signals,
        turnSelection,
        onStagePress,
        onStageClick,
        onStageHover,
    };
}
