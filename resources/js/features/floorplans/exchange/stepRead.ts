// A STEP physical file (ISO 10303-21) read whole into its numbered entities
// (#140): strings with their '' and \X2\ escapes, nested lists, $ and *,
// .ENUM.s and typed values such as IFCLENGTHMEASURE(2.5). What the entities
// mean is ifcModel.ts's and ifcRead.ts's to find out.

/** A reference to another entity: #12. */
export class StepRef {
    constructor(readonly id: number) {}
}

/** An enumeration's value: .ELEMENT., .T. */
export class StepEnum {
    constructor(readonly name: string) {}
}

/** A value with its type said: IFCLABEL('Kitchen'). */
export class StepTyped {
    constructor(
        readonly type: string,
        readonly value: StepValue,
    ) {}
}

/** An attribute a supertype works out: *. */
export const STEP_DERIVED = Symbol('derived');

export type StepValue =
    | number
    | string
    | null
    | StepRef
    | StepEnum
    | StepTyped
    | typeof STEP_DERIVED
    | StepValue[];

export type StepEntity = { id: number; type: string; args: StepValue[] };

/** A STEP string's escapes undone: \X2\ (UTF-16), \X4\, \X\ (ISO 8859-1), \S\ and doubled backslashes. */
export function decodeStepString(raw: string): string {
    let out = '';

    for (let i = 0; i < raw.length; i++) {
        const char = raw[i];

        if (char !== '\\') {
            out += char;
            continue;
        }

        const rest = raw.slice(i);

        if (rest.startsWith('\\\\')) {
            out += '\\';
            i += 1;
        } else if (/^\\X2\\/i.test(rest) || /^\\X4\\/i.test(rest)) {
            const width = rest[2] === '2' ? 4 : 8;
            const end = raw.toUpperCase().indexOf('\\X0\\', i + 4);
            const hex = raw.slice(i + 4, end < 0 ? raw.length : end);

            for (let k = 0; k + width <= hex.length; k += width) {
                const code = parseInt(hex.slice(k, k + width), 16);
                out +=
                    width === 4
                        ? String.fromCharCode(code)
                        : String.fromCodePoint(code);
            }

            i = end < 0 ? raw.length : end + 3;
        } else if (/^\\X\\[0-9A-F]{2}/i.test(rest)) {
            out += String.fromCharCode(parseInt(rest.slice(3, 5), 16));
            i += 4;
        } else if (/^\\S\\./.test(rest)) {
            out += String.fromCharCode(rest.charCodeAt(3) + 128);
            i += 3;
        } else if (/^\\P[A-I]\\/.test(rest)) {
            i += 3;
        } else {
            out += char;
        }
    }

    return out;
}

/** A STEP physical file's entities, by their numbers. */
export function parseStep(text: string): Map<number, StepEntity> {
    const entities = new Map<number, StepEntity>();
    let i = 0;
    const n = text.length;

    const skip = () => {
        while (i < n) {
            const c = text[i];

            if (c === ' ' || c === '\n' || c === '\r' || c === '\t') {
                i++;
            } else if (c === '/' && text[i + 1] === '*') {
                const end = text.indexOf('*/', i + 2);
                i = end < 0 ? n : end + 2;
            } else {
                break;
            }
        }
    };
    const word = () => {
        const start = i;

        while (i < n && /[A-Za-z0-9_]/.test(text[i])) {
            i++;
        }

        return text.slice(start, i).toUpperCase();
    };
    const string = (): string => {
        // Past the opening quote; '' is a quote within
        i++;
        let raw = '';

        while (i < n) {
            const c = text[i];

            if (c === "'") {
                if (text[i + 1] === "'") {
                    raw += "'";
                    i += 2;
                    continue;
                }

                i++;
                break;
            }

            raw += c;
            i++;
        }

        return decodeStepString(raw);
    };
    const value = (): StepValue => {
        skip();
        const c = text[i];

        if (c === '$') {
            i++;

            return null;
        }

        if (c === '*') {
            i++;

            return STEP_DERIVED;
        }

        if (c === "'") {
            return string();
        }

        if (c === '"') {
            const end = text.indexOf('"', i + 1);
            const binary = text.slice(i + 1, end);
            i = end + 1;

            return binary;
        }

        if (c === '#') {
            i++;

            return new StepRef(Number(word()));
        }

        if (c === '(') {
            return list();
        }

        if (c === '.' && /[A-Za-z_]/.test(text[i + 1] ?? '')) {
            const end = text.indexOf('.', i + 1);
            const name = text.slice(i + 1, end).toUpperCase();
            i = end + 1;

            return new StepEnum(name);
        }

        if (/[A-Za-z]/.test(c)) {
            const type = word();
            skip();

            if (text[i] === '(') {
                i++;
                const inner = value();
                skip();

                // A typed value holds one; anything more is read and dropped
                while (i < n && text[i] === ',') {
                    i++;
                    value();
                    skip();
                }

                i++;

                return new StepTyped(type, inner);
            }

            return new StepEnum(type);
        }

        const match = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(
            text.slice(i, i + 40),
        );

        if (match) {
            i += match[0].length;

            return Number(match[0]);
        }

        // Something this reader doesn't know: step over it
        i++;

        return null;
    };
    const list = (): StepValue[] => {
        // Past the opening bracket
        i++;
        const items: StepValue[] = [];
        skip();

        if (text[i] === ')') {
            i++;

            return items;
        }

        while (i < n) {
            items.push(value());
            skip();

            if (text[i] === ',') {
                i++;
            } else {
                i++;
                break;
            }
        }

        return items;
    };
    /** On to just past the next ; outside a string. */
    const toEnd = () => {
        while (i < n && text[i] !== ';') {
            if (text[i] === "'") {
                string();
            } else if (text[i] === '/' && text[i + 1] === '*') {
                skip();
            } else {
                i++;
            }
        }

        i++;
    };

    while (i < n) {
        skip();

        if (text[i] !== '#') {
            toEnd();
            continue;
        }

        i++;
        const id = Number(word());
        skip();

        if (text[i] !== '=') {
            toEnd();
            continue;
        }

        i++;
        skip();

        if (text[i] === '(') {
            // A complex instance, (A(...) B(...)): kept as its parts' names only
            const parts: string[] = [];
            i++;

            while (i < n) {
                skip();

                if (text[i] === ')') {
                    i++;
                    break;
                }

                parts.push(word());
                skip();

                if (text[i] === '(') {
                    list();
                }
            }

            entities.set(id, { id, type: parts.join('+'), args: [] });
            toEnd();
            continue;
        }

        const type = word();
        skip();
        const args = text[i] === '(' ? list() : [];
        entities.set(id, { id, type, args });
        toEnd();
    }

    return entities;
}
