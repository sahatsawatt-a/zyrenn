// A robot challenge (#165): a robot, a world, a goal and the blocks a
// learner may use; their program run in the physics, judged as it goes --
// time, where the robot is, what it touches, where the blocks end up -- to a
// pass or a fail, a share of the marks, and what happened in a line ("left
// the line at 12.4 s"). Run in fixed ticks of a sixtieth of a second, so the
// page, a test and the server's own run (the honest mark) all come to the
// same thing for the same program.
import { Quaternion, Vector3 } from 'three';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import type { Bodies } from './bodies';
import { buildBodies } from './bodies';
import { chainOf, reach } from './ik';
import type { RobotWorld } from './physics';
import type { Rig } from './rig';
import { driveOf, restOf, rigOf } from './rig';
import type { Compiled } from './program/compile';
import { compileProgram } from './program/compile';
import { Runner } from './program/run';
import type { BlockState, Workspace } from './program/types';
import type { World, WorldKey } from './worlds';
import { distanceToLine, WORLDS } from './worlds';

/** A tick: a sixtieth of a second, here and on the server alike. */
export const TICK = 1 / 60;

export type Goal =
    /** Once round the dark line within the time, never off it longer than a moment. */
    | { kind: 'lap' }
    /** Come to a stop no further than `within` cm from a wall, never touching one. */
    | { kind: 'stop'; within: number }
    /** The world's block `top` set down on its block `on` (their places in the world's list). */
    | { kind: 'stack'; top: number; on: number };

export type Challenge = {
    title: string;
    /** What to do, as the learner reads it. */
    task: string;
    /** The robot: its design's text. */
    robot: string;
    world: WorldKey;
    goal: Goal;
    /** The most seconds it has. */
    seconds: number;
    /** The blocks the learner may use, by type; empty: any. */
    blocks: string[];
    /** Blocks to start from. */
    start?: Workspace;
};

export type Outcome = {
    passed: boolean;
    /** The share of the marks, 0 to 1. */
    score: number;
    /** What happened, in a line. */
    story: string;
    /** When it was decided, seconds. */
    at: number;
};

const said = (seconds: number) =>
    `${(Math.round(seconds * 10) / 10).toFixed(1)} s`;

/** Every block a program has, by type: those under "when it starts" and any left loose. */
export function blockTypes(workspace: Workspace | null | undefined): string[] {
    const out = new Set<string>();
    const walk = (block: BlockState | undefined): void => {
        if (!block) {
            return;
        }

        out.add(block.type);
        Object.values(block.inputs ?? {}).forEach((input) => walk(input.block));
        walk(block.next?.block);
    };

    (workspace?.blocks?.blocks ?? []).forEach(walk);

    return [...out];
}

/** Blocks always allowed: its start, numbers, and the maths and logic that make them. */
const ALWAYS = ['robot_start', 'math_number', 'text'];

/** What a program uses that the challenge doesn't let it. */
export function notAllowed(
    challenge: Challenge,
    workspace: Workspace | null | undefined,
): string[] {
    if (!challenge.blocks.length) {
        return [];
    }

    return blockTypes(workspace).filter(
        (type) => !ALWAYS.includes(type) && !challenge.blocks.includes(type),
    );
}

type Judge = {
    /** After each tick: an outcome once it is decided, else null. */
    tick(time: number): Outcome | null;
    /** Out of time: what it came to. */
    end(time: number): Outcome;
};

/** The ways a goal is judged, from the world as the physics has it. */
function judgeOf(
    challenge: Challenge,
    world: World,
    physics: RobotWorld,
    rig: Rig,
    bodies: Bodies,
): Judge {
    const goal = challenge.goal;
    const base = () => physics.placed().get('')!.p;

    if (goal.kind === 'lap') {
        const points = world.line?.points ?? [];
        const lengths = points.map((point, i) => {
            const next = points[(i + 1) % points.length];

            return Math.hypot(next[0] - point[0], next[1] - point[1]);
        });
        const loop = lengths.reduce((sum, each) => sum + each, 0) || 1;
        // How far round the loop a point's nearest place on it is
        const along = (x: number, y: number) => {
            let best = Infinity;
            let at = 0;
            let start = 0;

            points.forEach(([ax, ay], i) => {
                const [bx, by] = points[(i + 1) % points.length];
                const [dx, dy] = [bx - ax, by - ay];
                const long = dx * dx + dy * dy || 1;
                const t = Math.max(
                    0,
                    Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long),
                );
                const far = Math.hypot(ax + t * dx - x, ay + t * dy - y);

                if (far < best) {
                    best = far;
                    at = start + t * lengths[i];
                }

                start += lengths[i];
            });

            return at;
        };
        const [x0, y0] = base();
        let was = along(x0, y0);
        let round = 0;
        let offSince: number | null = null;
        // Off the tape by more than this, for longer than a moment, is off the line
        const off = (world.line?.width ?? 0.02) / 2 + 0.03;

        return {
            tick(time) {
                const [x, y] = base();
                const now = along(x, y);
                let by = now - was;
                by -= loop * Math.round(by / loop);
                round += by;
                was = now;

                if (distanceToLine(points, x, y) > off) {
                    offSince ??= time;

                    if (time - offSince > 0.5) {
                        return {
                            passed: false,
                            score: Math.max(0, Math.min(0.99, round / loop)),
                            story: `It left the line at ${said(offSince)}, ${Math.round((Math.max(0, round) / loop) * 100)}% of the way round.`,
                            at: time,
                        };
                    }
                } else {
                    offSince = null;
                }

                return round >= loop
                    ? {
                          passed: true,
                          score: 1,
                          story: `Once round the line in ${said(time)}.`,
                          at: time,
                      }
                    : null;
            },
            end(time) {
                const share = Math.max(0, Math.min(0.99, round / loop));

                return {
                    passed: false,
                    score: share,
                    story: `Out of time at ${said(time)}: ${Math.round(share * 100)}% of the way round.`,
                    at: time,
                };
            },
        };
    }

    if (goal.kind === 'stop') {
        // The robot's parts, as boxes in their bodies: their corners, metres
        const scale = rig.mm / 1000;
        const corners = [...bodies.built].flatMap(([key, built]) => {
            const box = built.box;

            if (!box) {
                return [];
            }

            return [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({
                key,
                at: new Vector3(
                    (i & 1 ? box.max[0] : box.min[0]) * scale,
                    (i & 2 ? box.max[1] : box.min[1]) * scale,
                    (i & 4 ? box.max[2] : box.min[2]) * scale,
                ),
            }));
        });
        const walls = world.blocks.filter((block) => !block.pitch);
        const quaternion = new Quaternion();
        const point = new Vector3();
        /** The nearest any part of the robot is to a wall, metres. */
        const gap = () => {
            const placed = physics.placed();
            let nearest = Infinity;

            for (const corner of corners) {
                const where = placed.get(corner.key);

                if (!where) {
                    continue;
                }

                point
                    .copy(corner.at)
                    .applyQuaternion(quaternion.set(...where.q))
                    .add(new Vector3(...where.p));

                for (const wall of walls) {
                    const out = [0, 1, 2].map((axis) =>
                        Math.max(
                            0,
                            Math.abs(point.getComponent(axis) - wall.at[axis]) -
                                wall.size[axis] / 2,
                        ),
                    );
                    nearest = Math.min(nearest, Math.hypot(...out));
                }
            }

            return nearest;
        };
        const within = goal.within / 100;
        let moved = false;
        let stillSince: number | null = null;
        let last = base();

        const stopped = (time: number, distance: number): Outcome =>
            distance <= within
                ? {
                      passed: true,
                      score: 1,
                      story: `Stopped ${(distance * 100).toFixed(1)} cm from the wall at ${said(time)}.`,
                      at: time,
                  }
                : {
                      passed: false,
                      score: Math.max(
                          0,
                          Math.min(0.9, 1 - (distance - within) / 0.5),
                      ),
                      story: `Stopped ${(distance * 100).toFixed(1)} cm from the wall: ${goal.within} cm or nearer was wanted.`,
                      at: time,
                  };

        return {
            tick(time) {
                const distance = gap();

                if (distance < 0.002) {
                    return {
                        passed: false,
                        score: 0,
                        story: `It touched the wall at ${said(time)}.`,
                        at: time,
                    };
                }

                const now = base();
                const speed =
                    Math.hypot(now[0] - last[0], now[1] - last[1]) / TICK;
                last = now;
                moved ||= speed > 0.05;

                if (moved && speed < 0.01) {
                    stillSince ??= time;

                    if (time - stillSince >= 1) {
                        return stopped(time, distance);
                    }
                } else {
                    stillSince = null;
                }

                return null;
            },
            end(time) {
                return moved
                    ? stopped(time, gap())
                    : {
                          passed: false,
                          score: 0,
                          story: 'It never moved.',
                          at: time,
                      };
            },
        };
    }

    // Stacking: the top block resting on the other, for a second
    const top = world.things[goal.top];
    const on = world.things[goal.on];
    let lifted = false;
    let restingSince: number | null = null;
    const colours: Record<string, string> = {
        '#ef4444': 'red',
        '#3b82f6': 'blue',
        '#22c55e': 'green',
    };
    const name = (thing: typeof top) =>
        `the ${colours[thing.color] ?? 'other'} block`;

    return {
        tick(time) {
            const things = physics.things();
            const [tx, ty, tz] = things[goal.top].p;
            const [ox, oy, oz] = things[goal.on].p;
            lifted ||= tz > top.size[2] / 2 + 0.02;
            const resting =
                Math.abs(tz - (oz + on.size[2] / 2 + top.size[2] / 2)) <
                    0.006 &&
                Math.abs(tx - ox) < on.size[0] / 2 &&
                Math.abs(ty - oy) < on.size[1] / 2;

            if (resting) {
                restingSince ??= time;

                if (time - restingSince >= 1) {
                    return {
                        passed: true,
                        score: 1,
                        story: `${name(top)[0].toUpperCase()}${name(top).slice(1)} sat on ${name(on)} at ${said(restingSince)}.`,
                        at: time,
                    };
                }
            } else {
                restingSince = null;
            }

            return null;
        },
        end(time) {
            return lifted
                ? {
                      passed: false,
                      score: 0.5,
                      story: `It picked ${name(top)} up, but didn't leave it on ${name(on)}.`,
                      at: time,
                  }
                : {
                      passed: false,
                      score: 0,
                      story: `It never picked ${name(top)} up.`,
                      at: time,
                  };
        },
    };
}

/**
 * A program tried at a challenge, a tick at a time: what the page plays and
 * draws, what a test or the server runs to the end.
 */
export class Trial {
    time = 0;
    outcome: Outcome | null = null;
    printed: string[] = [];

    private constructor(
        readonly challenge: Challenge,
        readonly rig: Rig,
        readonly bodies: Bodies,
        readonly physics: RobotWorld,
        readonly runner: Runner | null,
        private readonly judge: Judge,
    ) {}

    static async make(
        challenge: Challenge,
        workspace: Workspace | null | undefined,
    ): Promise<Trial> {
        const text = parseDesign(challenge.robot);
        const worked = evaluateDesign(text);
        const rig = rigOf(text, worked);
        const bodies = await buildBodies(rig, worked.parts);
        const world = WORLDS[challenge.world];
        // The engine (Rapier) comes when a challenge is first tried
        const engine = await import('./physics');
        const physics = await engine.RobotWorld.make(rig, bodies.parts, world);
        const refused = notAllowed(challenge, workspace);
        const compiled: Compiled = compileProgram(workspace, {
            joints: rig.joints.map((joint) => joint.name),
            sensors: rig.sensors.map((sensor) => sensor.name),
            moves: rig.moves.map((move) => move.name),
            tips: rig.tips.map((tip) => tip.name),
        });
        let set: Record<string, number> = restOf(rig);
        const setJoints = (values: Record<string, number>) => {
            set = { ...set, ...values };
            physics.setJoints(values);
        };
        const printed: string[] = [];
        const runner =
            refused.length || compiled.problems.length || !compiled.started
                ? null
                : new Runner(compiled, {
                      read: (name) => physics.sensors()[name] ?? 0,
                      setJoint: (name, value) => setJoints({ [name]: value }),
                      drive: (ahead, turn) =>
                          setJoints(driveOf(rig, ahead, turn)),
                      reach: (name, at) => {
                          const tip = rig.tips.find(
                              (each) => each.name === name,
                          );

                          if (tip) {
                              const got = reach(rig, tip, at, set);
                              setJoints(
                                  Object.fromEntries(
                                      chainOf(rig, tip.on).map((joint) => [
                                          joint.name,
                                          got.values[joint.name] ?? 0,
                                      ]),
                                  ),
                              );
                          }
                      },
                      play: () => 0,
                      print: (line) => printed.push(line),
                  });
        const trial = new Trial(
            challenge,
            rig,
            bodies,
            physics,
            runner,
            judgeOf(challenge, world, physics, rig, bodies),
        );
        trial.printed = printed;

        if (refused.length) {
            trial.outcome = {
                passed: false,
                score: 0,
                story: `It uses a block this challenge doesn't allow: ${refused.join(', ')}.`,
                at: 0,
            };
        } else if (!runner) {
            trial.outcome = {
                passed: false,
                score: 0,
                story: compiled.problems[0] ?? 'There is nothing to run.',
                at: 0,
            };
        }

        return trial;
    }

    /** One tick: the program, the physics, the judge. */
    tick(): Outcome | null {
        if (this.outcome) {
            return this.outcome;
        }

        this.runner?.step(TICK);
        this.physics.advance(TICK);
        this.time += TICK;
        this.outcome =
            this.judge.tick(this.time) ??
            (this.time >= this.challenge.seconds - 1e-9
                ? this.judge.end(this.time)
                : null);

        return this.outcome;
    }

    /** Run to the end, as fast as it goes: for a test, or the server's own mark. */
    run(): Outcome {
        while (!this.tick()) {
            // each tick decides, or the time runs out
        }

        return this.outcome!;
    }

    dispose(): void {
        this.physics.dispose();
    }
}
