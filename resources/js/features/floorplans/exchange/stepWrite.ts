// A STEP physical file (ISO 10303-21) written (#140): each value as STEP
// writes it -- references, .ENUM.s, typed values, integers and reals, strings
// with their escapes, $ and * -- and the DATA section's entities numbered as
// they are added. What the entities are is ifc.ts's.

export type Ref = { readonly ref: number };

export class Enum {
    constructor(readonly name: string) {}
}

export class Typed {
    constructor(
        readonly type: string,
        readonly value: Arg,
    ) {}
}

export class Int {
    constructor(readonly value: number) {}
}

export const DERIVED = Symbol('derived');

export type Arg =
    | Ref
    | Enum
    | Typed
    | Int
    | number
    | string
    | null
    | undefined
    | typeof DERIVED
    | Arg[];

export const e = (name: string) => new Enum(name);
export const int = (value: number) => new Int(Math.round(value) || 0);
export const label = (value: string) => new Typed('IFCLABEL', value);
export const bool = (value: boolean) =>
    new Typed('IFCBOOLEAN', e(value ? 'T' : 'F'));
export const length = (metres: number) => new Typed('IFCLENGTHMEASURE', metres);
export const positive = (metres: number) =>
    new Typed('IFCPOSITIVELENGTHMEASURE', metres);

/** A text as STEP writes it: quoted, quotes and backslashes doubled, all but plain ASCII as \X2\ (UTF-16) or \X4\. */
export function stepString(text: string): string {
    let out = "'";
    let wide: string[] = [];
    const flush = () => {
        if (wide.length) {
            out += `\\X2\\${wide.join('')}\\X0\\`;
            wide = [];
        }
    };

    for (const char of text) {
        const code = char.codePointAt(0)!;

        if (code >= 0x20 && code <= 0x7e) {
            flush();
            out += char === "'" ? "''" : char === '\\' ? '\\\\' : char;
        } else if (code > 0xffff) {
            flush();
            out += `\\X4\\${code.toString(16).toUpperCase().padStart(8, '0')}\\X0\\`;
        } else {
            wide.push(code.toString(16).toUpperCase().padStart(4, '0'));
        }
    }

    flush();

    return `${out}'`;
}

/** A real number as STEP writes one: always with its point ("2.", "0.15", "1.E-05"). */
export function stepReal(value: number): string {
    // Fifteen figures, and nothing below a trillionth: floating-point noise left out
    const rounded =
        Number.isFinite(value) && Math.abs(value) > 1e-12
            ? Number(value.toPrecision(15))
            : 0;
    const text = String(Object.is(rounded, -0) ? 0 : rounded);

    if (text.includes('e')) {
        const [mantissa, exponent] = text.split('e');

        return `${mantissa.includes('.') ? mantissa : `${mantissa}.`}E${exponent}`;
    }

    return text.includes('.') ? text : `${text}.`;
}

function format(arg: Arg): string {
    if (arg === null || arg === undefined) {
        return '$';
    }

    if (arg === DERIVED) {
        return '*';
    }

    if (typeof arg === 'number') {
        return stepReal(arg);
    }

    if (typeof arg === 'string') {
        return stepString(arg);
    }

    if (Array.isArray(arg)) {
        return `(${arg.map(format).join(',')})`;
    }

    if (arg instanceof Enum) {
        return `.${arg.name}.`;
    }

    if (arg instanceof Int) {
        return String(arg.value);
    }

    if (arg instanceof Typed) {
        return `${arg.type}(${format(arg.value)})`;
    }

    return `#${(arg as Ref).ref}`;
}

/** The DATA section being written: each entity a numbered line. */
export class Step {
    readonly lines: string[] = [];

    add(type: string, ...args: Arg[]): Ref {
        const ref = { ref: this.lines.length + 1 };
        this.lines.push(`#${ref.ref}=${type}(${args.map(format).join(',')});`);

        return ref;
    }
}

/** A number without the noise below a billionth. */
export const round9 = (value: number) => {
    const r = Math.round(value * 1e9) / 1e9;

    return Object.is(r, -0) ? 0 : r;
};

/** Degrees as IFC's compound plane angle: degrees, minutes, seconds, millionths of a second, all signed alike. */
export function compound(degrees: number): Int[] {
    const sign = degrees < 0 ? -1 : 1;
    let micro = Math.round(Math.abs(degrees) * 3600 * 1e6);
    const millionths = micro % 1e6;
    micro = (micro - millionths) / 1e6;
    const seconds = micro % 60;
    const minutes = ((micro - seconds) / 60) % 60;
    const whole = Math.floor(micro / 3600);

    return [whole, minutes, seconds, millionths].map((n) => int(sign * n));
}
