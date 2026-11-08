// The robot's own blocks for Blockly (#153), and the toolbox they sit in
// beside Blockly's own control, logic, maths, text and variables. Loaded only
// with the editor: the compiler reads what these save without Blockly
// (compile.ts names each block and field here).
import type * as BlocklyCore from 'blockly/core';
import type { Rig } from '../rig';

type Blockly = typeof BlocklyCore;
type Menu = [string, string][];

const EVENT = 45;
const ACT = 200;
const SENSE = 160;

/** What the dropdowns offer: the design's own, and any a saved program names. */
export const offered = {
    sensors: [] as Menu,
    joints: [] as Menu,
    moves: [] as Menu,
    tips: [] as Menu,
};

const KIND_WORDS: Record<string, string> = {
    hinge: 'angle',
    slide: 'distance',
    wheel: 'speed',
};

/** The design's names for the dropdowns, with any the blocks name that it lost. */
export function offer(
    rig: Rig,
    named: {
        sensors: string[];
        joints: string[];
        moves: string[];
        tips?: string[];
    },
) {
    const withLost = (menu: Menu, names: string[]): Menu => [
        ...menu,
        ...names
            .filter((name) => name && !menu.some(([, value]) => value === name))
            .map((name): [string, string] => [`${name} (gone)`, name]),
    ];

    offered.sensors = withLost(
        rig.sensors.map((sensor) => [
            `${sensor.name} (${sensor.kind})`,
            sensor.name,
        ]),
        named.sensors,
    );
    offered.joints = withLost(
        rig.joints.map((joint) => [
            `${joint.name} ${KIND_WORDS[joint.kind]}`,
            joint.name,
        ]),
        named.joints,
    );
    offered.moves = withLost(
        rig.moves.map((move) => [move.name, move.name]),
        named.moves,
    );
    offered.tips = withLost(
        rig.tips.map((tip) => [tip.name, tip.name]),
        named.tips ?? [],
    );
}

const menuOf = (which: keyof typeof offered) => (): Menu =>
    offered[which].length ? offered[which] : [['(none)', '']];

let defined = false;

export function defineBlocks(B: Blockly): void {
    if (defined) {
        return;
    }

    defined = true;

    B.common.defineBlocksWithJsonArray([
        {
            type: 'robot_start',
            message0: 'when it starts',
            nextStatement: null,
            colour: EVENT,
            tooltip: 'What hangs under this runs when you press Run',
        },
        {
            type: 'robot_forever',
            message0: 'forever %1 %2',
            args0: [
                { type: 'input_dummy' },
                { type: 'input_statement', name: 'DO' },
            ],
            previousStatement: null,
            colour: EVENT,
            tooltip: 'Do these again and again until it is stopped',
        },
        {
            type: 'robot_wait',
            message0: 'wait %1 seconds',
            args0: [{ type: 'input_value', name: 'SECONDS', check: 'Number' }],
            previousStatement: null,
            nextStatement: null,
            inputsInline: true,
            colour: EVENT,
            tooltip: 'Hold here, the robot carrying on as it was set',
        },
        {
            type: 'robot_drive',
            message0: 'drive ahead %1 turn %2',
            args0: [
                { type: 'input_value', name: 'AHEAD', check: 'Number' },
                { type: 'input_value', name: 'TURN', check: 'Number' },
            ],
            previousStatement: null,
            nextStatement: null,
            inputsInline: true,
            colour: ACT,
            tooltip: 'Its wheels: ahead -1 to 1, turning left (+) or right (−)',
        },
        {
            type: 'robot_stop',
            message0: 'stop the wheels',
            previousStatement: null,
            nextStatement: null,
            colour: ACT,
            tooltip: 'Every wheel still',
        },
        {
            type: 'robot_print',
            message0: 'print %1',
            args0: [{ type: 'input_value', name: 'TEXT' }],
            previousStatement: null,
            nextStatement: null,
            colour: ACT,
            tooltip: 'Show a line under the blocks (Serial on an Arduino)',
        },
        {
            type: 'robot_time',
            message0: 'seconds since it started',
            output: 'Number',
            colour: SENSE,
            tooltip: 'Time since Run, in seconds',
        },
    ]);

    B.Blocks.robot_sensor = {
        init(this: BlocklyCore.Block) {
            this.appendDummyInput().appendField(
                new B.FieldDropdown(menuOf('sensors')),
                'SENSOR',
            );
            this.setOutput(true, 'Number');
            this.setColour(SENSE);
            this.setTooltip(
                'What the sensor reads: a distance in cm, a line or touch 1 or 0, light 0 to 1, an angle in degrees',
            );
        },
    };
    B.Blocks.robot_joint = {
        init(this: BlocklyCore.Block) {
            this.appendValueInput('VALUE')
                .setCheck('Number')
                .appendField('set')
                .appendField(new B.FieldDropdown(menuOf('joints')), 'JOINT')
                .appendField('to');
            this.setInputsInline(true);
            this.setPreviousStatement(true);
            this.setNextStatement(true);
            this.setColour(ACT);
            this.setTooltip(
                'A hinge’s angle in degrees, a slide’s distance, a wheel’s speed −1 to 1',
            );
        },
    };
    B.Blocks.robot_tip = {
        init(this: BlocklyCore.Block) {
            this.appendDummyInput()
                .appendField('move')
                .appendField(new B.FieldDropdown(menuOf('tips')), 'TIP')
                .appendField('to');
            this.appendValueInput('X').setCheck('Number').appendField('x');
            this.appendValueInput('Y').setCheck('Number').appendField('y');
            this.appendValueInput('Z').setCheck('Number').appendField('z');
            this.setInputsInline(true);
            this.setPreviousStatement(true);
            this.setNextStatement(true);
            this.setColour(ACT);
            this.setTooltip(
                'Its joints set so the tip gets to this place, in the design’s units; as near as it can when it can’t',
            );
        },
    };
    B.Blocks.robot_play = {
        init(this: BlocklyCore.Block) {
            this.appendDummyInput()
                .appendField('play')
                .appendField(new B.FieldDropdown(menuOf('moves')), 'MOVE')
                .appendField('to its end');
            this.setPreviousStatement(true);
            this.setNextStatement(true);
            this.setColour(ACT);
            this.setTooltip('Play one of its moves, and wait till it is done');
        },
    };
}

const number = (NUM: number) => ({
    shadow: { type: 'math_number', fields: { NUM } },
});

/** Blocks a challenge's toolbox always has: its start, and numbers to put in. */
const ALWAYS = new Set(['robot_start', 'math_number', 'text']);

/**
 * The toolbox, only the blocks `allowed` when a challenge says (#165): each
 * category with what is left of it, an empty one dropped; the variables'
 * own category only when setting a variable is allowed.
 */
export function toolboxFor(rig: Rig, allowed?: string[] | null) {
    const whole = fullToolboxFor(rig);

    if (!allowed?.length) {
        return whole;
    }

    const may = (type: string) => ALWAYS.has(type) || allowed.includes(type);

    return {
        ...whole,
        contents: whole.contents
            .map((category) => ({
                ...category,
                contents: (
                    category as { contents?: { type: string }[] }
                ).contents?.filter((block) => may(block.type)),
            }))
            .filter((category) =>
                (category as { custom?: string }).custom
                    ? may('variables_set')
                    : (category.contents?.length ?? 0) > 0,
            ),
    };
}

/** The toolbox: the robot's own first, the robot's parts it has. */
function fullToolboxFor(rig: Rig) {
    const robot: object[] = [];
    const wheels = rig.joints.some((joint) => joint.kind === 'wheel');

    if (rig.sensors.length) {
        robot.push({ kind: 'block', type: 'robot_sensor' });
    }

    if (rig.joints.length) {
        robot.push({
            kind: 'block',
            type: 'robot_joint',
            inputs: { VALUE: number(0) },
        });
    }

    if (rig.tips.length) {
        robot.push({
            kind: 'block',
            type: 'robot_tip',
            inputs: { X: number(100), Y: number(0), Z: number(100) },
        });
    }

    if (wheels) {
        robot.push(
            {
                kind: 'block',
                type: 'robot_drive',
                inputs: { AHEAD: number(0.5), TURN: number(0) },
            },
            { kind: 'block', type: 'robot_stop' },
        );
    }

    if (rig.moves.length) {
        robot.push({ kind: 'block', type: 'robot_play' });
    }

    robot.push(
        {
            kind: 'block',
            type: 'robot_print',
            inputs: {
                TEXT: { shadow: { type: 'text', fields: { TEXT: 'hello' } } },
            },
        },
        { kind: 'block', type: 'robot_time' },
    );

    return {
        kind: 'categoryToolbox',
        contents: [
            {
                kind: 'category',
                name: 'Robot',
                colour: String(ACT),
                contents: robot,
            },
            {
                kind: 'category',
                name: 'Control',
                colour: String(EVENT),
                contents: [
                    { kind: 'block', type: 'robot_start' },
                    { kind: 'block', type: 'robot_forever' },
                    {
                        kind: 'block',
                        type: 'robot_wait',
                        inputs: { SECONDS: number(1) },
                    },
                    { kind: 'block', type: 'controls_if' },
                    {
                        kind: 'block',
                        type: 'controls_if',
                        extraState: { hasElse: true },
                    },
                    {
                        kind: 'block',
                        type: 'controls_repeat_ext',
                        inputs: { TIMES: number(10) },
                    },
                    { kind: 'block', type: 'controls_whileUntil' },
                ],
            },
            {
                kind: 'category',
                name: 'Logic',
                categorystyle: 'logic_category',
                contents: [
                    { kind: 'block', type: 'logic_compare' },
                    { kind: 'block', type: 'logic_operation' },
                    { kind: 'block', type: 'logic_negate' },
                    { kind: 'block', type: 'logic_boolean' },
                ],
            },
            {
                kind: 'category',
                name: 'Maths',
                categorystyle: 'math_category',
                contents: [
                    { kind: 'block', type: 'math_number', fields: { NUM: 0 } },
                    {
                        kind: 'block',
                        type: 'math_arithmetic',
                        inputs: { A: number(1), B: number(1) },
                    },
                    {
                        kind: 'block',
                        type: 'math_single',
                        inputs: { NUM: number(9) },
                    },
                    {
                        kind: 'block',
                        type: 'math_round',
                        inputs: { NUM: number(3.1) },
                    },
                    {
                        kind: 'block',
                        type: 'math_modulo',
                        inputs: { DIVIDEND: number(64), DIVISOR: number(10) },
                    },
                    {
                        kind: 'block',
                        type: 'math_constrain',
                        inputs: { LOW: number(0), HIGH: number(100) },
                    },
                    {
                        kind: 'block',
                        type: 'math_random_int',
                        inputs: { FROM: number(1), TO: number(6) },
                    },
                ],
            },
            {
                kind: 'category',
                name: 'Text',
                categorystyle: 'text_category',
                contents: [
                    { kind: 'block', type: 'text' },
                    { kind: 'block', type: 'text_join' },
                ],
            },
            {
                kind: 'category',
                name: 'Variables',
                categorystyle: 'variable_category',
                custom: 'VARIABLE',
            },
        ],
    };
}

/** The page's own colours round the blocks, light and dark. */
export function themesOf(B: Blockly) {
    const base = B.Themes.Classic;
    const light = B.Theme.defineTheme('zyrenn-light', {
        name: 'zyrenn-light',
        base,
        componentStyles: {
            workspaceBackgroundColour: '#ffffff',
            toolboxBackgroundColour: '#f4f4f5',
            toolboxForegroundColour: '#27272a',
            flyoutBackgroundColour: '#e4e4e7',
            flyoutForegroundColour: '#27272a',
            flyoutOpacity: 0.95,
            scrollbarColour: '#a1a1aa',
            insertionMarkerColour: '#000000',
            insertionMarkerOpacity: 0.3,
        },
    });
    const dark = B.Theme.defineTheme('zyrenn-dark', {
        name: 'zyrenn-dark',
        base,
        componentStyles: {
            workspaceBackgroundColour: '#18181b',
            toolboxBackgroundColour: '#27272a',
            toolboxForegroundColour: '#e4e4e7',
            flyoutBackgroundColour: '#3f3f46',
            flyoutForegroundColour: '#e4e4e7',
            flyoutOpacity: 0.95,
            scrollbarColour: '#71717a',
            insertionMarkerColour: '#ffffff',
            insertionMarkerOpacity: 0.3,
        },
    });

    return { light, dark };
}

/** The names a saved program's blocks pick, so a lost one still shows. */
export function namesIn(state: unknown) {
    const named = {
        sensors: [] as string[],
        joints: [] as string[],
        moves: [] as string[],
        tips: [] as string[],
    };
    const look = (value: unknown): void => {
        if (Array.isArray(value)) {
            value.forEach(look);
        } else if (value && typeof value === 'object') {
            const block = value as {
                type?: string;
                fields?: Record<string, unknown>;
            };
            const field = (name: string) => {
                const said = block.fields?.[name];

                return typeof said === 'string' ? said : '';
            };

            if (block.type === 'robot_sensor') {
                named.sensors.push(field('SENSOR'));
            } else if (block.type === 'robot_joint') {
                named.joints.push(field('JOINT'));
            } else if (block.type === 'robot_play') {
                named.moves.push(field('MOVE'));
            } else if (block.type === 'robot_tip') {
                named.tips.push(field('TIP'));
            }

            Object.values(value).forEach(look);
        }
    };

    look(state);

    return named;
}
