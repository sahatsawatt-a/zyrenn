// A program run on the robot here (#153), a little each frame: its
// statements laid out as a list of steps with jumps, and stepped through up
// to a budget a frame. A wait, or a move played, holds it till its time; a
// loop with no wait in it runs its budget and goes on next frame -- so no
// program, however written, can hold the page up. Nothing is eval'd.
import type { Compiled, Expr, MathFn, Stmt } from './compile';

/** What a program does its work through: the robot, or a test's world. */
export type Actor = {
    read: (sensor: string) => number;
    setJoint: (joint: string, value: number) => void;
    /** Its joints set so a tip gets to a place, in the design's units (#164). */
    reach?: (tip: string, at: [number, number, number]) => void;
    drive: (ahead: number, turn: number) => void;
    /** A move started; how long it lasts, in seconds. */
    play: (move: string) => number;
    print: (line: string) => void;
};

export type Op =
    | { op: 'set'; name: string; e: Expr; id: string }
    | { op: 'jump'; to: number; id: string }
    | { op: 'unless'; e: Expr; to: number; id: string }
    | { op: 'wait'; e: Expr; id: string }
    | { op: 'joint'; name: string; e: Expr; id: string }
    | { op: 'tip'; name: string; x: Expr; y: Expr; z: Expr; id: string }
    | { op: 'drive'; ahead: Expr; turn: Expr; id: string }
    | { op: 'play'; name: string; id: string }
    | { op: 'print'; e: Expr; id: string };

/** The most steps a frame: plenty for any sensible loop, little time. */
export const BUDGET = 2000;

/** A program's statements as steps, its loops as jumps back. */
export function layOut(compiled: Compiled): Op[] {
    const ops: Op[] = [];
    let hidden = 0;
    const add = (op: Op) => ops.push(op) - 1;

    const block = (stmts: Stmt[]) => stmts.forEach(each);
    const each = (stmt: Stmt) => {
        const id = stmt.id;

        switch (stmt.k) {
            case 'set':
                add({ op: 'set', name: stmt.name, e: stmt.e, id });
                break;
            case 'change':
                add({
                    op: 'set',
                    name: stmt.name,
                    e: {
                        k: 'bin',
                        op: '+',
                        a: { k: 'var', name: stmt.name },
                        b: stmt.e,
                    },
                    id,
                });
                break;
            case 'if': {
                const ends: number[] = [];

                for (const arm of stmt.arms) {
                    const test = add({ op: 'unless', e: arm.cond, to: -1, id });
                    block(arm.body);
                    ends.push(add({ op: 'jump', to: -1, id }));
                    (ops[test] as { to: number }).to = ops.length;
                }

                if (stmt.otherwise) {
                    block(stmt.otherwise);
                }

                ends.forEach(
                    (at) => ((ops[at] as { to: number }).to = ops.length),
                );
                break;
            }
            case 'repeat': {
                // Counted in variables of its own, that no block can name
                const count = `#${hidden++}`;
                const times = `#${hidden++}`;
                add({ op: 'set', name: times, e: stmt.times, id });
                add({ op: 'set', name: count, e: { k: 'num', v: 0 }, id });
                const top = ops.length;
                const test = add({
                    op: 'unless',
                    e: {
                        k: 'cmp',
                        op: '<',
                        a: { k: 'var', name: count },
                        b: { k: 'var', name: times },
                    },
                    to: -1,
                    id,
                });
                block(stmt.body);
                add({
                    op: 'set',
                    name: count,
                    e: {
                        k: 'bin',
                        op: '+',
                        a: { k: 'var', name: count },
                        b: { k: 'num', v: 1 },
                    },
                    id,
                });
                add({ op: 'jump', to: top, id });
                (ops[test] as { to: number }).to = ops.length;
                break;
            }
            case 'while': {
                const top = ops.length;
                const test = add({
                    op: 'unless',
                    e: stmt.until ? { k: 'not', a: stmt.cond } : stmt.cond,
                    to: -1,
                    id,
                });
                block(stmt.body);
                add({ op: 'jump', to: top, id });
                (ops[test] as { to: number }).to = ops.length;
                break;
            }
            case 'forever': {
                const top = ops.length;
                block(stmt.body);
                add({ op: 'jump', to: top, id });
                break;
            }
            case 'wait':
                add({ op: 'wait', e: stmt.e, id });
                break;
            case 'joint':
                add({ op: 'joint', name: stmt.name, e: stmt.e, id });
                break;
            case 'tip':
                add({
                    op: 'tip',
                    name: stmt.name,
                    x: stmt.x,
                    y: stmt.y,
                    z: stmt.z,
                    id,
                });
                break;
            case 'drive':
                add({
                    op: 'drive',
                    ahead: stmt.ahead,
                    turn: stmt.turn,
                    id,
                });
                break;
            case 'play':
                add({ op: 'play', name: stmt.name, id });
                break;
            case 'print':
                add({ op: 'print', e: stmt.e, id });
                break;
        }
    };

    block(compiled.body);

    return ops;
}

type Value = number | string;

const FNS: Record<MathFn, (x: number) => number> = {
    sqrt: Math.sqrt,
    abs: Math.abs,
    neg: (x) => -x,
    ln: Math.log,
    log10: Math.log10,
    exp: Math.exp,
    pow10: (x) => 10 ** x,
    round: Math.round,
    ceil: Math.ceil,
    floor: Math.floor,
};

const num = (value: Value) => {
    const n = typeof value === 'number' ? value : Number(value);

    return Number.isFinite(n) ? n : 0;
};
const truthy = (value: Value) =>
    typeof value === 'string'
        ? value !== ''
        : value !== 0 && !Number.isNaN(value);

/** A number said shortly: 0.1 + 0.2 as 0.3, not 0.30000000000000004. */
export const said = (value: Value) =>
    typeof value === 'string'
        ? value
        : Number.isInteger(value)
          ? String(value)
          : String(Number(value.toFixed(4)));

export class Runner {
    readonly ops: Op[];
    /** Seconds since it started. */
    time = 0;
    /** The block it is on: the one doing or waiting now. */
    current: string | null = null;
    done = false;
    /** What went wrong while running, if it stopped for it. */
    problem = '';
    private pc = 0;
    private until = 0;
    private readonly vars = new Map<string, Value>();

    constructor(
        compiled: Compiled,
        private readonly actor: Actor,
        private readonly budget = BUDGET,
        private readonly random: () => number = Math.random,
    ) {
        this.ops = layOut(compiled);
        compiled.vars.forEach((name) => this.vars.set(name, 0));
        this.done = this.ops.length === 0;
    }

    /** Its time moved on by dt seconds, and as many steps done as it may. */
    step(dt: number): void {
        this.time += dt;

        if (this.done || this.time < this.until) {
            return;
        }

        for (let left = this.budget; left > 0; left--) {
            if (this.pc >= this.ops.length) {
                this.done = true;
                this.current = null;

                return;
            }

            const op = this.ops[this.pc];
            this.current = op.id;
            this.pc++;

            switch (op.op) {
                case 'set':
                    this.vars.set(op.name, this.value(op.e));
                    break;
                case 'jump':
                    this.pc = op.to;
                    break;
                case 'unless':
                    if (!truthy(this.value(op.e))) {
                        this.pc = op.to;
                    }

                    break;
                case 'wait':
                    // Held from now: a wait of 0 still lets a frame go by
                    this.until = this.time + Math.max(0, num(this.value(op.e)));

                    return;
                case 'joint':
                    this.actor.setJoint(op.name, num(this.value(op.e)));
                    break;
                case 'tip':
                    this.actor.reach?.(op.name, [
                        num(this.value(op.x)),
                        num(this.value(op.y)),
                        num(this.value(op.z)),
                    ]);
                    break;
                case 'drive':
                    this.actor.drive(
                        num(this.value(op.ahead)),
                        num(this.value(op.turn)),
                    );
                    break;
                case 'play':
                    this.until =
                        this.time + Math.max(0, this.actor.play(op.name));

                    return;
                case 'print':
                    this.actor.print(said(this.value(op.e)));
                    break;
            }
        }
    }

    /** A variable's value now, for showing. */
    variable(name: string): Value | undefined {
        return this.vars.get(name);
    }

    private value(e: Expr): Value {
        switch (e.k) {
            case 'num':
                return e.v;
            case 'text':
                return e.v;
            case 'join':
                return e.parts.map((part) => said(this.value(part))).join('');
            case 'var':
                return this.vars.get(e.name) ?? 0;
            case 'sensor':
                return this.actor.read(e.name);
            case 'time':
                return this.time;
            case 'bin': {
                const a = this.value(e.a);
                const b = this.value(e.b);

                // Words joined, as a print of "seen " + a number wants
                if (
                    e.op === '+' &&
                    (typeof a === 'string' || typeof b === 'string')
                ) {
                    return said(a) + said(b);
                }

                const [x, y] = [num(a), num(b)];

                switch (e.op) {
                    case '+':
                        return x + y;
                    case '-':
                        return x - y;
                    case '*':
                        return x * y;
                    case '/':
                        return y === 0 ? 0 : x / y;
                    case '^':
                        return x ** y;
                    case '%':
                        return y === 0 ? 0 : x % y;
                }

                return 0;
            }
            case 'cmp': {
                const a = this.value(e.a);
                const b = this.value(e.b);

                if (e.op === '==' || e.op === '!=') {
                    const same =
                        typeof a === 'string' || typeof b === 'string'
                            ? said(a) === said(b)
                            : a === b;

                    return Number(e.op === '==' ? same : !same);
                }

                const [x, y] = [num(a), num(b)];

                return Number(
                    e.op === '<'
                        ? x < y
                        : e.op === '<='
                          ? x <= y
                          : e.op === '>'
                            ? x > y
                            : x >= y,
                );
            }
            case 'and':
                return Number(
                    truthy(this.value(e.a)) && truthy(this.value(e.b)),
                );
            case 'or':
                return Number(
                    truthy(this.value(e.a)) || truthy(this.value(e.b)),
                );
            case 'not':
                return Number(!truthy(this.value(e.a)));
            case 'fn': {
                const out = FNS[e.fn](num(this.value(e.a)));

                return Number.isFinite(out) ? out : 0;
            }
            case 'constrain': {
                const lo = num(this.value(e.lo));
                const hi = num(this.value(e.hi));

                return Math.min(Math.max(num(this.value(e.v)), lo), hi);
            }
            case 'random': {
                const from = Math.ceil(num(this.value(e.from)));
                const to = Math.floor(num(this.value(e.to)));
                const [lo, hi] = from <= to ? [from, to] : [to, from];

                return lo + Math.floor(this.random() * (hi - lo + 1));
            }
        }
    }
}
