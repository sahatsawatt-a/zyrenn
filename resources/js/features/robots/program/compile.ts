// A program's blocks read into what it says (#153): statements and the
// values they work out, from Blockly's saved JSON -- no Blockly needed. The
// runner steps through it on the robot here (run.ts); the Arduino writer
// says the same in C (arduino.ts). Only what hangs under "when it starts"
// runs; a block left loose, or turned off, is passed over.
import type { BlockState, Workspace } from './types';

export type BinaryOp = '+' | '-' | '*' | '/' | '^' | '%';
export type CompareOp = '==' | '!=' | '<' | '<=' | '>' | '>=';
export type MathFn =
    | 'sqrt'
    | 'abs'
    | 'neg'
    | 'ln'
    | 'log10'
    | 'exp'
    | 'pow10'
    | 'round'
    | 'ceil'
    | 'floor';

export type Expr =
    | { k: 'num'; v: number }
    | { k: 'text'; v: string }
    | { k: 'join'; parts: Expr[] }
    | { k: 'var'; name: string }
    | { k: 'sensor'; name: string }
    | { k: 'time' }
    | { k: 'bin'; op: BinaryOp; a: Expr; b: Expr }
    | { k: 'cmp'; op: CompareOp; a: Expr; b: Expr }
    | { k: 'and' | 'or'; a: Expr; b: Expr }
    | { k: 'not'; a: Expr }
    | { k: 'fn'; fn: MathFn; a: Expr }
    | { k: 'constrain'; v: Expr; lo: Expr; hi: Expr }
    | { k: 'random'; from: Expr; to: Expr };

export type Stmt = { id: string } & (
    | { k: 'set'; name: string; e: Expr }
    | { k: 'change'; name: string; e: Expr }
    | {
          k: 'if';
          arms: { cond: Expr; body: Stmt[] }[];
          otherwise: Stmt[] | null;
      }
    | { k: 'repeat'; times: Expr; body: Stmt[] }
    | { k: 'while'; cond: Expr; until: boolean; body: Stmt[] }
    | { k: 'forever'; body: Stmt[] }
    | { k: 'wait'; e: Expr }
    | { k: 'joint'; name: string; e: Expr }
    | { k: 'tip'; name: string; x: Expr; y: Expr; z: Expr }
    | { k: 'drive'; ahead: Expr; turn: Expr }
    | { k: 'play'; name: string }
    | { k: 'print'; e: Expr }
);

export type Compiled = {
    body: Stmt[];
    /** Its variables, by name, in the order first met. */
    vars: string[];
    /** What is wrong, in words: a block it can't run, a sensor it hasn't. */
    problems: string[];
    /** Whether there is a "when it starts" to run from at all. */
    started: boolean;
};

/** The names a program may use: its design's joints, sensors and moves. */
export type Known = {
    joints: string[];
    sensors: string[];
    moves: string[];
    tips?: string[];
};

const BINARY: Record<string, BinaryOp> = {
    ADD: '+',
    MINUS: '-',
    MULTIPLY: '*',
    DIVIDE: '/',
    POWER: '^',
};
const COMPARE: Record<string, CompareOp> = {
    EQ: '==',
    NEQ: '!=',
    LT: '<',
    LTE: '<=',
    GT: '>',
    GTE: '>=',
};
const SINGLE: Record<string, MathFn> = {
    ROOT: 'sqrt',
    ABS: 'abs',
    NEG: 'neg',
    LN: 'ln',
    LOG10: 'log10',
    EXP: 'exp',
    POW10: 'pow10',
    ROUND: 'round',
    ROUNDUP: 'ceil',
    ROUNDDOWN: 'floor',
};

const off = (block: BlockState) =>
    block.enabled === false || (block.disabledReasons?.length ?? 0) > 0;

/** The program under the first "when it starts", read. */
export function compileProgram(
    workspace: Workspace | null | undefined,
    known?: Known,
): Compiled {
    const problems = new Set<string>();
    const vars: string[] = [];
    const names = new Map(
        (workspace?.variables ?? []).map((each) => [each.id, each.name]),
    );
    const top = workspace?.blocks?.blocks ?? [];
    const start = top.find(
        (block) => block.type === 'robot_start' && !off(block),
    );

    const field = (block: BlockState, name: string): string => {
        const value = block.fields?.[name];

        if (value && typeof value === 'object') {
            const variable = value as { id?: string; name?: string };

            return (
                (variable.id ? names.get(variable.id) : undefined) ??
                variable.name ??
                ''
            );
        }

        return typeof value === 'string' || typeof value === 'number'
            ? String(value)
            : '';
    };
    const variable = (block: BlockState) => {
        const name = field(block, 'VAR') || 'item';

        if (!vars.includes(name)) {
            vars.push(name);
        }

        return name;
    };
    const named = (name: string, among: keyof Known, what: string): string => {
        if (!name) {
            problems.add(`A block has no ${what} picked.`);
        } else if (known && !(known[among] ?? []).includes(name)) {
            problems.add(`It has no ${what} called “${name}”.`);
        }

        return name;
    };

    const input = (block: BlockState, name: string) => {
        const slot = block.inputs?.[name];

        return slot?.block ?? slot?.shadow;
    };
    const value = (block: BlockState, name: string, otherwise = 0): Expr => {
        const inner = input(block, name);

        return inner && !off(inner) ? expr(inner) : { k: 'num', v: otherwise };
    };

    const expr = (block: BlockState): Expr => {
        switch (block.type) {
            case 'math_number': {
                const v = Number(field(block, 'NUM'));

                return { k: 'num', v: Number.isFinite(v) ? v : 0 };
            }
            case 'text':
                return { k: 'text', v: field(block, 'TEXT') };
            case 'text_join': {
                const extra =
                    typeof block.extraState === 'object'
                        ? block.extraState
                        : {};
                const count = Number(extra.itemCount ?? 2) || 0;

                return {
                    k: 'join',
                    parts: Array.from({ length: count }, (_, i) => {
                        const inner = input(block, `ADD${i}`);

                        return inner && !off(inner)
                            ? expr(inner)
                            : ({ k: 'text', v: '' } as Expr);
                    }),
                };
            }
            case 'logic_boolean':
                return { k: 'num', v: field(block, 'BOOL') === 'TRUE' ? 1 : 0 };
            case 'variables_get':
                return { k: 'var', name: variable(block) };
            case 'robot_sensor':
                return {
                    k: 'sensor',
                    name: named(field(block, 'SENSOR'), 'sensors', 'sensor'),
                };
            case 'robot_time':
                return { k: 'time' };
            case 'math_arithmetic':
                return {
                    k: 'bin',
                    op: BINARY[field(block, 'OP')] ?? '+',
                    a: value(block, 'A'),
                    b: value(block, 'B'),
                };
            case 'math_modulo':
                return {
                    k: 'bin',
                    op: '%',
                    a: value(block, 'DIVIDEND'),
                    b: value(block, 'DIVISOR', 1),
                };
            case 'logic_compare':
                return {
                    k: 'cmp',
                    op: COMPARE[field(block, 'OP')] ?? '==',
                    a: value(block, 'A'),
                    b: value(block, 'B'),
                };
            case 'logic_operation':
                return {
                    k: field(block, 'OP') === 'OR' ? 'or' : 'and',
                    a: value(block, 'A'),
                    b: value(block, 'B'),
                };
            case 'logic_negate':
                return { k: 'not', a: value(block, 'BOOL') };
            case 'math_single':
            case 'math_round':
                return {
                    k: 'fn',
                    fn: SINGLE[field(block, 'OP')] ?? 'abs',
                    a: value(block, 'NUM'),
                };
            case 'math_constrain':
                return {
                    k: 'constrain',
                    v: value(block, 'VALUE'),
                    lo: value(block, 'LOW'),
                    hi: value(block, 'HIGH', 100),
                };
            case 'math_random_int':
                return {
                    k: 'random',
                    from: value(block, 'FROM', 1),
                    to: value(block, 'TO', 100),
                };
            default:
                problems.add(`“${block.type}” blocks can’t run on a robot.`);

                return { k: 'num', v: 0 };
        }
    };

    const chain = (first: BlockState | undefined): Stmt[] => {
        const out: Stmt[] = [];

        for (let block = first; block; block = block.next?.block) {
            if (!off(block)) {
                const made = stmt(block);

                if (made) {
                    out.push(made);
                }
            }
        }

        return out;
    };
    const body = (block: BlockState, name: string) => chain(input(block, name));

    const stmt = (block: BlockState): Stmt | null => {
        const id = block.id ?? '';

        switch (block.type) {
            case 'variables_set':
                return {
                    id,
                    k: 'set',
                    name: variable(block),
                    e: value(block, 'VALUE'),
                };
            case 'math_change':
                return {
                    id,
                    k: 'change',
                    name: variable(block),
                    e: value(block, 'DELTA', 1),
                };
            case 'controls_if': {
                const extra =
                    typeof block.extraState === 'object'
                        ? block.extraState
                        : {};
                const more = Number(extra.elseIfCount ?? 0) || 0;
                const arms = Array.from({ length: more + 1 }, (_, i) => ({
                    cond: value(block, `IF${i}`),
                    body: body(block, `DO${i}`),
                }));

                return {
                    id,
                    k: 'if',
                    arms,
                    otherwise: extra.hasElse ? body(block, 'ELSE') : null,
                };
            }
            case 'controls_repeat_ext':
                return {
                    id,
                    k: 'repeat',
                    times: value(block, 'TIMES', 10),
                    body: body(block, 'DO'),
                };
            case 'controls_repeat':
                return {
                    id,
                    k: 'repeat',
                    times: { k: 'num', v: Number(field(block, 'TIMES')) || 0 },
                    body: body(block, 'DO'),
                };
            case 'controls_whileUntil':
                return {
                    id,
                    k: 'while',
                    cond: value(block, 'BOOL'),
                    until: field(block, 'MODE') === 'UNTIL',
                    body: body(block, 'DO'),
                };
            case 'robot_forever':
                return { id, k: 'forever', body: body(block, 'DO') };
            case 'robot_wait':
                return { id, k: 'wait', e: value(block, 'SECONDS', 1) };
            case 'robot_joint':
                return {
                    id,
                    k: 'joint',
                    name: named(field(block, 'JOINT'), 'joints', 'joint'),
                    e: value(block, 'VALUE'),
                };
            case 'robot_tip':
                return {
                    id,
                    k: 'tip',
                    name: named(field(block, 'TIP'), 'tips', 'tip'),
                    x: value(block, 'X'),
                    y: value(block, 'Y'),
                    z: value(block, 'Z'),
                };
            case 'robot_drive':
                return {
                    id,
                    k: 'drive',
                    ahead: value(block, 'AHEAD'),
                    turn: value(block, 'TURN'),
                };
            case 'robot_stop':
                return {
                    id,
                    k: 'drive',
                    ahead: { k: 'num', v: 0 },
                    turn: { k: 'num', v: 0 },
                };
            case 'robot_play':
                return {
                    id,
                    k: 'play',
                    name: named(field(block, 'MOVE'), 'moves', 'move'),
                };
            case 'robot_print':
                return { id, k: 'print', e: value(block, 'TEXT') };
            case 'robot_start':
                return null;
            default:
                problems.add(`“${block.type}” blocks can’t run on a robot.`);

                return null;
        }
    };

    if (!start) {
        return {
            body: [],
            vars,
            problems: ['Put blocks under “when it starts” to run them.'],
            started: false,
        };
    }

    const out = chain(start.next?.block);

    return { body: out, vars, problems: [...problems], started: true };
}
