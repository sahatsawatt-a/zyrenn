// A robot's bodies built, each on its own: the base and each joint's parts,
// with their holes cut from them alone. What is drawn, and what the physics
// weighs and bumps, both come from here.
import type { Built, Components } from '@/features/designs/engine/build';
import { buildDesign } from '@/features/designs/engine/build';
import type { Part } from '@/features/designs/lang/evaluate';
import type { BodyParts } from './physics';
import type { Rig } from './rig';

export type Bodies = {
    /** Each body as built, by its key ("" the base), in the design's units. */
    built: Map<string, Built>;
    /** Each body's solid parts, for the physics. */
    parts: BodyParts;
};

export async function buildBodies(
    rig: Rig,
    parts: Part[],
    components: Components = {},
): Promise<Bodies> {
    const built = new Map<string, Built>();
    const bodyParts: BodyParts = {};

    await Promise.all(
        rig.bodies.map(async (body) => {
            const own = parts.filter((part) => body.parts.includes(part.name));
            const made = await buildDesign(own, rig.mm, components);
            built.set(body.key, made);
            bodyParts[body.key] = own
                .filter(
                    (part) =>
                        !part.hole && !part.ghost && made.parts[part.name],
                )
                .map((part) => ({
                    name: part.name,
                    mesh: made.parts[part.name],
                    // A ball under a car's base rolls as a caster does: a
                    // sphere, or the library's ball caster (#150)
                    slippery:
                        body.key === '' &&
                        rig.base === 'free' &&
                        (part.shape.kind === 'sphere' ||
                            (part.shape.kind === 'component' &&
                                part.shape.ref === 'system:ball_caster')),
                }));
        }),
    );

    return { built, parts: bodyParts };
}
