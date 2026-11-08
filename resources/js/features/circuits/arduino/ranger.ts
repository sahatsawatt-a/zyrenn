// An HC-SR04 on an emulated Uno's pins, timed in the chip's own cycles so
// pulseIn() reads it as it reads a real one: a pulse of 10 µs or more on
// TRIG, and once it falls the module sends its chirp and holds ECHO high for
// as long as the sound takes there and back -- 58 µs a centimetre. Past its
// reach (4 m) nothing comes back, and ECHO falls after 38 ms, as the
// datasheet's module does; unpowered it answers nothing at all.

/** One on the board's pins, as the chip numbers them (D0..D13 0..13, A0..A5 14..19). */
export type Ranger = {
    trig: number;
    echo: number;
    /**
     * What is in front of it now, in cm: null when nothing is within its
     * reach, undefined when it has no power (no echo at all).
     */
    cm(): number | null | undefined;
};

// The shortest trigger it answers
export const TRIGGER_US = 10;
// From the trigger falling to ECHO rising: its eight 40 kHz cycles go out
// (200 µs) and its chip sets up
export const ECHO_AFTER_US = 250;
// Sound there and back, a centimetre each way at 343 m/s
export const US_A_CM = 58;
// Its reach, and what ECHO does when nothing comes back from within it
export const NEAREST_CM = 2;
export const FARTHEST_CM = 400;
export const NOTHING_BACK_US = 38_000;

/** How long ECHO stays high for this much in front of it. */
export const echoMicros = (cm: number | null): number =>
    cm === null || !Number.isFinite(cm) || cm > FARTHEST_CM
        ? NOTHING_BACK_US
        : Math.max(NEAREST_CM, cm) * US_A_CM;

type Clock = {
    readonly cycles: number;
    // avr8js's: fn called that many cycles from now
    addClockEvent(fn: () => void, cycles: number): unknown;
};

/**
 * The rangers on one chip: told each edge on its pins, it answers a TRIG
 * pulse by holding the ECHO pin (`hold`, true then null to let it go) at
 * the cycles a real one would.
 */
export class Rangers {
    private list: Ranger[] = [];
    private trigs = new Set<number>();
    // When each TRIG pin went high
    private rose = new Map<number, number>();
    // ECHO pins answering now: a trigger then is not heard, as on the module
    private busy = new Set<number>();

    constructor(
        private clock: Clock,
        private perMicro: number,
        private hold: (pin: number, high: boolean | null) => void,
    ) {}

    set(list: Ranger[]): void {
        if (list === this.list) {
            return;
        }

        this.list = list;
        this.trigs = new Set(list.map((ranger) => ranger.trig));
    }

    /** An edge on a pin the chip drives. */
    edge(pin: number, high: boolean): void {
        if (!this.trigs.has(pin)) {
            return;
        }

        if (high) {
            this.rose.set(pin, this.clock.cycles);

            return;
        }

        const rose = this.rose.get(pin);
        this.rose.delete(pin);

        if (
            rose !== undefined &&
            this.clock.cycles - rose >= TRIGGER_US * this.perMicro
        ) {
            this.list
                .filter((ranger) => ranger.trig === pin)
                .forEach((ranger) => this.answer(ranger));
        }
    }

    private answer(ranger: Ranger): void {
        const cm = ranger.cm();

        if (cm === undefined || this.busy.has(ranger.echo)) {
            return;
        }

        const { echo } = ranger;
        const after = Math.round(ECHO_AFTER_US * this.perMicro);
        const high = Math.max(1, Math.round(echoMicros(cm) * this.perMicro));

        this.busy.add(echo);
        this.clock.addClockEvent(() => this.hold(echo, true), after);
        this.clock.addClockEvent(() => {
            this.hold(echo, null);
            this.busy.delete(echo);
        }, after + high);
    }
}
