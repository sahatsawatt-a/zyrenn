// What moves a robot's joints in the real world (#166): each joint that
// moves names the motor or servo that moves it ("by elbow_servo"), a part
// from the Parts library -- or says it is moved by hand ("motor none"). One
// that does neither moves on the screen only: it is warned of, never
// refused, so a design that worked before still works. PHP says the same
// (RobotText::undriven), for get-design.
import { LIBRARY } from '../system/library';
import type { DesignText, Problem } from './parse';
import type { JointLine } from './robot';

/** The library's parts that move something: motors and servos, not their horns. */
export const MOTORS = new Set(
    LIBRARY.filter(
        (part) => part.group === 'Motors and servos' && !/horn/.test(part.ref),
    ).map((part) => part.ref),
);

const WORDS: Record<JointLine['kind'], [string, string]> = {
    hinge: ['turns', 'turns it'],
    slide: ['slides', 'moves it'],
    wheel: ['spins', 'spins it'],
};

/** Each joint that moves on the screen alone: nothing real named to move it. */
export function undriven(read: DesignText): Problem[] {
    const refs = new Map(
        read.parts
            .filter((part) => part.shape === 'component' && part.ref)
            .map((part) => [part.name, part.ref!]),
    );
    const out: Problem[] = [];

    for (const joint of read.robot.joints) {
        if (joint.motor === 'none') {
            continue;
        }

        const [does, doesIt] = WORDS[joint.kind];

        if (!joint.by.length) {
            out.push({
                line: joint.line,
                message: `${joint.name} ${does}, but nothing real ${doesIt}: name its motor or servo, "by ${joint.name}_servo", or say "motor none" if it is moved by hand`,
            });

            continue;
        }

        const real = joint.by.filter((name) =>
            MOTORS.has(refs.get(name) ?? ''),
        );

        if (!real.length) {
            out.push({
                line: joint.line,
                message: `${joint.name} is moved by ${joint.by.join(', ')}, which isn't a motor or servo from the Parts library`,
            });
        }
    }

    return out;
}
