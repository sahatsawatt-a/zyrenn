// A workflow as the server keeps it (App\Support\Workflow\Definition), and
// the kinds of step it can have (App\Support\Workflow\NodeTypes).

export type SettingType =
    | 'text'
    | 'template'
    // A template of HTML: its values escaped, and a preview beside it
    | 'html'
    | 'formula'
    | 'json'
    | 'code'
    | 'choice'
    | 'fields'
    | 'number'
    | 'cron'
    | 'token'
    | 'connection'
    | 'room'
    | 'table'
    | 'folder'
    | 'column'
    | 'model'
    | 'timezone'
    | 'workflow'
    | 'knowledge'
    | 'agent'
    // One of its owner's things (#147)
    | 'thing'
    // A project whose tickets a step works; left empty, the workflow's own
    | 'project'
    // Libraries an admin added, for "Run code": names, by its language
    | 'libraries';

export type Setting = {
    name: string;
    label: string;
    type: SettingType;
    required: boolean;
    default?: unknown;
    help?: string;
    placeholder?: string;
    options?: Record<string, string>;
    // For a connection: the services it may be of ("ai" for any AI one)
    services?: string[];
    // For named values: what names them ("columns": the step's table's)
    names?: 'columns';
    // For code: what a new step starts with in each language
    starts?: Record<string, string>;
    // Shown only while another setting is so: one value, any of a list, or
    // ("true") set to anything but none
    when?: Record<string, string | boolean | string[]>;
    // A template that is HTML while another setting is so, previewed as such
    html?: Record<string, string | boolean | string[]>;
    // Named values whose names are any words: what a button says
    labels?: boolean;
    // Names a file in the Drive: its pictures, or its videos, are offered
    drive?: 'image' | 'video' | 'any';
    // A room: "any chat linked to …" too; a connection: "the chat's own" too
    linked?: boolean;
    // A Switch's ways: each named value a formula, each name a way out
    ways?: boolean;
    // A folder: left empty, every folder rather than the top of the Drive
    anywhere?: boolean;
    // Named values that are buttons: what tapping one may do
    does?: Does[];
    // Buttons that each have a place on a picture: the setting that says how
    // it is laid out, the one that names the picture, and each layout's
    // places as [x, y, width, height] on a picture six across and two down
    places?: {
        by: string;
        picture: string;
        layouts: Record<string, [number, number, number, number][]>;
    };
};

// One thing a button may do. Its value is written with "prefix" before it --
// or, where "address" (a pattern) matches, as the address alone -- and
// anything written neither way is the one that has neither.
export type Does = {
    kind: string;
    label: string;
    prefix?: string;
    address?: string;
    placeholder?: string;
    hint?: string;
};

// What a workflow's steps may choose from: its owner's connections, chats
// and tables (names only), and where its webhooks are reached from outside
export type Options = {
    connections: {
        ref_id: string;
        name: string;
        service: string;
        label: string;
        ai: boolean;
    }[];
    rooms: { ref_id: string; title: string }[];
    // Whose tickets a step may work: a project's workflow, its own project
    projects?: { ref_id: string; name: string }[];
    // What "Run code" may use, as the app's admins added it, by language
    libraries?: Record<string, { name: string; version: string | null }[]>;
    // Whether the admins let Python be written
    python?: boolean;
    tables: {
        ref_id: string;
        title: string;
        columns: { name: string; label: string; type: string }[];
    }[];
    // Its owner's Drive folders, each by its path: "Receipts/2026"
    folders: string[];
    hooks: string | null;
    timezone: string;
    // Its owner's workflows another may run ("When run by another workflow")
    workflows: { ref_id: string; title: string }[];
    // Its owner's knowledge bases, for an AI to answer from
    knowledge?: { ref_id: string; title: string }[];
    // Its owner's things: real boards on the broker
    things?: { ref_id: string; title: string }[];
    // Its owner's agents, each at its latest version
    agents?: {
        ref_id: string;
        title: string;
        model: string | null;
        version: number;
    }[];
};

export type NodeType = {
    type: string;
    version: number;
    label: string;
    group: string;
    icon: string;
    description: string;
    trigger: boolean;
    inputs: string[];
    outputs: string[];
    config: Setting[];
    repeatable?: boolean;
};

export type Field = { name: string; value: string };

export type StepNode = {
    id: string;
    key: string;
    type: string;
    nodeVersion: number;
    label: string;
    position: { x: number; y: number };
    config: Record<string, unknown>;
    // When it has failed for good: stop the run, carry on down its usual way,
    // or take its error path ("branch"), a way out of its own
    onError: 'stop' | 'continue' | 'branch';
    // With "branch": its owner is told when the path is taken, as for a
    // failed run; left out, nobody is
    errorAlert?: true;
    // What the workflow is made around (the Planner's, say): set up at will,
    // never taken away or copied -- the server holds it to that too
    kept?: true;
    // How often and how long apart it tries again; left out, the usual
    retries?: number;
    retryWait?: number;
    // A trigger's most runs going at once; one more waits its turn
    atOnce?: number;
};

export type StepEdge = {
    id: string;
    source: string;
    sourceHandle: string;
    target: string;
    targetHandle: string;
};

// A workflow's own value: env.name in formulas, the test one in a draft's run
export type EnvValue = { name: string; test: string; live: string };

export type Definition = {
    schemaVersion: number;
    nodes: StepNode[];
    edges: StepEdge[];
    settings: { env?: EnvValue[]; limits?: RunLimitsSet };
};

// A run's limits (RunLimits, #161): what a workflow sets for itself, and
// what it is given when it sets none and the most it may set
export type LimitKind =
    | 'steps'
    | 'minutes'
    | 'kb'
    | 'depth'
    | 'tokens'
    | 'at_once';
export type RunLimitsSet = Partial<Record<LimitKind, number>>;
export type RunLimitsShown = {
    default: Record<LimitKind, number | null>;
    most: Record<LimitKind, number | null>;
    floor: Record<LimitKind, number>;
};

export type Problem = { message: string; node?: string; edge?: string };

export type Publishing = {
    published: { number: number; at: string; by: string | null } | null;
    unpublished_changes: boolean;
};

export type { SaveStatus } from '@/composables/useRevisionedSave';

export type RunStatus =
    | 'queued'
    | 'running'
    | 'waiting'
    | 'succeeded'
    | 'failed'
    | 'cancelled';

export type StepStatus =
    | 'pending'
    | 'queued'
    | 'running'
    | 'waiting'
    | 'retry_wait'
    | 'succeeded'
    | 'failed'
    | 'skipped'
    | 'cancelled';

// How a step is shown: one that failed and took its error path is kept as
// succeeded, with that way, and reads as neither
export type ShownStatus = StepStatus | 'errored';

export type RunSummary = {
    ref_id: string;
    status: RunStatus;
    // Queued and not let go yet: waiting its turn
    held?: boolean;
    reason: string | null;
    error: string | null;
    trigger: string;
    version: { number: number; kind: 'published' | 'test' };
    started_by: string | null;
    // Tried again from another run; its ref_id is null once that run is let go of
    again_of?: { ref_id: string | null; how: 'start' | 'failed' } | null;
    created_at: string;
    started_at: string | null;
    finished_at: string | null;
    duration_ms: number | null;
};

export type RunStep = {
    node_id: string;
    node_key: string;
    node_type: string;
    status: StepStatus;
    // Done in the run before, and not done again in this one
    kept?: boolean;
    handle: string | null;
    attempt: number;
    input: { input: unknown; settings: Record<string, unknown> } | null;
    output: unknown;
    error: { message: string; retryable?: boolean } | null;
    started_at: string | null;
    finished_at: string | null;
    duration_ms: number | null;
    // turn: ready, and held while as many of the run's steps go as it lets at once
    waiting_for: 'delay' | 'approval' | 'resend' | 'children' | 'turn' | null;
    resume_at: string | null;
    wait: {
        message?: string;
        answer?: { approved: boolean; by: string; note: string | null };
        // A "For each": the items it runs for
        items?: unknown[];
    } | null;
};

export type RunLog = {
    level: 'info' | 'warning' | 'error';
    message: string;
    created_at: string;
    node_id: string | null;
};

// What trying a failed run again would do: why not, when not, and the steps
// it touches, by name (App\Support\Workflow\Again::choices)
export type RunChoices = {
    version: { number: number; kind: 'published' | 'test' } | null;
    start: { why: string | null; sends: string[] };
    failed: {
        why: string | null;
        runs: string[];
        kept: string[];
        sent: string[];
        unsure: string[];
    };
};

export type Run = RunSummary & {
    can: { act: boolean };
    again?: RunChoices | null;
    tried_again?: {
        ref_id: string;
        how: 'start' | 'failed';
        status: RunStatus;
    }[];
    steps: RunStep[];
    logs: RunLog[];
    // What its AI steps used, as their hosts told it (#162); null with none done
    tokens?: RunTokens | null;
    // How many of its steps go at once, when its workflow says (#163)
    at_once?: number | null;
};

export type RunTokens = {
    input: number;
    output: number;
    total: number;
    // AI steps done, and how many of them told nothing
    steps: number;
    unreported: number;
};
