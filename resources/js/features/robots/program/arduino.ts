// A program's blocks as an Arduino sketch for an Uno (#153): the same
// statements in C, and the robot's parts on its pins -- a servo for each
// hinge (and a linear servo for a slide), an L298N-style driver for each
// wheel (IN1, IN2 and a PWM enable), an HC-SR04 read by pulseIn, line and
// touch modules by digitalRead, a light sensor by analogRead. An IMU's tilt
// and heading and a joint's encoder need a library: left as a TODO.
import type { Rig, RigJoint, RigSensor } from '../rig';
import { sidesOf } from '../rig';
import { chainOf, reach } from '../ik';
import type { Compiled, Expr, Stmt } from './compile';
import type { Pins } from './types';

// ---- pins ----

/** An Uno's pins a sketch may use: not 0 and 1, which talk to the computer. */
export const DIGITAL = [
    '2',
    '3',
    '4',
    '5',
    '6',
    '7',
    '8',
    '9',
    '10',
    '11',
    '12',
    '13',
];
export const ANALOG = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'];
export const UNO_PINS = [...DIGITAL, ...ANALOG];
export const PWM = ['3', '5', '6', '9', '10', '11'];

export type PinNeed = {
    part: string;
    role: string;
    /** What the wire is, in words. */
    label: string;
    kind: 'pwm' | 'analog' | 'digital';
};

/** The wires each joint and sensor needs, in the order they are given pins. */
export function pinNeeds(rig: Rig): PinNeed[] {
    const needs: PinNeed[] = [];

    for (const joint of rig.joints) {
        if (joint.kind === 'wheel') {
            needs.push(
                {
                    part: joint.name,
                    role: 'en',
                    label: 'speed (EN)',
                    kind: 'pwm',
                },
                {
                    part: joint.name,
                    role: 'in1',
                    label: 'IN1',
                    kind: 'digital',
                },
                {
                    part: joint.name,
                    role: 'in2',
                    label: 'IN2',
                    kind: 'digital',
                },
            );
        } else {
            needs.push({
                part: joint.name,
                role: 'servo',
                label: 'servo signal',
                kind: 'digital',
            });
        }
    }

    for (const sensor of rig.sensors) {
        if (sensor.kind === 'distance') {
            needs.push(
                {
                    part: sensor.name,
                    role: 'trig',
                    label: 'TRIG',
                    kind: 'digital',
                },
                {
                    part: sensor.name,
                    role: 'echo',
                    label: 'ECHO',
                    kind: 'digital',
                },
            );
        } else if (sensor.kind === 'light') {
            needs.push({
                part: sensor.name,
                role: 'pin',
                label: 'analog out',
                kind: 'analog',
            });
        } else if (sensor.kind === 'line' || sensor.kind === 'touch') {
            needs.push({
                part: sensor.name,
                role: 'pin',
                label: 'signal',
                kind: 'digital',
            });
        }
    }

    return needs;
}

/**
 * Pins for each wire, as most Uno robots are wired: a wheel's speed on a PWM
 * pin the Servo library leaves alone (5, 6, 3, 11 -- it takes 9 and 10's
 * timer), servos from 9, a light sensor on an analog pin, the rest on what
 * is left, A0-A5 working as digital pins once 2-13 run out.
 */
export function defaultPins(rig: Rig): Pins {
    const servos = rig.joints.some((joint) => joint.kind !== 'wheel');
    const taken = new Set<string>();
    const out: Pins = {};
    const give = (need: PinNeed, from: string[]) => {
        const pin = from.find((each) => !taken.has(each)) ?? '';

        if (pin) {
            taken.add(pin);
        }

        (out[need.part] ??= {})[need.role] = pin;
    };
    const needs = pinNeeds(rig);
    const of = (test: (need: PinNeed) => boolean) => needs.filter(test);
    const rest = [
        '7',
        '8',
        '4',
        '2',
        '12',
        '13',
        ...ANALOG,
        '3',
        '11',
        '9',
        '10',
        '5',
        '6',
    ];

    of((need) => need.kind === 'pwm').forEach((need) =>
        give(
            need,
            servos ? ['5', '6', '3', '11'] : ['5', '6', '9', '10', '3', '11'],
        ),
    );
    of((need) => need.role === 'servo').forEach((need) =>
        give(need, ['9', '10', ...rest]),
    );
    of((need) => need.kind === 'analog').forEach((need) => give(need, ANALOG));
    of((need) => need.kind === 'digital' && need.role !== 'servo').forEach(
        (need) => give(need, rest),
    );

    return out;
}

/** The pins as saved, over the ones it would take, for what it has now. */
export function pinsOf(rig: Rig, saved?: Pins | null): Pins {
    const out = defaultPins(rig);

    for (const [part, roles] of Object.entries(out)) {
        for (const role of Object.keys(roles)) {
            const pin = saved?.[part]?.[role];

            if (pin && UNO_PINS.includes(pin)) {
                roles[role] = pin;
            }
        }
    }

    return out;
}

/** What is wrong with the pins, in words: one used twice, a speed off PWM. */
export function pinProblems(rig: Rig, pins: Pins): string[] {
    const problems: string[] = [];
    const used = new Map<string, string>();
    const servos = rig.joints.some((joint) => joint.kind !== 'wheel');

    for (const need of pinNeeds(rig)) {
        const pin = pins[need.part]?.[need.role] ?? '';
        const who = `${need.part} ${need.label}`;

        if (!pin) {
            problems.push(`${who} has no pin.`);
            continue;
        }

        if (used.has(pin)) {
            problems.push(`${who} and ${used.get(pin)} are both on ${pin}.`);
        }

        used.set(pin, who);

        if (need.kind === 'pwm' && !PWM.includes(pin)) {
            problems.push(`${who} needs a PWM pin (3, 5, 6, 9, 10 or 11).`);
        } else if (
            need.kind === 'pwm' &&
            servos &&
            (pin === '9' || pin === '10')
        ) {
            problems.push(`${who}: the Servo library stops PWM on 9 and 10.`);
        }

        if (need.kind === 'analog' && !ANALOG.includes(pin)) {
            problems.push(`${who} needs an analog pin (A0–A5).`);
        }
    }

    return problems;
}

// ---- the sketch ----

const RESERVED = new Set(
    `auto break case char const continue default do double else enum extern float for goto if int long register return short signed sizeof static struct switch typedef union unsigned void volatile while bool boolean byte word true false new delete class this public private protected setup loop delay millis micros pinMode digitalWrite digitalRead analogRead analogWrite pulseIn random constrain map min max abs round sqrt pow sin cos tan log exp floor ceil fabs fmod Serial Servo String HIGH LOW INPUT OUTPUT INPUT_PULLUP drive`.split(
        ' ',
    ),
);

/** A name made one C takes: letters, digits and _, not a word of its own. */
const cName = (name: string) => {
    const made =
        name.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(?=\d)/, '_') || 'item';

    return RESERVED.has(made) ? `${made}_` : made;
};
const constName = (part: string, role: string) =>
    `${cName(part).toUpperCase()}_${role.toUpperCase()}`;

/** A number as C reads it: always with a point, so 1 / 2 is 0.5. */
const cNumber = (v: number) => {
    if (!Number.isFinite(v)) {
        return '0.0';
    }

    const text = String(Number(v.toFixed(6)));

    return /[.e]/.test(text) ? text : `${text}.0`;
};
const cString = (text: string) =>
    `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;

export type SketchInput = {
    title: string;
    rig: Rig;
    compiled: Compiled;
    pins: Pins;
    /** The design it drives: its twin follows a circuit running it (twin.ts). */
    robot?: string | null;
};

/** A tip's place when its three are plain numbers; null when worked out as it runs. */
function numbersOf(stmt: {
    x: Expr;
    y: Expr;
    z: Expr;
}): [number, number, number] | null {
    const three = [stmt.x, stmt.y, stmt.z];

    return three.every((e) => e.k === 'num')
        ? (three.map((e) => (e as { v: number }).v) as [number, number, number])
        : null;
}

export function sketchOf({
    title,
    rig,
    compiled,
    pins,
    robot,
}: SketchInput): string {
    const vars = new Map(
        compiled.vars.map((name) => [name, `v_${cName(name)}`]),
    );
    const used = {
        sensors: new Set<string>(),
        joints: new Set<string>(),
        moves: new Set<string>(),
        drive: false,
        print: false,
        random: false,
    };

    // What it uses, so the sketch has only those
    const look = (e: Expr): void => {
        switch (e.k) {
            case 'sensor':
                used.sensors.add(e.name);
                break;
            case 'random':
                used.random = true;
                look(e.from);
                look(e.to);
                break;
            case 'bin':
            case 'cmp':
            case 'and':
            case 'or':
                look(e.a);
                look(e.b);
                break;
            case 'not':
            case 'fn':
                look(e.a);
                break;
            case 'constrain':
                look(e.v);
                look(e.lo);
                look(e.hi);
                break;
            case 'join':
                e.parts.forEach(look);
                break;
        }
    };
    const walk = (stmts: Stmt[]): void =>
        stmts.forEach((stmt) => {
            switch (stmt.k) {
                case 'set':
                case 'change':
                case 'wait':
                    look(stmt.e);
                    break;
                case 'joint':
                    used.joints.add(stmt.name);
                    look(stmt.e);
                    break;
                case 'tip': {
                    // Worked out here, so its joints are driven
                    const tip = rig.tips.find(
                        (each) => each.name === stmt.name,
                    );

                    if (tip && numbersOf(stmt)) {
                        chainOf(rig, tip.on).forEach((joint) =>
                            used.joints.add(joint.name),
                        );
                    }

                    break;
                }
                case 'drive':
                    used.drive = true;
                    look(stmt.ahead);
                    look(stmt.turn);
                    break;
                case 'play':
                    used.moves.add(stmt.name);
                    break;
                case 'print':
                    used.print = true;
                    look(stmt.e);
                    break;
                case 'if':
                    stmt.arms.forEach((arm) => {
                        look(arm.cond);
                        walk(arm.body);
                    });
                    walk(stmt.otherwise ?? []);
                    break;
                case 'repeat':
                    look(stmt.times);
                    walk(stmt.body);
                    break;
                case 'while':
                    look(stmt.cond);
                    walk(stmt.body);
                    break;
                case 'forever':
                    walk(stmt.body);
                    break;
            }
        });

    walk(compiled.body);

    const sensors = rig.sensors.filter((each) => used.sensors.has(each.name));
    const { left, right } = sidesOf(rig);
    // A move or a drive sets joints of its own
    rig.moves
        .filter((move) => used.moves.has(move.name))
        .forEach((move) =>
            Object.keys(move.tracks).forEach((joint) => used.joints.add(joint)),
        );

    if (used.drive) {
        [...left, ...right].forEach((joint) => used.joints.add(joint));
    }

    const joints = rig.joints.filter((each) => used.joints.has(each.name));
    const servos = joints.filter((joint) => joint.kind !== 'wheel');
    const wheels = joints.filter((joint) => joint.kind === 'wheel');
    const pin = (part: string, role: string) => pins[part]?.[role] ?? '';

    // ---- statements ----

    let loops = 0;
    const expr = (e: Expr): string => {
        switch (e.k) {
            case 'num':
                return cNumber(e.v);
            case 'text':
                // A number's place: words are only printed on an Uno
                return '0.0';
            case 'join':
                return '0.0';
            case 'var':
                return vars.get(e.name) ?? '0.0';
            case 'sensor':
                return rig.sensors.some((each) => each.name === e.name)
                    ? `read_${cName(e.name)}()`
                    : '0.0 /* TODO: it has no sensor called this */';
            case 'time':
                return '(millis() / 1000.0)';
            case 'bin': {
                const [a, b] = [expr(e.a), expr(e.b)];

                return e.op === '^'
                    ? `pow(${a}, ${b})`
                    : e.op === '%'
                      ? `fmod(${a}, ${b})`
                      : `(${a} ${e.op} ${b})`;
            }
            case 'cmp':
                return `(${expr(e.a)} ${e.op} ${expr(e.b)})`;
            case 'and':
                return `(${expr(e.a)} && ${expr(e.b)})`;
            case 'or':
                return `(${expr(e.a)} || ${expr(e.b)})`;
            case 'not':
                return `!(${expr(e.a)})`;
            case 'fn': {
                const a = expr(e.a);

                return {
                    sqrt: `sqrt(${a})`,
                    abs: `fabs(${a})`,
                    neg: `(-${a})`,
                    ln: `log(${a})`,
                    log10: `log10(${a})`,
                    exp: `exp(${a})`,
                    pow10: `pow(10.0, ${a})`,
                    round: `round(${a})`,
                    ceil: `ceil(${a})`,
                    floor: `floor(${a})`,
                }[e.fn];
            }
            case 'constrain':
                return `constrain(${expr(e.v)}, ${expr(e.lo)}, ${expr(e.hi)})`;
            case 'random':
                return `random((long)(${expr(e.from)}), (long)(${expr(e.to)}) + 1)`;
        }
    };
    /** What a print says: words, numbers, or both joined. */
    const printed = (e: Expr, pad: string): string[] => {
        const parts = e.k === 'join' ? e.parts : [e];

        if (!parts.length) {
            return [`${pad}Serial.println();`];
        }

        return parts.map((part, i) => {
            const how = i === parts.length - 1 ? 'println' : 'print';

            return part.k === 'text'
                ? `${pad}Serial.${how}(${cString(part.v)});`
                : `${pad}Serial.${how}(${expr(part)});`;
        });
    };
    const lines = (stmts: Stmt[], depth: number): string[] => {
        const pad = '  '.repeat(depth);

        return stmts.flatMap((stmt): string[] => {
            switch (stmt.k) {
                case 'set':
                    return [`${pad}${vars.get(stmt.name)} = ${expr(stmt.e)};`];
                case 'change':
                    return [`${pad}${vars.get(stmt.name)} += ${expr(stmt.e)};`];
                case 'if':
                    return [
                        ...stmt.arms.flatMap((arm, i) => [
                            `${pad}${i ? '} else if' : 'if'} (${expr(arm.cond)}) {`,
                            ...lines(arm.body, depth + 1),
                        ]),
                        ...(stmt.otherwise
                            ? [
                                  `${pad}} else {`,
                                  ...lines(stmt.otherwise, depth + 1),
                              ]
                            : []),
                        `${pad}}`,
                    ];
                case 'repeat': {
                    const i = `i${loops++}`;

                    return [
                        `${pad}for (long ${i} = 0; ${i} < (long)(${expr(stmt.times)}); ${i}++) {`,
                        ...lines(stmt.body, depth + 1),
                        `${pad}}`,
                    ];
                }
                case 'while':
                    return [
                        `${pad}while (${stmt.until ? `!(${expr(stmt.cond)})` : expr(stmt.cond)}) {`,
                        ...lines(stmt.body, depth + 1),
                        `${pad}}`,
                    ];
                case 'forever':
                    return [
                        `${pad}while (true) {`,
                        ...lines(stmt.body, depth + 1),
                        `${pad}}`,
                    ];
                case 'wait':
                    return [
                        `${pad}delay((unsigned long)(${expr(stmt.e)} * 1000));`,
                    ];
                case 'joint':
                    return used.joints.has(stmt.name) &&
                        rig.joints.some((j) => j.name === stmt.name)
                        ? [`${pad}set_${cName(stmt.name)}(${expr(stmt.e)});`]
                        : [
                              `${pad}// TODO: it has no joint called ${stmt.name}`,
                          ];
                case 'tip': {
                    // The Uno can't work an arm out as it runs: a place given in numbers is worked out here
                    const tip = rig.tips.find(
                        (each) => each.name === stmt.name,
                    );
                    const at = numbersOf(stmt);

                    if (!tip) {
                        return [
                            `${pad}// TODO: it has no tip called ${stmt.name}`,
                        ];
                    }

                    if (!at) {
                        return [
                            `${pad}// TODO: move ${stmt.name} to a place worked out as it runs: the Uno is given numbers only`,
                        ];
                    }

                    const got = reach(
                        rig,
                        tip,
                        at,
                        Object.fromEntries(rig.joints.map((j) => [j.name, 0])),
                    );

                    return [
                        `${pad}// ${stmt.name} to ${at.join(', ')}${got.reached ? '' : ` (as near as it gets: ${Math.round(got.off * 10) / 10} off)`}`,
                        ...chainOf(rig, tip.on).map(
                            (joint) =>
                                `${pad}set_${cName(joint.name)}(${Math.round((got.values[joint.name] ?? 0) * 10) / 10});`,
                        ),
                    ];
                }
                case 'drive':
                    return [
                        `${pad}drive(${expr(stmt.ahead)}, ${expr(stmt.turn)});`,
                    ];
                case 'play':
                    return rig.moves.some((move) => move.name === stmt.name)
                        ? [`${pad}play_${cName(stmt.name)}();`]
                        : [`${pad}// TODO: it has no move called ${stmt.name}`];
                case 'print':
                    return printed(stmt.e, pad);
            }
        });
    };

    // Up to a forever at the top: before it is setup(), inside it is loop()
    const at = compiled.body.findIndex((stmt) => stmt.k === 'forever');
    const once = at < 0 ? compiled.body : compiled.body.slice(0, at);
    const again =
        at < 0
            ? null
            : (compiled.body[at] as Extract<Stmt, { k: 'forever' }>).body;

    const setupBody = lines(once, 1);
    const loopBody = again ? lines(again, 1) : [];

    // ---- the parts ----

    const out: string[] = [];
    const say = (...more: string[]) => out.push(...more);

    say(
        `// ${title.replace(/\n/g, ' ') || 'Robot'}: its program, written from its blocks in Zyrenn.`,
        '// For an Arduino Uno. Change the pins below to match how it is wired.',
        ...(robot ? [`// robot: ${robot}`] : []),
    );

    if (servos.length) {
        say('#include <Servo.h>');
    }

    say('');

    const pinLines: string[] = [];
    const missing: string[] = [];
    const definePin = (part: string, role: string, what: string) => {
        const value = pin(part, role);

        if (!value) {
            missing.push(`${part} ${what}`);
        }

        pinLines.push(
            `const int ${constName(part, role)} = ${value || '-1'}; // ${part}: ${what}`,
        );
    };

    wheels.forEach((wheel) => {
        definePin(wheel.name, 'en', 'motor driver EN (PWM: speed)');
        definePin(wheel.name, 'in1', 'motor driver IN1');
        definePin(wheel.name, 'in2', 'motor driver IN2');
    });
    servos.forEach((joint) =>
        definePin(
            joint.name,
            'servo',
            `${joint.kind === 'slide' ? 'linear servo' : 'servo'} signal`,
        ),
    );
    sensors.forEach((sensor) => {
        if (sensor.kind === 'distance') {
            definePin(sensor.name, 'trig', 'HC-SR04 TRIG');
            definePin(sensor.name, 'echo', 'HC-SR04 ECHO');
        } else if (
            sensor.kind === 'line' ||
            sensor.kind === 'touch' ||
            sensor.kind === 'light'
        ) {
            definePin(sensor.name, 'pin', `${sensor.kind} sensor`);
        }
    });

    if (pinLines.length) {
        say('// Pins', ...pinLines);

        if (missing.length) {
            say(
                `// TODO: no pin left for ${missing.join(', ')}: give each a pin above`,
            );
        }

        say('');
    }

    servos.forEach((joint) => say(`Servo ${cName(joint.name)}_servo;`));

    if (vars.size) {
        say(...[...vars.values()].map((name) => `float ${name} = 0;`));
    }

    if (servos.length || vars.size) {
        say('');
    }

    sensors.forEach((sensor) => say(...readerOf(sensor), ''));
    joints.forEach((joint) => say(...setterOf(joint), ''));

    if (used.drive) {
        say(
            '// Ahead -1 to 1, and turning left (+) or right (-): the outer wheels faster',
            'void drive(float ahead, float turn) {',
            ...left.map((name) => `  set_${cName(name)}(ahead - turn);`),
            ...right.map((name) => `  set_${cName(name)}(ahead + turn);`),
            '}',
            '',
        );
    }

    rig.moves
        .filter((move) => used.moves.has(move.name))
        .forEach((move) => say(...moveOf(move.name, move.tracks, rig), ''));

    say('void setup() {');
    wheels.forEach((wheel) => {
        const c = (role: string) => constName(wheel.name, role);
        say(
            `  pinMode(${c('en')}, OUTPUT);`,
            `  pinMode(${c('in1')}, OUTPUT);`,
            `  pinMode(${c('in2')}, OUTPUT);`,
        );
    });
    servos.forEach((joint) =>
        say(
            `  ${cName(joint.name)}_servo.attach(${constName(joint.name, 'servo')});`,
        ),
    );
    sensors.forEach((sensor) => {
        if (sensor.kind === 'distance') {
            say(
                `  pinMode(${constName(sensor.name, 'trig')}, OUTPUT);`,
                `  pinMode(${constName(sensor.name, 'echo')}, INPUT);`,
            );
        } else if (sensor.kind === 'touch') {
            say(`  pinMode(${constName(sensor.name, 'pin')}, INPUT_PULLUP);`);
        } else if (sensor.kind === 'line') {
            say(`  pinMode(${constName(sensor.name, 'pin')}, INPUT);`);
        }
    });

    if (used.print) {
        say('  Serial.begin(9600);');
    }

    if (used.random) {
        say('  randomSeed(analogRead(A5));');
    }

    // Where it starts, as the robot here does
    joints.forEach((joint) =>
        say(
            `  set_${cName(joint.name)}(${cNumber(joint.kind === 'wheel' ? 0 : Math.max(joint.from, Math.min(joint.to, 0)))});`,
        ),
    );
    say(...setupBody, '}', '', 'void loop() {');
    say(
        ...(again
            ? loopBody
            : ['  // Its blocks have all run: nothing more to do']),
    );
    say('}', '');

    return out.join('\n');
}

/** A sensor's reading, as the robot here reads it. */
function readerOf(sensor: RigSensor): string[] {
    const name = cName(sensor.name);
    const p = (role: string) => constName(sensor.name, role);

    switch (sensor.kind) {
        case 'distance':
            return [
                `// ${sensor.name}: an HC-SR04, in cm; nothing in reach reads ${sensor.to}`,
                `float read_${name}() {`,
                `  digitalWrite(${p('trig')}, LOW);`,
                '  delayMicroseconds(2);',
                `  digitalWrite(${p('trig')}, HIGH);`,
                '  delayMicroseconds(10);',
                `  digitalWrite(${p('trig')}, LOW);`,
                `  unsigned long echo = pulseIn(${p('echo')}, HIGH, 30000UL);`,
                `  if (echo == 0) return ${cNumber(sensor.to)};`,
                `  return min(echo / 58.0, ${cNumber(sensor.to)});`,
                '}',
            ];
        case 'line':
            return [
                `// ${sensor.name}: an IR line module, 1 over the dark line (most give HIGH there: check yours)`,
                `float read_${name}() {`,
                `  return digitalRead(${p('pin')}) == HIGH ? 1.0 : 0.0;`,
                '}',
            ];
        case 'touch':
            return [
                `// ${sensor.name}: a switch to GND, 1 while pressed`,
                `float read_${name}() {`,
                `  return digitalRead(${p('pin')}) == LOW ? 1.0 : 0.0;`,
                '}',
            ];
        case 'light':
            return [
                `// ${sensor.name}: a light sensor module, 0 dark to 1 bright`,
                `float read_${name}() {`,
                `  return analogRead(${p('pin')}) / 1023.0;`,
                '}',
            ];
        default:
            return [
                `// ${sensor.name} (${sensor.kind}): ${
                    sensor.kind === 'angle'
                        ? 'a joint’s own angle needs an encoder and its library'
                        : 'tilt and heading need an IMU such as an MPU6050 and its library (e.g. MPU6050_light)'
                }`,
                `float read_${name}() {`,
                `  // TODO: read the ${sensor.kind} here, in degrees`,
                '  return 0;',
                '}',
            ];
    }
}

/** A joint set, as the robot here sets it. */
function setterOf(joint: RigJoint): string[] {
    const name = cName(joint.name);
    const p = (role: string) => constName(joint.name, role);

    if (joint.kind === 'wheel') {
        return [
            `// ${joint.name}: a DC motor on a driver (L298N): speed -1 to 1; swap IN1 and IN2 if it turns the wrong way`,
            `void set_${name}(float speed) {`,
            '  speed = constrain(speed, -1.0, 1.0);',
            `  digitalWrite(${p('in1')}, speed > 0 ? HIGH : LOW);`,
            `  digitalWrite(${p('in2')}, speed < 0 ? HIGH : LOW);`,
            `  analogWrite(${p('en')}, (int)(fabs(speed) * 255));`,
            '}',
        ];
    }

    const [from, to] = [cNumber(joint.from), cNumber(joint.to)];

    if (joint.kind === 'slide') {
        return [
            `// ${joint.name}: a linear servo, ${joint.from} to ${joint.to} along its travel`,
            `void set_${name}(float at) {`,
            `  at = constrain(at, ${from}, ${to});`,
            `  ${name}_servo.write((int)((at - ${from}) / (${to} - ${from}) * 180));`,
            '}',
        ];
    }

    return [
        `// ${joint.name}: a servo, ${joint.from}° to ${joint.to}°; 0° is the servo's middle (90)`,
        `void set_${name}(float angle) {`,
        `  angle = constrain(angle, ${from}, ${to});`,
        `  ${name}_servo.write((int)constrain(90 + angle, 0, 180));`,
        '}',
    ];
}

/** A move played to its end: each key's values set at its time. */
function moveOf(
    name: string,
    tracks: Record<string, { at: number; value: number }[]>,
    rig: Rig,
): string[] {
    const known = new Set(rig.joints.map((joint) => joint.name));
    const times = [
        ...new Set(
            Object.entries(tracks)
                .filter(([joint]) => known.has(joint))
                .flatMap(([, keys]) => keys.map((key) => key.at)),
        ),
    ].sort((a, b) => a - b);
    const out = [
        `// ${name}: its keys in time; between them a servo moves at its own speed`,
        `void play_${cName(name)}() {`,
    ];
    let last = 0;

    for (const time of times) {
        if (time > last) {
            out.push(`  delay(${Math.round((time - last) * 1000)});`);
            last = time;
        }

        for (const [joint, keys] of Object.entries(tracks)) {
            const key =
                known.has(joint) && keys.find((each) => each.at === time);

            if (key) {
                out.push(`  set_${cName(joint)}(${cNumber(key.value)});`);
            }
        }
    }

    out.push('}');

    return out;
}
