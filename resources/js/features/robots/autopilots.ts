// Small programs that drive a sample robot from what its sensors read, as a
// sketch on its Uno would: shown on the robots example page, each beside the
// Arduino code that does the same. Each, once started, takes the readings
// and the seconds since it last ran, and answers with what to set -- wheels'
// speeds -1 to 1, a servo's angle, a slide's distance.

export type Readings = Record<string, number>;
export type Wheels = { left: number; right: number };

/** One run of a program: what to set now, from what it reads, `dt` seconds on. */
export type Step = (readings: Readings, dt: number) => Record<string, number>;

export type Autopilot = {
    key: string;
    title: string;
    about: string;
    /** The same, as an Arduino sketch would say it. */
    sketch: string;
    /** A run of it from the start, remembering what it must between steps. */
    start: () => Step;
    /** What to set when it is switched off: everything that moved, still. */
    stop: Record<string, number>;
};

/**
 * Follow a dark line that runs between the two line sensors: one over it,
 * turn that way until neither is.
 */
export const followLine = ({ line_l = 0, line_r = 0 }: Readings): Wheels => {
    if (line_l && !line_r) {
        return { left: 0.05, right: 0.55 };
    }

    if (line_r && !line_l) {
        return { left: 0.55, right: 0.05 };
    }

    return { left: 0.45, right: 0.45 };
};

/** Drive ahead; something within 30 cm, turn left on the spot until clear. */
export const avoid = ({ sonar = 400 }: Readings): Wheels =>
    sonar < 30 ? { left: -0.4, right: 0.4 } : { left: 0.6, right: 0.6 };

const clamp = (n: number, most: number) => Math.max(-most, Math.min(most, n));

/** How a balancer is tuned: its PID on the lean, and how it keeps its place. */
export const BALANCE = {
    kp: 0.08,
    ki: 0.1,
    kd: 0.004,
    /** Degrees of lean wanted a degree turned from where it started, and a degree a second. */
    kx: 0.02,
    kv: 0.02,
    /** The most it leans to get back. */
    lean: 6,
};

/**
 * Keep a two-wheeled robot up (#154): a PID on its tilt (+ leaning forward)
 * drives the wheels under it, as one catches a broom on a palm; the wheels'
 * angle turned (an encoder) leans it gently back toward where it started.
 */
export function balancer(gains = BALANCE): Step {
    let sum = 0;
    let lastTilt: number | null = null;
    let lastTravel: number | null = null;

    return ({ tilt = 0, travel = 0 }, dt) => {
        const step = dt > 0 ? dt : 1 / 60;
        const speed = lastTravel === null ? 0 : (travel - lastTravel) / step;
        const turning = lastTilt === null ? 0 : (tilt - lastTilt) / step;
        lastTravel = travel;
        lastTilt = tilt;

        // Where it should lean to roll back home: ahead of home, lean back
        const wanted = clamp(-gains.kx * travel - gains.kv * speed, gains.lean);
        const off = tilt - wanted;
        sum = clamp(sum + off * step, 50);
        const wheels = clamp(
            gains.kp * off + gains.ki * sum + gains.kd * turning,
            1,
        );

        return { left: wheels, right: wheels };
    };
}

/** The conveyor's rollers, by their joints' names. */
export const ROLLERS = Array.from({ length: 13 }, (_, i) => `r${i}`);

/** Under the eye this near (cm), a block is a tall one. */
export const TALL = 4.2;

/**
 * Sort blocks by height (#154): the rollers run until the eye above the line
 * sees a tall block (nearer than `TALL`); then they stop, the pusher shoves
 * it off the side for a second, comes back, and they run on.
 */
export function sorter(): Step {
    let doing: 'run' | 'push' | 'back' = 'run';
    let left = 0;

    return ({ eye = 30 }, dt) => {
        if (doing === 'run' && eye < TALL) {
            doing = 'push';
            left = 1;
        } else if (doing !== 'run') {
            left -= dt;

            if (left <= 0) {
                doing = doing === 'push' ? 'back' : 'run';
                left = 0.8;
            }
        }

        const roll = doing === 'run' ? 1 : 0;

        return {
            ...Object.fromEntries(ROLLERS.map((name) => [name, roll])),
            pusher: doing === 'push' ? -95 : 0,
        };
    };
}

const still = (step: (readings: Readings) => Wheels) => () => step;

export const AUTOPILOTS: Autopilot[] = [
    {
        key: 'line',
        title: 'Follow the line',
        about: 'Two IR sensors either side of the tape: one sees it, turn that way.',
        sketch: `if (lineLeft && !lineRight) wheels(0.05, 0.55);   // turn left
else if (lineRight && !lineLeft) wheels(0.55, 0.05); // turn right
else wheels(0.45, 0.45);                          // straight on`,
        start: still(followLine),
        stop: { left: 0, right: 0 },
    },
    {
        key: 'avoid',
        title: 'Keep off the walls',
        about: 'The HC-SR04 sees something within 30 cm: turn until it doesn’t.',
        sketch: `long cm = pulseIn(ECHO, HIGH, 30000) / 58;
if (cm > 0 && cm < 30) wheels(-0.4, 0.4); // turn on the spot
else wheels(0.6, 0.6);                    // ahead`,
        start: still(avoid),
        stop: { left: 0, right: 0 },
    },
    {
        key: 'balance',
        title: 'Stay up',
        about: 'A PID on the IMU’s tilt drives the wheels under the lean; the encoder brings it home.',
        sketch: `float tilt = imu.pitch();             // + leaning forward
float travel = encoder.degrees();
float wanted = constrain(-0.02 * travel - 0.02 * speed, -6, 6);
float off = tilt - wanted;
sum = constrain(sum + off * dt, -50, 50);
float out = 0.08 * off + 0.1 * sum + 0.004 * (tilt - lastTilt) / dt;
wheels(out, out);                       // under the lean`,
        start: () => balancer(),
        stop: { left: 0, right: 0 },
    },
    {
        key: 'sort',
        title: 'Sort by height',
        about: 'A tall block comes under the eye: stop the rollers, push it off, run on.',
        sketch: `long cm = pulseIn(ECHO, HIGH, 30000) / 58.0;
if (state == RUN && cm < 4.2) { state = PUSH; until = millis() + 1000; }
if (state == PUSH && millis() > until) { state = BACK; until = millis() + 800; }
if (state == BACK && millis() > until) state = RUN;
rollers(state == RUN ? 255 : 0);
pusher.write(state == PUSH ? OUT : IN);`,
        start: sorter,
        stop: {
            ...Object.fromEntries(ROLLERS.map((name) => [name, 0])),
            pusher: 0,
        },
    },
];
