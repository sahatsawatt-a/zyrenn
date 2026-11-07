// What a browser check is and what comes of it: a check and the screen it is
// done on, a run of a suite and what each of its steps did, a suite as it is
// listed and opened, and a page with the things on it a step can be about.

import type { Step } from './steps';

/** The screen a check is done on. */
export type Size = 'desktop' | 'tablet' | 'phone';

export const SIZES: Record<Size, string> = {
    desktop: 'Desktop',
    tablet: 'Tablet',
    phone: 'Phone',
};

/** A check: a few steps, with a name to know it by, done on one screen. */
export type Check = {
    id: string;
    title: string;
    size?: Size;
    steps: Step[];
    // Whom it starts signed in as, when not the suite's first sign-in
    as?: string;
    // Starts signed out, in a suite that signs in
    fresh?: boolean;
    // Done on an Android device, by its serial or model ("any": the one plugged in)
    device?: string;
    // The tag the app logs its own lines under, kept with each run
    log_tag?: string;
};

/** An Android device on the server's machine, as its devices' service sees it. */
export type Device = {
    serial: string;
    ready: boolean;
    via: 'usb' | 'wifi';
    model: string | null;
    maker?: string | null;
    android?: string | null;
    screen?: { width: number; height: number } | null;
    battery?: number | null;
    // Why it cannot be used yet
    problem?: string;
};

/** One step of a run's log: when, where it ended up, and what it met. */
export type LogEntry = {
    check: string;
    step: number;
    // In ms from the start of its check's page
    from: number;
    to: number;
    url: string;
    // How long it waited on the site, in ms
    waited?: number;
    lines: string[];
};

/** Who a run signs in as, once, by which of the suite's checks (its id). */
export type SignIn = { name: string; check: string };

export type Pace = { glide: number; typing: number; pause: number };

/** How a run is asked for: its pace, what it shows and keeps, which checks (none: all). */
export type RunChoice = {
    speed: Speed;
    pace: Pace;
    captions: boolean;
    record: boolean;
    keep: boolean;
    checks: string[];
    // Every check one after another in one browser, filmed as one
    one_film?: boolean;
    // The waiting on the site cut out of the film (true unless said)
    cut_waits?: boolean;
    // Only a try: followed as any run, then kept nowhere
    trial?: boolean;
};
export type Every = 'off' | 'quarter' | 'hour' | 'day' | 'weekdays';
export type Speed = 'quick' | 'watch' | 'steady' | 'slow' | 'custom';

/** How each speed is said, and what it is for. */
export const SPEEDS: Record<Speed, { label: string; about: string }> = {
    quick: {
        label: 'Quick',
        about: 'As fast as the browser goes: for testing.',
    },
    watch: {
        label: 'Watchable',
        about: 'The pointer glides to each thing and types key by key, as a watched test run does.',
    },
    steady: {
        label: 'Steady',
        about: 'A little slower: what a demo video goes at.',
    },
    slow: {
        label: 'Slow',
        about: 'Slower still: for a demo someone talks over.',
    },
    custom: { label: 'Your own', about: 'Set each part of the pace.' },
};

/** How long a step and a whole check may wait, in seconds. */
export type Waits = { step: number; check: number };

/**
 * How long checks may wait: what a suite waits that sets none, the most one
 * may set, and, for an admin, the bounds that most is set within.
 */
export type Limits = {
    default: Waits;
    most: Waits;
    floor?: Waits;
    ceiling?: Waits;
    set?: string;
};

/** A picture or film kept in the Drive. */
export type Kept = { name: string; url: string; ref_id: string };

/** What one step did, as the browser answered. */
export type StepResult = {
    say: string;
    ok: boolean;
    took: number;
    error?: string;
    // In the Drive, or (when not kept) the picture itself
    shot?: string | Kept | null;
    // Where in the run's one film it began, in ms
    at?: number;
};

/** What one check did in a run. */
// A film at a glance (Support/Browser/FilmFrames): a picture every few
// seconds, side by side in one strip, each with the caption up then
export type FilmFrames = {
    url: string;
    ref_id: string;
    // Each picture's size in the strip
    width: number;
    height: number;
    // Its time in the film, in seconds
    shots: { at: number; caption: string | null }[];
};

export type CheckResult = {
    id: string;
    title: string;
    ok: boolean;
    took: number;
    // How many tries it took, when more than one
    tries?: number;
    planned: number;
    steps: StepResult[];
    refused: string[];
    // `cut`: how much waiting on the site was cut from the film, in ms
    video: (Kept & { partial?: boolean; cut?: number }) | null;
    // Where in the run's one film it begins, in ms
    film_at?: number;
    // Its film at a glance, once made after the run
    frames?: FilmFrames;
    problem?: string;
    // Cut short by someone stopping the run
    stopped?: boolean;
    // A sign-in, done once before the checks, as this person
    sign_in?: string;
    // Not run: the sign-in it starts from failed
    not_run?: boolean;
    // Done on a device: which, and what it logged -- its crashes, the app's own lines
    device?: {
        serial: string;
        model: string | null;
        android?: string | null;
    } | null;
    device_log?: { crash: string; app: string } | null;
};

export type RunState = 'waiting' | 'running' | 'passed' | 'failed' | 'stopped';
export type StartedBy = 'person' | 'timetable' | 'workflow';

/** One run of a suite. */
export type CheckRun = {
    ref_id: string;
    state: RunState;
    // Only a try: kept nowhere, and taken away a while after it ends
    trial?: boolean;
    settings: {
        speed: Speed;
        pace: Pace;
        captions: boolean;
        record: boolean;
        keep: boolean;
        checks: string[];
        one_film?: boolean;
    };
    results: CheckResult[];
    created_at: string;
    started_at: string | null;
    ended_at: string | null;
    by: string | null;
    started_by: StartedBy;
    tickets: { number: number; title: string; new: boolean; url: string }[];
    folder: string | null;
    // The suite's own folder in the Drive, once this run keeps anything
    suite_folder?: string | null;
    url: string;
    // Why it has not started, while it waits
    waiting_for: string | null;
    // Asked to stop, and still finishing the step in hand
    stop_asked: boolean;
    // Once stopped: by whom and where, in a sentence
    stopped: string | null;
    stop: string;
    // What each step met in the browser: for the app's admins alone, null
    // for anyone else
    log?: LogEntry[] | null;
};

/** A suite as the page lists it. */
export type SuiteSummary = {
    ref_id: string;
    title: string;
    checks: number;
    last: RunState | null;
    last_at?: string | null;
    // The last few runs, oldest first
    recent?: RunState[];
    url: string;
};

/** One run of a suite, in short, as its history lists it. */
export type RunSummary = {
    ref_id: string;
    state: RunState;
    speed: Speed;
    record: boolean;
    started_by: StartedBy;
    created_at: string;
    // How long it took, and how many of its checks passed
    took?: number | null;
    passed?: number;
    total?: number;
    url: string;
};

/** A suite opened: its checks, and its runs in short. */
export type Suite = {
    ref_id: string;
    title: string;
    checks: Check[];
    // Who a run signs in as, once, before the checks that start signed in
    sign_ins: SignIn[];
    runs: RunSummary[];
    // How each check did the last time it ran, by its id
    latest: Record<string, { ok: boolean; took: number; at: string }>;
    urls: {
        update: string;
        runs: string;
        look: string;
        live: string;
        versions: string;
    };
    // Which version of its checks these are (SuiteVersions)
    version: number;
    // Its folder in the Drive, once a run has kept anything there
    folder: string | null;
    // When it runs by itself, and whether a failure files a ticket
    settings: {
        every: Every;
        at: string;
        zone: string | null;
        tickets: boolean;
        // Said in Chat when it starts failing, once until it passes again
        alert?: boolean;
        // How many more times a failing check is tried
        retries?: number;
        // Its checks may reach this machine's network: an admin's to set
        local: boolean;
    };
    // How long its steps and checks wait, in seconds; null for the default
    limits: { step: number | null; check: number | null };
    project: boolean;
    next_run_at: string | null;
    // Only the names of its hidden values: a value is never sent back
    values: { name: string; set: boolean }[];
};

/** Where a picture is: a Drive file's address, or the picture itself. */
export const shotUrl = (shot: StepResult['shot']) =>
    typeof shot === 'string' ? shot : (shot?.url ?? null);

export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** Something on a page a step can be about, by the name a step gives it. */
export type Thing = {
    kind:
        | 'field'
        | 'button'
        | 'link'
        | 'tab'
        | 'checkbox'
        | 'radio'
        | 'picture'
        | 'list'
        | 'file'
        | 'words';
    name: string;
    // How many share the name: a step goes by the first
    count: number;
    // Where it is on the page's picture, in its pixels
    box: { x: number; y: number; w: number; h: number };
    // Where it is in the page, for one with no words to be found by, or one
    // of several sharing a name -- and which of them, when it is (nth)
    selector?: string;
    nth?: number;
    // A list the browser draws itself: what it offers, and what it shows now
    options?: string[];
    chosen?: string;
    // In a frame of the page, by the frame's path
    frame?: string;
    // A field of a kind of its own -- a slider and its ends, a date
    input?: string;
    min?: string;
    max?: string;
};

/** A page a check's first steps lead to, and what is on it. */
export type Look = {
    steps: { ok: boolean; error?: string }[];
    url: string;
    title: string;
    things: Thing[];
    // Things further down than the picture goes
    below: number;
    shot: string | null;
    size: { width: number; height: number };
    // On a device: which
    device?: { serial: string; model: string | null; android?: string | null };
};

/** A page kept open in the browser while a check is built on it. */
export type LivePage = Look & { id: string };

/** What one more step did on a live page, and the page now. */
export type LiveStep = Omit<Look, 'steps'> & {
    step: { ok: boolean; error?: string };
};
