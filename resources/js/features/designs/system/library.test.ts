import { describe, expect, it } from 'vitest';
import { parseDesign } from '../lang/parse';
import { GROUPS, LIBRARY, findParts, placePart } from './library';
import type { LibraryPart } from './library';

const servo: LibraryPart = {
    ref: 'system:sg90',
    name: 'sg90',
    title: 'SG90 micro servo',
    about: '',
    group: 'Motors and servos',
    use: '',
    sizes: [],
    mounts: [],
    piece: false,
    kit: {
        moves: { ref: 'system:sg90_horn', at: [5.5, 0, 26.7] },
        joint: {
            kind: 'hinge',
            axis: 'z',
            at: [5.5, 0, 26.7],
            from: -90,
            to: 90,
            torque: 1.8,
            speed: 600,
        },
    },
};

const bolt: LibraryPart = {
    ...servo,
    ref: 'system:socket_screw',
    name: 'socket_screw',
    group: 'Screws and bolts',
    kit: null,
    sizes: [{ label: 'M4 × 20', with: { d: 4, length: 20 } }],
};

describe('the parts library', () => {
    it('lists the system parts, each in a group it knows', () => {
        expect(LIBRARY.length).toBeGreaterThan(10);
        expect(LIBRARY.every((part) => GROUPS.includes(part.group))).toBe(true);
        expect(
            findParts('arduino uno').some(
                (part) => part.name === 'arduino_uno',
            ),
        ).toBe(true);
    });

    it('places a sized part at its size', () => {
        const { source, name } = placePart(
            'base: box 10, 10, 2',
            bolt,
            [20, 0, 0],
            bolt.sizes[0],
        );

        expect(name).toBe('socket_screw');
        expect(source).toContain(
            'socket_screw: component system:socket_screw with d = 4, length = 20 at 20, 0, 0',
        );
        expect(parseDesign(source).problems).toEqual([]);
    });

    it('places a part that moves as its kit: body, moving piece, and a joint carrying it', () => {
        const { source } = placePart('base: box 10, 10, 2', servo, [10, 0, 2]);
        const read = parseDesign(source);

        expect(read.problems).toEqual([]);
        expect(read.parts.map((part) => part.name)).toEqual([
            'base',
            'sg90',
            'sg90_horn',
        ]);
        expect(read.robot.joints[0]).toMatchObject({
            name: 'sg90_joint',
            kind: 'hinge',
            axis: 'z',
            at: ['15.5', '0', '28.7'],
            from: '-90',
            to: '90',
            parts: ['sg90_horn'],
            torque: '1.8',
            speed: '600',
        });

        // A second one gets names of its own
        const again = parseDesign(placePart(source, servo, [40, 0, 2]).source);

        expect(again.problems).toEqual([]);
        expect(again.robot.joints.map((joint) => joint.name)).toEqual([
            'sg90_joint',
            'sg902_joint',
        ]);
    });
});
