import { Color, Group, Mesh, MeshStandardMaterial, PointLight } from 'three';
import type { Built } from '../engine/build';

type Point = [number, number, number];

/**
 * Where a moving piece of a design is, and how it shines: turned about a
 * point (a pot's shaft, a servo's arm, a meter's needle), moved by so much (a
 * button's plunger, a switch's slider), lit (a bulb's filament, an LED).
 */
export type Pose = {
    turn?: { axis: 'x' | 'y' | 'z'; about: Point; angle: number };
    offset?: Point;
    glow?: {
        // 0 for dark, 1 for fully lit; a bulb over its volts more
        amount: number;
        // Its light's colour; its own colours, left out
        colour?: string;
        // Where the light comes from, and how far it reaches, in mm
        at: Point;
        reach: number;
        // False: it glows without a light of its own (one of many small ones)
        light?: boolean;
        // White hot, as a filament is: brighter than a coloured glow
        hot?: boolean;
    };
};

/** A piece of a design built on its own, to be posed as it moves. */
export type Moving = { name: string; built: Built; pose: Pose };

export type Mover = {
    outer: Group;
    inner: Group;
    light: PointLight | null;
    lit: MeshStandardMaterial[];
};

/**
 * A moving piece set up to be posed: turned about its point by an outer
 * group, the inner one holding its meshes where the design has them.
 * `meshes` puts its pieces into the group given, as the design's own are.
 */
export const moverOf = (
    moving: Moving,
    meshes: (into: Group, built: Built) => void,
): Mover => {
    const outer = new Group();
    const inner = new Group();
    meshes(inner, moving.built);
    outer.add(inner);

    const glow = moving.pose.glow;
    const lit: MeshStandardMaterial[] = [];
    let light: PointLight | null = null;

    if (glow) {
        inner.traverse((part) => {
            if (
                part instanceof Mesh &&
                part.material instanceof MeshStandardMaterial
            ) {
                lit.push(part.material);
                part.userData.shines = true;
            }
        });
        if (glow.light !== false) {
            light = new PointLight('#ffffff', 0, glow.reach * 4, 1);
            light.position.set(...glow.at);
            // Its shadows, drawn only while the room is dark (useModelStage)
            light.castShadow = true;
            light.shadow.mapSize.set(512, 512);
            light.shadow.camera.near = 0.3;
            light.shadow.bias = -0.002;
            light.shadow.radius = 3;
            inner.add(light);
        }
    }

    return { outer, inner, light, lit };
};

/**
 * How much less a coloured glow shines in the dark for being pale: white
 * glares far more than red at the same strength, so a white screen would
 * be a haze where a red LED is a glow.
 */
const paler = (colour: Color) =>
    Math.min(
        1,
        0.3 /
            Math.max(
                0.05,
                0.2126 * colour.r + 0.7152 * colour.g + 0.0722 * colour.b,
            ),
    );

/**
 * Where it is now, and how brightly it shines. In a dark room (`dark`) as
 * brightly as it would -- its light falling off as light does, a glare
 * round it drawn by the stage (useModelStage); in daylight with no glare,
 * as a lit bulb in a bright room is seen.
 */
export const pose = (mover: Mover, now: Pose, dark = false) => {
    const about = now.turn?.about ?? [0, 0, 0];
    const by = now.offset ?? [0, 0, 0];
    mover.inner.position.set(-about[0], -about[1], -about[2]);
    mover.outer.position.set(
        about[0] + by[0],
        about[1] + by[1],
        about[2] + by[2],
    );
    mover.outer.rotation.set(0, 0, 0);

    if (now.turn) {
        mover.outer.rotation[now.turn.axis] = (now.turn.angle * Math.PI) / 180;
    }

    const glow = now.glow;

    if (!glow) {
        return;
    }

    const amount = Math.max(0, glow.amount);
    // Its own colour, unless told: an LED shines as its epoxy is
    const colour = new Color(
        glow.colour ?? mover.lit.at(-1)?.color ?? '#ffffff',
    );

    // A filament white hot, the glass round it lit softly by it; a coloured
    // body (an LED's epoxy, a display's segment) in its colour, not washed
    // out to white
    const bright = glow.hot ? (dark ? 3 : 4) : dark ? 3 * paler(colour) : 1.4;
    const round = dark ? 0.7 : 0.9;

    for (const material of mover.lit) {
        material.userData.opacity ??= material.opacity;
        const clear = 1 - material.userData.opacity;
        const around = !!glow.hot && clear > 0;
        // A pale diffuser (a display's segment) takes the colour it is lit
        // with, as it does, rather than glowing white over it
        material.userData.color ??= material.color.clone();

        if (glow.colour && !glow.hot && !around) {
            material.color
                .copy(material.userData.color)
                .lerp(colour, Math.min(amount, 1) * 0.85);
        }

        material.emissive.set(glow.colour ?? material.userData.color);
        material.emissiveIntensity =
            Math.min(amount, 1.6) * (around ? round : bright);
        // Lit, a clear body is filled with its light, not seen through
        material.opacity =
            1 - clear * (1 - Math.min(amount, 1) * (around ? 0.6 : 0.9));
    }

    if (mover.light) {
        mover.light.color = colour;
        mover.light.decay = dark ? 2 : 1;
        mover.light.intensity = dark
            ? Math.min(amount, 1.6) * glow.reach ** 2 * 0.25
            : Math.min(amount, 1.6) * 3;
    }
};
