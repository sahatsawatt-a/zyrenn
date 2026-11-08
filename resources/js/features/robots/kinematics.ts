// A robot posed by its joints alone, with nothing to push against: where
// each body is when each joint is at a value. Used to pose it by sliders and
// play a move without the physics, and to say where a sensor is -- and what
// the sensors that read the robot itself (#154) say then.
import { Matrix4, Vector3 } from 'three';
import type { Rig, Vec3 } from './rig';
import { axisOf } from './rig';

/**
 * Each body's place, by its key ("" the base), in the design's units. A
 * wheel's value here is how far round it has turned, in degrees.
 */
export function poseBodies(
    rig: Rig,
    values: Record<string, number>,
): Map<string, Matrix4> {
    const placed = new Map<string, Matrix4>([['', new Matrix4()]]);

    // Parents come first in the rig, so each is placed before its children
    for (const joint of rig.joints) {
        const parent = placed.get(joint.parent ?? '') ?? new Matrix4();
        const value = values[joint.name] ?? 0;
        const [x, y, z] = joint.at;
        const own =
            joint.kind === 'slide'
                ? new Matrix4().makeTranslation(
                      new Vector3(...axisOf(joint.axis)).multiplyScalar(value),
                  )
                : new Matrix4()
                      .makeTranslation(x, y, z)
                      .multiply(
                          new Matrix4().makeRotationAxis(
                              new Vector3(...axisOf(joint.axis)),
                              (value * Math.PI) / 180,
                          ),
                      )
                      .multiply(new Matrix4().makeTranslation(-x, -y, -z));

        placed.set(joint.name, parent.clone().multiply(own));
    }

    return placed;
}

/** A point of a body, at rest, where the body is now. */
export const placeOf = (where: Matrix4, at: Vec3): Vec3 =>
    new Vector3(...at).applyMatrix4(where).toArray() as Vec3;

/** A way of a body, at rest, the way it faces now. */
export const wayOf = (where: Matrix4, facing: Vec3): Vec3 =>
    new Vector3(...facing).transformDirection(where).toArray() as Vec3;

/**
 * How a body leans and faces, degrees, from the way its front (its +x)
 * points: its tilt is its front above or below level, + when it leans
 * forward, nose down -- a turn about its own y, as an IMU's pitch; its
 * heading is the way its front points round z, 0 along the world's +x and +
 * anticlockwise seen from above, -180 to 180.
 */
export function leanOf([x, y, z]: Vec3): { tilt: number; heading: number } {
    return {
        tilt: (Math.atan2(-z, Math.hypot(x, y)) * 180) / Math.PI,
        heading: (Math.atan2(y, x) * 180) / Math.PI,
    };
}

/**
 * What the robot's own sensors read posed (#154): a tilt and heading of the
 * body each is on, a joint's angle (a wheel's how far round). Those that
 * read the world read nothing here, where there is no world.
 */
export function poseSensors(
    rig: Rig,
    placed: Map<string, Matrix4>,
    values: Record<string, number>,
): Record<string, number> {
    const out: Record<string, number> = {};

    for (const sensor of rig.sensors) {
        if (sensor.kind === 'angle') {
            out[sensor.name] = values[sensor.on ?? ''] ?? 0;
        } else if (sensor.kind === 'tilt' || sensor.kind === 'heading') {
            const where = placed.get(sensor.on ?? '') ?? new Matrix4();
            out[sensor.name] =
                Math.round(leanOf(wayOf(where, [1, 0, 0]))[sensor.kind] * 100) /
                100;
        }
    }

    return out;
}
