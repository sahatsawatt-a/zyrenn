// A robot's program as blocks (#153), on the robot panel: kept with its
// design (a moment after each change, apart from its text), run on the
// robot here frame by frame, and written as an Arduino sketch.
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import type { Ref } from 'vue';
import { xsrfToken } from '@/lib/utils';
import * as programRoutes from '@/routes/designs/program';
import { MOST_FRAME } from '../physics';
import type { Robot } from '../useRobot';
import { pinsOf } from './arduino';
import { compileProgram } from './compile';
import type { Known } from './compile';
import { Runner } from './run';
import type { Pins, Program, Workspace } from './types';
import { blockCount } from './types';

/** How long after a change it is kept, ms. */
const SAVE_AFTER = 800;
/** The most printed lines shown. */
const MOST_LINES = 50;

export type SaveState = '' | 'saving' | 'saved' | 'failed' | 'unread';

/** Saved JSON's empty objects come back from PHP as empty lists. */
const tidy = (program: Program | null | undefined): Program => ({
    blocks:
        program?.blocks && !Array.isArray(program.blocks) ? program.blocks : {},
    pins:
        program?.pins && !Array.isArray(program.pins)
            ? Object.fromEntries(
                  Object.entries(program.pins).map(([part, roles]) => [
                      part,
                      Array.isArray(roles) ? {} : roles,
                  ]),
              )
            : {},
});

export function useProgram(
    robot: Robot,
    /** The design it is kept with; null where nothing is kept (the examples). */
    design: Ref<string | null>,
    editable: Ref<boolean>,
) {
    const program = shallowRef<Program>({ blocks: {}, pins: {} });
    const loaded = ref(false);
    const saveState = ref<SaveState>('');

    const known = computed<Known>(() => ({
        joints: robot.rig.value.joints.map((joint) => joint.name),
        sensors: robot.rig.value.sensors.map((sensor) => sensor.name),
        moves: robot.rig.value.moves.map((move) => move.name),
        tips: robot.rig.value.tips.map((tip) => tip.name),
    }));
    const compiled = computed(() =>
        compileProgram(program.value.blocks, known.value),
    );
    const count = computed(() => blockCount(program.value.blocks));
    const pins = computed(() => pinsOf(robot.rig.value, program.value.pins));

    // ---- kept ----

    const headers = () => ({
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-XSRF-TOKEN': xsrfToken(),
    });
    const read = () =>
        fetch(programRoutes.show(design.value!).url, { headers: headers() });
    const write = (body: unknown) =>
        fetch(programRoutes.update(design.value!).url, {
            method: 'PATCH',
            headers: headers(),
            body: JSON.stringify(body),
        });

    const load = async () => {
        if (!design.value) {
            loaded.value = true;

            return;
        }

        try {
            const response = await read();

            if (!response.ok) {
                throw new Error(String(response.status));
            }

            program.value = tidy((await response.json()).program);
        } catch {
            // Not read: nothing is saved, or it would be saved over
            saveState.value = 'unread';
        } finally {
            loaded.value = true;
        }
    };

    let timer: ReturnType<typeof setTimeout> | null = null;
    const keeps = () =>
        Boolean(design.value) && editable.value && saveState.value !== 'unread';
    const save = async () => {
        timer = null;

        if (!keeps()) {
            return;
        }

        saveState.value = 'saving';

        try {
            const response = await write({ program: program.value });
            saveState.value = response.ok ? 'saved' : 'failed';
        } catch {
            saveState.value = 'failed';
        }
    };
    const later = () => {
        if (!keeps()) {
            return;
        }

        if (timer) {
            clearTimeout(timer);
        }

        saveState.value = 'saving';
        timer = setTimeout(() => void save(), SAVE_AFTER);
    };

    /** The blocks changed in the editor, or an example put in their place. */
    const setBlocks = (blocks: Workspace) => {
        program.value = { ...program.value, blocks };
        later();
    };
    const setPin = (part: string, role: string, pin: string) => {
        const now: Pins = { ...program.value.pins };
        now[part] = { ...now[part], [role]: pin };
        program.value = { ...program.value, pins: now };
        later();
    };

    // ---- run on the robot ----

    const running = ref(false);
    const current = ref<string | null>(null);
    const printed = ref<string[]>([]);
    let runner: Runner | null = null;
    let last = 0;

    const reading = (name: string) => {
        const value = robot.sensors.value[name];

        if (value !== undefined) {
            return value;
        }

        // Nothing to read in Pose: a distance sees as far as it can
        const sensor = robot.rig.value.sensors.find(
            (each) => each.name === name,
        );

        return sensor?.kind === 'distance' ? sensor.to : 0;
    };

    const start = () => {
        stop();
        printed.value = [];
        runner = new Runner(compiled.value, {
            read: reading,
            setJoint: (name, value) => robot.setJoints({ [name]: value }),
            reach: (name, at) => robot.reachTip(name, at),
            drive: (ahead, turn) => robot.drive(ahead, turn),
            play: (name) => {
                robot.play(name);

                return robot.playing.value?.length ?? 0;
            },
            print: (line) => {
                printed.value = [...printed.value, line].slice(-MOST_LINES);
            },
        });
        running.value = true;
        last = 0;
    };

    /** Stopped, and the robot with it: its wheels still, its move ended. */
    const stop = () => {
        if (!runner) {
            return;
        }

        runner = null;
        running.value = false;
        current.value = null;

        if (robot.rig.value.joints.some((joint) => joint.kind === 'wheel')) {
            robot.drive(0, 0);
        }

        robot.stop();
    };

    // The robot reads its sensors each frame it runs: a step of the program
    // then, by the time since the last
    watch(robot.sensors, () => {
        if (!runner) {
            return;
        }

        const now = performance.now();
        // No more a frame than the physics takes: a program's waits keep step with the robot
        const dt = last ? Math.min((now - last) / 1000, MOST_FRAME) : 0;
        last = now;
        runner.step(dt);
        current.value = runner.current;

        if (runner.done) {
            runner = null;
            running.value = false;
            current.value = null;
        }
    });

    onBeforeUnmount(() => {
        stop();

        if (timer) {
            clearTimeout(timer);
            void save();
        }
    });

    void load();

    return {
        program,
        loaded,
        saveState,
        compiled,
        count,
        pins,
        setBlocks,
        setPin,
        running,
        current,
        printed,
        start,
        stop,
    };
}

export type ProgramState = ReturnType<typeof useProgram>;
