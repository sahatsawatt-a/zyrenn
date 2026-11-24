import type { JSONContent } from '@tiptap/vue-3';
import { socketHeaders } from '@/lib/live';
import { currentProject } from '@/lib/projects';
import { xsrfToken } from '@/lib/utils';
import * as attemptRoutes from '@/routes/exercises/attempts';
import * as exerciseRoutes from '@/routes/exercises';
import * as regradeRoutes from '@/routes/exercises/regrade';
import * as regradesRoutes from '@/routes/exercises/regrades';
import * as publicRoutes from '@/routes/notes/public/exercises';
import * as projectExerciseRoutes from '@/routes/projects/exercises';
import sharedRoutes from '@/routes/exercises/public';
import type { BlankKind, BlankSetting } from './blanks';
import type { Partial } from './partialMarks';

// An exercise as the server keeps it and sends it, and the calls that do
// one and keep one (App\Http\Controllers\Exercise). The right answers are
// the server's: a page doing an exercise is sent each one with its mark,
// once it has been answered (App\Support\Exercise\Attempts). A written
// question's model answer comes once the doer has written theirs, before
// any mark, as they mark it themselves.

export type QuestionKind =
    | 'choice'
    | 'choices'
    | 'truefalse'
    | 'number'
    | 'text'
    | 'order'
    | 'match'
    | 'written'
    | 'blanks'
    | 'robot';

export type Reveal = 'each' | 'end' | 'never';

/** What the one doing it may pick, when the exercise lets them. */
export type RevealChoice = 'each' | 'end';

export type Settings = {
    pass: number;
    attempts: number | null;
    reveal: Reveal;
    // The one doing it picks, as a try starts, after each or at the end
    choose?: boolean;
    // A bank: each try asks only this many of its questions; null for all
    draw?: number | null;
    // As many from each question's topic as from the others
    draw_even?: boolean;
    // The questions' order, for each try
    shuffle: boolean;
    // Each choice question's options (an order and pairs always are)
    shuffle_options: boolean;
    // How long one try has; null for as long as they like
    minutes: number | null;
    // When it can be done between, in ISO 8601; null for any time
    opens_at: string | null;
    closes_at: string | null;
};

/** When it can be done, as the server has it: its clock, not the page's. */
export type ExerciseWindow = {
    state: 'before' | 'open' | 'after';
    minutes: number | null;
    opens_at: string | null;
    closes_at: string | null;
    // Until this try must be in, when it has an end
    seconds_left: number | null;
    // Timed and not begun: pressing Start begins the clock
    must_start: boolean;
};

/** Words drawn as a note draws them: the document the server made of them. */
export type Doc = JSONContent | null;

export type Choice = { id: string; text: Doc };

/** A question as someone doing it is sent it: nothing of its answer. */
export type ShownQuestion = {
    id: string;
    kind: QuestionKind;
    prompt: Doc;
    points: number;
    hint: Doc;
    // What it is about, for a score by topic once handed in
    topic?: string;
    // A mark of what it asks, sent back with an answer
    asked?: string;
    options?: Choice[];
    unit?: string;
    items?: Choice[];
    lefts?: Choice[];
    rights?: Choice[];
    // What each wrong choice takes off, when it gives part of its points
    penalty?: number;
    // Fill in the blanks: what each is, in order. Its prompt has each blank
    // as a gap marked "blank" ({n}), for a box to go in
    blanks?: { kind: BlankKind }[];
    // A robot challenge: which, and what of it the question changes
    challenge?: RobotChallenge;
};

/** A robot challenge as a question has it (App\Support\Exercise\RobotQuestion). */
export type RobotChallenge = {
    from: string;
    title?: string;
    task?: string;
    seconds?: number;
    within?: number;
};

/** The challenges a question can be, by key: features/robots/challenges.ts, in brief. */
export const ROBOT_CHALLENGES = [
    { key: 'lap', title: 'Once round the line' },
    { key: 'stop', title: 'Stop short of the wall' },
    { key: 'stack', title: 'Stack the red block' },
] as const;

/** What the server's own run of a program came to (features/robots/challenge Outcome). */
export type RobotOutcome = {
    passed: boolean;
    score: number;
    story: string;
    at: number;
    // It couldn't be run at all: hand it in again
    failed?: boolean;
};

/** A program handed in for a robot challenge, as judged so far. */
export type RobotTry = {
    at: string;
    checking: boolean;
    outcome: RobotOutcome | null;
    // As kept, sent with a try going: the program itself
    blocks?: Record<string, unknown>;
};

/** A written answer: what they wrote, then whether they had it. */
export type Written = { text: string; had?: boolean };

/** An answer, as each kind takes it: a robot challenge's programs, each a try. */
export type Answer =
    | string
    | string[]
    | boolean
    | Record<string, string>
    | Written
    | { tries: RobotTry[] };

export type Solution = { right: Answer; words: string; why: Doc; model?: Doc };

/** A written answer seen, not yet marked: the model answer to judge it by. */
export type Asked = { asks: 'had'; model: Doc };

/**
 * What an answer came to; with the right answer when it may be shown. Not
 * wholly right, "points" may still be part of its points.
 */
export type Mark = {
    right: boolean;
    points: number;
    solution?: Solution;
    // Fill in the blanks: which were right, with the solution
    blanks?: boolean[];
};

export type AttemptShown = {
    id: number | null;
    score: number;
    total: number;
    percent: number;
    passed: boolean;
    started_at: string | null;
    finished_at: string | null;
    // Marked again by its writer after an answer was fixed: when
    regraded_at?: string;
    // Practice of the ones missed, not a try at it
    practice?: boolean;
};

export type Mine = {
    attempts: AttemptShown[];
    best: AttemptShown | null;
    // Over every try, practice left out
    average?: number | null;
    left: number | null;
};

/** An exercise as a page doing it is sent it. */
export type Doing = {
    ref_id: string;
    title: string;
    intro: Doc;
    settings: Settings;
    window?: ExerciseWindow;
    total: number;
    questions: ShownQuestion[];
    attempt: {
        id: number;
        answers: Record<string, Answer>;
        marks: Record<string, Mark>;
        // Written ones' model answers, already sent
        models: Record<string, Doc>;
        // When this try's answers show
        reveal?: Reveal;
    } | null;
    mine: Mine | null;
    // Every answer, for paper: only for those who may change it
    key: Record<string, Solution> | null;
    editable?: boolean;
    // With no try to keep them, which values it was sent
    seed?: number;
};

export type Finished = {
    attempt: AttemptShown;
    marks: Record<string, Mark>;
    mine?: Mine;
};

// ---- the questions as they are written, answers and all ----

export type Option = { id: string; text: string; right: boolean };
export type Item = { id: string; text: string };
export type Pair = { id: string; left: string; right: string; rid?: string };

/** A value that changes each try: a range, or a list to pick from. */
export type Var =
    | { from: number; to: number; step?: number }
    | { pick: (number | string)[] };

export type Question = {
    id: string;
    kind: QuestionKind;
    prompt: string;
    points: number;
    hint: string;
    // What it is about (a lesson, a skill), for a score by topic
    topic?: string;
    why: string;
    // Values drawn each try, written in its words as {{V}} or {{= V / R}}
    // (App\Support\Exercise\Values); none, and it stays as written
    vars?: Record<string, Var>;
    // A formula saying which draws to use
    where?: string;
    options?: Option[];
    // Its options shuffled or as written, whatever the exercise says
    shuffle?: boolean;
    // True or false, a number, or a written question's model answer; with
    // values, a number's or true or false's may be a formula
    answer?: boolean | number | string;
    tolerance?: number;
    tolerance_kind?: 'amount' | 'percent';
    unit?: string;
    accepted?: string[];
    items?: Item[];
    pairs?: Pair[];
    // Part of its points for an answer not wholly right (lib/partialMarks)
    partial?: Partial;
    // How each blank in its prompt is marked, in order (lib/blanks)
    blanks?: BlankSetting[];
    // A robot challenge: which, and what of it is changed
    challenge?: RobotChallenge;
};

export const KINDS: { value: QuestionKind; label: string; about: string }[] = [
    { value: 'choice', label: 'One choice', about: 'One right option.' },
    {
        value: 'choices',
        label: 'Several choices',
        about: 'All the right options, and no others.',
    },
    { value: 'truefalse', label: 'True or false', about: 'Is it so?' },
    {
        value: 'number',
        label: 'Number',
        about: 'A value, within a tolerance.',
    },
    {
        value: 'text',
        label: 'Words',
        about: 'Case, spaces and punctuation don’t count.',
    },
    { value: 'order', label: 'Order', about: 'Put them in the right order.' },
    { value: 'match', label: 'Match', about: 'Pair each with its other.' },
    {
        value: 'written',
        label: 'Written, checked by the doer',
        about: 'They see the model answer and say whether they had it.',
    },
    {
        value: 'blanks',
        label: 'Fill in the blanks',
        about: 'A box for each [[answer]] in the sentence.',
    },
    {
        value: 'robot',
        label: 'Robot challenge',
        about: 'A program that does the job, run in the physics on the server.',
    },
];

/** An id for something new, as the server keeps them. */
export const newId = (): string =>
    Array.from(
        crypto.getRandomValues(new Uint8Array(8)),
        (byte) => 'abcdefghijklmnopqrstuvwxyz0123456789'[byte % 36],
    ).join('');

/** A new question of a kind, ready to be filled in. */
export function blankQuestion(kind: QuestionKind): Question {
    const base = {
        id: newId(),
        kind,
        prompt: '',
        points: 1,
        hint: '',
        why: '',
    };
    const two = (): Item[] => [
        { id: newId(), text: '' },
        { id: newId(), text: '' },
    ];

    switch (kind) {
        case 'choice':
        case 'choices':
            return {
                ...base,
                options: two().map((item, at) => ({
                    ...item,
                    right: at === 0,
                })),
            };
        case 'truefalse':
            return { ...base, answer: true };
        case 'number':
            return {
                ...base,
                answer: 0,
                tolerance: 0,
                tolerance_kind: 'amount',
                unit: '',
            };
        case 'text':
            return { ...base, accepted: [''] };
        case 'order':
            return { ...base, items: two() };
        case 'match':
            return {
                ...base,
                pairs: two().map((item) => ({
                    id: item.id,
                    left: '',
                    right: '',
                })),
            };
        case 'written':
            return { ...base, answer: '' };
        case 'blanks':
            return { ...base, blanks: [] };
        case 'robot':
            return { ...base, challenge: { from: 'stop' } };
    }
}

// ---- calls ----

const headers = () => ({
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    'X-XSRF-TOKEN': xsrfToken(),
    // A save isn't told back to the page that made it
    ...socketHeaders(),
});

async function call<T>(
    url: string,
    method = 'GET',
    body?: unknown,
    keepalive = false,
): Promise<T> {
    const response = await fetch(url, {
        method,
        headers: headers(),
        credentials: 'same-origin',
        keepalive,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const answer = await response.json().catch(() => null);

    if (!response.ok) {
        throw new ExerciseError(
            response.status,
            answer?.message ??
                (response.status === 404 || response.status === 403
                    ? 'This exercise is gone, or not yours to see.'
                    : `The server answered ${response.status}`),
            answer,
        );
    }

    return answer as T;
}

export class ExerciseError extends Error {
    constructor(
        public readonly status: number,
        message: string,
        public readonly answer: unknown = null,
    ) {
        super(message);
    }
}

/** How to do an exercise: signed in, each try kept; or through a public link, nothing kept. */
export type Doer = {
    load: () => Promise<Doing>;
    // When answers show, where it is theirs to say: with a new try's start,
    // or through a public link, with each check
    // or only the questions given, the ones missed, practised again
    start: (
        reveal?: RevealChoice,
        only?: string[],
    ) => Promise<{
        attempt: NonNullable<Doing['attempt']>;
        doing: Doing;
    }>;
    answer: (
        attempt: number | null,
        question: string,
        answer: Answer,
        all: Record<string, Answer>,
        // What the page was showing: changed since, it is refused (409)
        asked?: string,
    ) => Promise<Mark | { kept: true } | Asked>;
    finish: (
        attempt: number | null,
        all: Record<string, Answer>,
        // What the page was showing, by question
        asked?: Record<string, string>,
    ) => Promise<Finished>;
    // A robot question's programs, as the server has judged them so far
    tries?: (
        attempt: number | null,
        question: string,
    ) => Promise<{ tries: RobotTry[] }>;
    kept: boolean;
    // Through a public link: when answers show, said with each check
    choose?: (reveal: RevealChoice) => void;
};

/** Doing it signed in: tries kept on the server, for the one doing it. */
export const signedIn = (ref: string): Doer => ({
    kept: true,
    load: () => call<Doing>(exerciseRoutes.doing.url(ref)),
    start: (reveal, only) =>
        call(attemptRoutes.store.url(ref), 'POST', {
            ...(reveal ? { reveal } : {}),
            ...(only ? { only } : {}),
        }),
    answer: (attempt, question, answer, _all, asked) =>
        call(
            attemptRoutes.answer.url({
                exercise: ref,
                attempt: attempt ?? 0,
                question,
            }),
            'PUT',
            { answer, asked },
        ),
    finish: (attempt) =>
        call(
            attemptRoutes.finish.url({ exercise: ref, attempt: attempt ?? 0 }),
            'POST',
            {},
        ),
    tries: (attempt, question) =>
        call(
            attemptRoutes.tries.url({
                exercise: ref,
                attempt: attempt ?? 0,
                question,
            }),
        ),
});

/** Who is doing an exercise through its shared link. */
export type Who = { name: string; guest: boolean };

/**
 * Doing it through the exercise's own shared link: tries kept on the
 * server, for whoever said who they are -- signed in, or a guest whose
 * browser keeps them (a cookie the server set).
 */
export const throughShare = (token: string): Doer => ({
    kept: true,
    load: () => call<Doing>(sharedRoutes.doing.url(token)),
    start: (reveal, only) =>
        call(sharedRoutes.attempts.store.url(token), 'POST', {
            ...(reveal ? { reveal } : {}),
            ...(only ? { only } : {}),
        }),
    answer: (attempt, question, answer, _all, asked) =>
        call(
            sharedRoutes.attempts.answer.url({
                token,
                attempt: attempt ?? 0,
                question,
            }),
            'PUT',
            { answer, asked },
        ),
    finish: (attempt) =>
        call(
            sharedRoutes.attempts.finish.url({ token, attempt: attempt ?? 0 }),
            'POST',
            {},
        ),
    tries: (attempt, question) =>
        call(
            sharedRoutes.attempts.tries.url({
                token,
                attempt: attempt ?? 0,
                question,
            }),
        ),
});

/** A guest's name given, kept on their browser: the exercise sent again for them. */
export const nameGuest = (token: string, name: string) =>
    call<{ who: Who; doing: Doing }>(sharedRoutes.guest.url(token), 'POST', {
        name,
    });

/** Doing it through a note's public link: checked, nothing kept. */
export const throughLink = (token: string, ref: string): Doer => {
    const at = { token, exercise: ref };
    // Nothing is kept here, so the numbers it was sent are marked by its seed
    let seed: number | undefined;
    let reveal: RevealChoice | undefined;
    const check = (
        answers: Record<string, Answer>,
        finished: boolean,
        asked: Record<string, string> = {},
    ) =>
        call<{
            marks: Record<string, Mark | { kept: true } | Asked>;
            attempt?: AttemptShown;
        }>(publicRoutes.check.url(at), 'POST', {
            answers,
            finished,
            seed,
            asked,
            ...(reveal ? { reveal } : {}),
        });

    return {
        kept: false,
        choose: (picked) => (reveal = picked),
        load: async () => {
            const doing = await call<Doing>(publicRoutes.show.url(at));
            seed = doing.seed;

            return doing;
        },
        start: async () => {
            throw new Error('Nothing is kept through a public link.');
        },
        answer: async (_attempt, question, answer, _all, asked) =>
            (
                await check(
                    { [question]: answer },
                    false,
                    asked ? { [question]: asked } : {},
                )
            ).marks[question] ?? {
                kept: true,
            },
        finish: async (_attempt, all, asked) => {
            const done = await check(all, true, asked);

            return {
                attempt: done.attempt!,
                marks: done.marks as Record<string, Mark>,
            };
        },
    };
};

export type ExerciseChoice = {
    ref_id: string;
    title: string;
    questions: number;
    updated_at: string;
    // Whose it is: one's own, or the project's the page is in
    project: string | null;
};

/**
 * Exercises to choose from for a note: one's own, and the project's the
 * note is in, newest first.
 */
export async function listExercises(query = ''): Promise<ExerciseChoice[]> {
    const options = { query: query ? { q: query } : {} };
    const project = currentProject()?.ref_id ?? null;
    const [own, shared] = await Promise.all([
        call<{ exercises: Omit<ExerciseChoice, 'project'>[] }>(
            exerciseRoutes.pick.url(options),
        ),
        project
            ? call<{ exercises: Omit<ExerciseChoice, 'project'>[] }>(
                  projectExerciseRoutes.pick.url(project, options),
              )
            : Promise.resolve({ exercises: [] }),
    ]);

    return [
        ...shared.exercises.map((one) => ({ ...one, project })),
        ...own.exercises.map((one) => ({ ...one, project: null })),
    ];
}

/** A new exercise where the page is: the project's, or one's own. */
export const makeExercise = (title: string) => {
    const project = currentProject()?.ref_id;

    return call<{ ref_id: string; title: string }>(
        project
            ? projectExerciseRoutes.store.url(project)
            : exerciseRoutes.store.url(),
        'POST',
        { title },
    );
};

export type SavedExercise = {
    revision: number;
    updated_at: string;
    questions: Question[];
};

/** What a save was refused for: someone saved a newer copy first. */
export type StaleExercise = {
    title: string;
    intro: string;
    questions: Question[];
    settings: Settings;
    revision: number;
    edited_by: string | null;
};

export async function saveExercise(
    ref: string,
    changes: {
        title: string;
        intro: string;
        questions: Question[];
        settings: Settings;
        revision: number;
    },
    keepalive = false,
): Promise<
    { saved: SavedExercise } | { stale: StaleExercise } | { error: string }
> {
    try {
        return {
            saved: await call<SavedExercise>(
                exerciseRoutes.update.url(ref),
                'PATCH',
                changes,
                keepalive,
            ),
        };
    } catch (thrown) {
        if (thrown instanceof ExerciseError && thrown.status === 409) {
            return {
                stale: (thrown.answer as { exercise: StaleExercise }).exercise,
            };
        }

        return {
            error:
                thrown instanceof Error
                    ? thrown.message
                    : 'It could not be saved.',
        };
    }
}

/** One question as it would come out, with new values each time. */
export type Preview = {
    values: string | null;
    question: ShownQuestion;
    solution: Solution;
};

export const previewQuestion = (ref: string, question: Question) =>
    call<Preview>(exerciseRoutes.preview.url(ref), 'POST', { question });

/**
 * Words being written, drawn as they will be and each changing value by name.
 * In the order given; null for none.
 */
export const drawWords = (
    ref: string,
    items: { words: string; names?: string[] }[],
) =>
    call<{ docs: (JSONContent | null)[] }>(
        exerciseRoutes.words.url(ref),
        'POST',
        { items },
    );

export type Results = {
    people: {
        name: string;
        email: string | null;
        // Done through its shared link without signing in
        guest: boolean;
        // Tells two of one name apart
        key: string;
        attempts: number;
        best: AttemptShown;
        // Over every try, not only the best
        average?: number | null;
        last_at: string | null;
        // Their best regraded: what it was before
        was?: { percent: number; at: string; by: string | null } | null;
    }[];
    // Some question gives part of its points: show points, not just percents
    partial?: boolean;
    questions: {
        id: string;
        number: number;
        kind: QuestionKind;
        prompt: string;
        right: number;
        // Not wholly right, given part of its points
        partly?: number;
        points?: number;
        of: number;
        // Fill in the blanks: how many had each right
        blanks?: { right: number }[];
        // What it is about
        topic?: string;
    }[];
    attempts: number;
};

export const loadResults = (ref: string) =>
    call<Results>(exerciseRoutes.results.url(ref));

// ---- regrading: tries marked again after an answer is fixed ----

/** A try's score, as a regrade says it. */
export type Scored = {
    score: number;
    total: number;
    percent: number;
    passed?: boolean;
};

/** What a regrade would do now (App\Support\Exercise\Regrade::preview). */
export type RegradePreview = {
    attempts: number;
    changes: number;
    up: number;
    down: number;
    // Points and percent on average, across every try handed in
    from: number;
    to: number;
    percent_from: number;
    percent_to: number;
    passed_from: number;
    passed_to: number;
    // Answers kept as they were: their changing values no longer suit
    kept: number;
    // Why it can't be done now
    blocked: string | null;
    // Done on the queue, there are so many
    queued: boolean;
    tries: { name: string; guest: boolean; from: Scored; to: Scored }[];
    // What the preview saw: sent back to regrade
    key: string;
};

export type RegradeRun = {
    run: string;
    by: string | null;
    at: string;
    of: {
        attempts: number;
        changes: number;
        from: number;
        to: number;
        percent_from: number;
        percent_to: number;
    } | null;
    undone_at: string | null;
    undone_by: string | null;
    changed: number;
    can_undo: boolean;
    tries: { name: string; from: Scored; to: Scored | null }[];
};

export type RegradeRecord = {
    running: { by: string; at: string } | null;
    problem: string | null;
    runs: RegradeRun[];
};

export const previewRegrade = (ref: string) =>
    call<RegradePreview>(regradeRoutes.preview.url(ref));

export const regrade = (ref: string, key: string) =>
    call<{
        done?: RegradePreview & { run: string };
        queued?: true;
        record: RegradeRecord;
    }>(regradeRoutes.store.url(ref), 'POST', { key });

export const loadRegrades = (ref: string) =>
    call<RegradeRecord>(regradesRoutes.index.url(ref));

export const undoRegrade = (ref: string, run: string) =>
    call<{ undone: number; record: RegradeRecord }>(
        regradesRoutes.destroy.url({ exercise: ref, run }),
        'DELETE',
    );

/** The ```exercise block's text, as App\Support\Note\NoteExercises reads it. */
export const writeFence = (ref: string, title: string) =>
    `ref: ${ref}\ntitle: ${title.replace(/\n/g, ' ')}`;

export const readFence = (
    source: string,
): { ref: string; title: string } | null => {
    const ref = /^\s*ref\s*:\s*([A-Za-z0-9]{4,16})\s*$/im.exec(source)?.[1];

    return ref
        ? {
              ref,
              title: /^\s*title\s*:\s*(.+?)\s*$/im.exec(source)?.[1] ?? '',
          }
        : null;
};

/** A moment as the exercise screens say it: its date and time, short. */
export const when = (iso: string | null) =>
    iso
        ? new Date(iso).toLocaleString(undefined, {
              dateStyle: 'medium',
              timeStyle: 'short',
          })
        : '';

/** A text box the exercise screens write in, as their inputs look. */
export const textArea =
    'bg-background dark:bg-input/30 w-full rounded-md border px-3 py-2 text-sm';
