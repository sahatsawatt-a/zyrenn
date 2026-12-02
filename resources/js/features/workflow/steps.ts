import {
    Activity,
    ArrowRightLeft,
    AtSign,
    BadgeCheck,
    Ban,
    BookOpenText,
    Bot,
    Braces,
    Calculator,
    CalendarClock,
    ChartBar,
    CheckCheck,
    CircleAlert,
    CircleCheck,
    CircleDashed,
    CircleDot,
    CircleSlash,
    CircleX,
    Clock,
    Code,
    Contact,
    Copy,
    CopyCheck,
    CornerDownRight,
    CreditCard,
    Ellipsis,
    FileCode,
    FileDown,
    FilePen,
    FileText,
    FileUp,
    Fingerprint,
    FolderInput,
    FolderSearch,
    Forward,
    Gauge,
    GitBranch,
    GitCommitHorizontal,
    GitMerge,
    GitPullRequest,
    Globe,
    HardDriveDownload,
    Hash,
    Image,
    Images,
    Info,
    Landmark,
    Link,
    List,
    ListChecks,
    ListTree,
    Loader2,
    Locate,
    LogOut,
    Mail,
    MailCheck,
    MapPin,
    MapPinned,
    Megaphone,
    Merge,
    MessageCircle,
    MessageSquare,
    MessageSquareDashed,
    MessageSquarePlus,
    MessagesSquare,
    MonitorCheck,
    MousePointerClick,
    Network,
    Newspaper,
    NotebookPen,
    NotebookText,
    Package,
    PanelBottom,
    PanelBottomClose,
    PanelBottomDashed,
    PanelBottomOpen,
    Paperclip,
    Pencil,
    Pin,
    PinOff,
    Play,
    QrCode,
    Receipt,
    ReceiptText,
    Repeat,
    Reply,
    Rss,
    ScanSearch,
    ScrollText,
    Search,
    SearchCheck,
    Send,
    Sheet,
    Shield,
    Signpost,
    Slash,
    Smartphone,
    Smile,
    Sparkles,
    Split,
    SquareMousePointer,
    SquarePlay,
    Sticker,
    Table2,
    Tag,
    Terminal,
    TextSearch,
    ThumbsDown,
    ThumbsUp,
    TicketCheck,
    TicketPlus,
    Tickets,
    Timer,
    Trash2,
    Type,
    Undo2,
    User,
    UserCheck,
    UserPlus,
    UserSearch,
    Users,
    Wallet,
    Webhook,
    Workflow,
    Router,
    Eraser,
    FileKey,
    Cable,
    RefreshCcw,
    Laptop,
    ShieldCheck,
    KeyRound,
    Server,
    Power,
    ServerCog,
    FolderGit2,
    FolderTree,
    Scissors,
    SmilePlus,
    ListFilter,
    FileSearch,
} from '@lucide/vue';
import type { Component } from 'vue';
import type {
    Does,
    NodeType,
    RunStatus,
    RunStep,
    ShownStatus,
    StepNode,
} from '@/features/workflow/types';

const ICONS: Record<string, Component> = {
    play: Play,
    'smile-plus': SmilePlus,
    'folder-git-2': FolderGit2,
    'folder-tree': FolderTree,
    scissors: Scissors,
    router: Router,
    eraser: Eraser,
    'file-key': FileKey,
    cable: Cable,
    'refresh-ccw': RefreshCcw,
    laptop: Laptop,
    'shield-check': ShieldCheck,
    'key-round': KeyRound,
    server: Server,
    power: Power,
    'server-cog': ServerCog,
    braces: Braces,
    code: Code,
    split: Split,
    signpost: Signpost,
    merge: Merge,
    repeat: Repeat,
    'corner-down-right': CornerDownRight,
    'user-search': UserSearch,
    terminal: Terminal,
    timer: Timer,
    'user-check': UserCheck,
    clock: Clock,
    'message-square': MessageSquare,
    'messages-square': MessagesSquare,
    'message-square-plus': MessageSquarePlus,
    'scroll-text': ScrollText,
    'table-2': Table2,
    'hard-drive-download': HardDriveDownload,
    'ticket-plus': TicketPlus,
    'ticket-check': TicketCheck,
    tickets: Tickets,
    'notebook-pen': NotebookPen,
    'notebook-text': NotebookText,
    'folder-search': FolderSearch,
    'monitor-check': MonitorCheck,
    'file-text': FileText,
    'file-down': FileDown,
    'file-up': FileUp,
    reply: Reply,
    images: Images,
    'scan-search': ScanSearch,
    sticker: Sticker,
    'map-pin': MapPin,
    contact: Contact,
    'chart-bar': ChartBar,
    forward: Forward,
    copy: Copy,
    'credit-card': CreditCard,
    'message-square-dashed': MessageSquareDashed,
    ellipsis: Ellipsis,
    pencil: Pencil,
    'square-mouse-pointer': SquareMousePointer,
    'trash-2': Trash2,
    pin: Pin,
    'pin-off': PinOff,
    smile: Smile,
    'mouse-pointer-click': MousePointerClick,
    slash: Slash,
    ban: Ban,
    shield: Shield,
    'at-sign': AtSign,
    'badge-check': BadgeCheck,
    info: Info,
    users: Users,
    megaphone: Megaphone,
    'check-check': CheckCheck,
    'log-out': LogOut,
    'panel-bottom': PanelBottom,
    'panel-bottom-close': PanelBottomClose,
    'panel-bottom-open': PanelBottomOpen,
    'panel-bottom-dashed': PanelBottomDashed,
    tag: Tag,
    list: List,
    link: Link,
    gauge: Gauge,
    sparkles: Sparkles,
    globe: Globe,
    webhook: Webhook,
    send: Send,
    'message-circle': MessageCircle,
    'thumbs-up': ThumbsUp,
    'thumbs-down': ThumbsDown,
    search: Search,
    newspaper: Newspaper,
    image: Image,
    'map-pinned': MapPinned,
    'square-play': SquarePlay,
    'text-search': TextSearch,
    locate: Locate,
    'book-open-text': BookOpenText,
    bot: Bot,
    network: Network,
    'list-tree': ListTree,
    // Feeds, data, Slack, Discord, email (Workflow/Kinds/Common, Mail)
    rss: Rss,
    'list-checks': ListChecks,
    'list-filter': ListFilter,
    'file-search': FileSearch,
    sheet: Sheet,
    'calendar-clock': CalendarClock,
    calculator: Calculator,
    type: Type,
    fingerprint: Fingerprint,
    'copy-check': CopyCheck,
    hash: Hash,
    mail: Mail,
    paperclip: Paperclip,
    'mail-check': MailCheck,
    'folder-input': FolderInput,
    // Stripe
    'undo-2': Undo2,
    'user-plus': UserPlus,
    receipt: Receipt,
    'circle-x': CircleX,
    // GitHub
    github: GitBranch,
    'circle-dot': CircleDot,
    'git-pull-request': GitPullRequest,
    'git-merge': GitMerge,
    'git-branch': GitBranch,
    'git-commit-horizontal': GitCommitHorizontal,
    'file-code': FileCode,
    'qr-code': QrCode,
    landmark: Landmark,
    wallet: Wallet,
    'arrow-right-left': ArrowRightLeft,
    'receipt-text': ReceiptText,
    'search-check': SearchCheck,
    // Payment gateways (zyrenn-62's)
    'circle-check': CircleCheck,
    smartphone: Smartphone,
    'file-pen': FilePen,
    activity: Activity,
    package: Package,
    user: User,
};

// Each group -- a service, or the app's own flow and data -- its colour:
// the strip down a step's side, its icon's tile
const TONES: Record<string, { strip: string; tile: string }> = {
    flow: {
        strip: 'bg-violet-500',
        tile: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
    },
    data: {
        strip: 'bg-slate-500',
        tile: 'bg-slate-500/10 text-slate-600 dark:text-slate-300',
    },
    chat: {
        strip: 'bg-indigo-500',
        tile: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400',
    },
    table: {
        strip: 'bg-teal-500',
        tile: 'bg-teal-500/10 text-teal-600 dark:text-teal-400',
    },
    drive: {
        strip: 'bg-orange-500',
        tile: 'bg-orange-500/10 text-orange-600 dark:text-orange-400',
    },
    pictures: {
        strip: 'bg-yellow-500',
        tile: 'bg-yellow-500/10 text-yellow-700 dark:text-yellow-400',
    },
    tickets: {
        strip: 'bg-red-500',
        tile: 'bg-red-500/10 text-red-600 dark:text-red-400',
    },
    planner: {
        strip: 'bg-pink-500',
        tile: 'bg-pink-500/10 text-pink-600 dark:text-pink-400',
    },
    notes: {
        strip: 'bg-emerald-500',
        tile: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    },
    browser: {
        strip: 'bg-lime-600',
        tile: 'bg-lime-600/10 text-lime-700 dark:text-lime-400',
    },
    thing: {
        strip: 'bg-sky-600',
        tile: 'bg-sky-600/10 text-sky-700 dark:text-sky-400',
    },
    ai: {
        strip: 'bg-fuchsia-500',
        tile: 'bg-fuchsia-500/10 text-fuchsia-600 dark:text-fuchsia-400',
    },
    web: {
        strip: 'bg-amber-500',
        tile: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    },
    serpapi: {
        strip: 'bg-cyan-500',
        tile: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400',
    },
    tavily: {
        strip: 'bg-rose-500',
        tile: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
    },
    // DPT's town-plan map: the community zone's pink
    dpt: {
        strip: 'bg-[#e0607e]',
        tile: 'bg-[#e0607e]/10 text-[#c2405f] dark:bg-[#f57d96]/15 dark:text-[#f7a3b6]',
    },
    code: {
        strip: 'bg-indigo-500',
        tile: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400',
    },
    // Cloud and addresses: each its own colour
    dynu: {
        strip: 'bg-blue-600',
        tile: 'bg-blue-600/10 text-foreground',
    },
    he: {
        strip: 'bg-red-700',
        tile: 'bg-red-700/10 text-foreground',
    },
    dyndns: {
        strip: 'bg-slate-500',
        tile: 'bg-slate-500/10 text-foreground',
    },
    desec: {
        strip: 'bg-teal-600',
        tile: 'bg-teal-600/10 text-foreground',
    },
    dynv6: {
        strip: 'bg-cyan-600',
        tile: 'bg-cyan-600/10 text-foreground',
    },
    freedns: {
        strip: 'bg-lime-600',
        tile: 'bg-lime-600/10 text-foreground',
    },
    namecheap: {
        strip: 'bg-orange-600',
        tile: 'bg-orange-600/10 text-foreground',
    },
    cloudns: {
        strip: 'bg-sky-600',
        tile: 'bg-sky-600/10 text-foreground',
    },
    digitalocean: {
        strip: 'bg-[#0080ff]',
        tile: 'bg-[#0080ff]/10 text-foreground',
    },
    hetzner: {
        strip: 'bg-[#d50c2d]',
        tile: 'bg-[#d50c2d]/10 text-foreground',
    },
    vultr: {
        strip: 'bg-[#007bfc]',
        tile: 'bg-[#007bfc]/10 text-foreground',
    },
    linode: {
        strip: 'bg-[#02b159]',
        tile: 'bg-[#02b159]/10 text-foreground',
    },
    ngrok: {
        strip: 'bg-zinc-800',
        tile: 'bg-zinc-800/10 text-foreground',
    },
    zerotier: {
        strip: 'bg-amber-500',
        tile: 'bg-amber-500/10 text-foreground',
    },

    duckdns: {
        strip: 'bg-yellow-500',
        tile: 'bg-yellow-500/10 text-yellow-700 dark:text-yellow-400',
    },
    noip: {
        strip: 'bg-emerald-600',
        tile: 'bg-emerald-600/10 text-emerald-700 dark:text-emerald-400',
    },
    cloudflare: {
        strip: 'bg-[#f38020]',
        tile: 'bg-[#f38020]/10 text-[#c2630f] dark:text-[#f8a65c]',
    },
    tailscale: {
        strip: 'bg-zinc-700',
        tile: 'bg-zinc-500/10 text-zinc-700 dark:text-zinc-300',
    },
    oracle: {
        strip: 'bg-[#c74634]',
        tile: 'bg-[#c74634]/10 text-[#c74634] dark:text-[#e8806f]',
    },
    stripe: {
        strip: 'bg-[#635bff]',
        tile: 'bg-[#635bff]/10 text-[#635bff] dark:text-[#a29dff]',
    },
    // Thai payments: PromptPay's blue; slip checks green; each bank its own
    payments: {
        strip: 'bg-sky-600',
        tile: 'bg-sky-600/10 text-sky-700 dark:text-sky-400',
    },
    promptpay: {
        strip: 'bg-[#0f3d82]',
        tile: 'bg-[#0f3d82]/10 text-[#0f3d82] dark:bg-[#5b8fe0]/15 dark:text-[#8db3f0]',
    },
    easyslip: {
        strip: 'bg-emerald-500',
        tile: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    },
    slipok: {
        strip: 'bg-teal-500',
        tile: 'bg-teal-500/10 text-teal-600 dark:text-teal-400',
    },
    rdcw: {
        strip: 'bg-lime-600',
        tile: 'bg-lime-600/10 text-lime-700 dark:text-lime-400',
    },
    thunder: {
        strip: 'bg-yellow-500',
        tile: 'bg-yellow-500/10 text-yellow-700 dark:text-yellow-400',
    },
    truemoney: {
        strip: 'bg-orange-500',
        tile: 'bg-orange-500/10 text-orange-600 dark:text-orange-400',
    },
    kbank: {
        strip: 'bg-[#138f2d]',
        tile: 'bg-[#138f2d]/10 text-[#138f2d] dark:text-[#5fd07a]',
    },
    scb: {
        strip: 'bg-[#4e2a84]',
        tile: 'bg-[#4e2a84]/10 text-[#4e2a84] dark:bg-[#a98bd6]/15 dark:text-[#c4acec]',
    },
    bbl: {
        strip: 'bg-[#1e4598]',
        tile: 'bg-[#1e4598]/10 text-[#1e4598] dark:bg-[#7a9be0]/15 dark:text-[#9cb5ec]',
    },
    bot: {
        strip: 'bg-[#1b3a6b]',
        tile: 'bg-[#1b3a6b]/10 text-[#1b3a6b] dark:bg-[#7d9fd4]/15 dark:text-[#a3bde6]',
    },
    krungsri: {
        strip: 'bg-[#d4a106]',
        tile: 'bg-[#d4a106]/10 text-[#a67c00] dark:text-[#f2c94c]',
    },
    // Payment gateways (zyrenn-62's)
    opn: {
        strip: 'bg-[#1a56f0]',
        tile: 'bg-[#1a56f0]/10 text-[#1a56f0] dark:bg-[#7da0f7]/15 dark:text-[#a3bcf9]',
    },
    twoc2p: {
        strip: 'bg-[#00968f]',
        tile: 'bg-[#00968f]/10 text-[#00796f] dark:text-[#4fd1c5]',
    },
    gbprimepay: {
        strip: 'bg-[#e8681e]',
        tile: 'bg-[#e8681e]/10 text-[#c2541a] dark:text-[#f5a06b]',
    },
    github: {
        strip: 'bg-neutral-800 dark:bg-neutral-300',
        tile: 'bg-neutral-800/10 text-neutral-800 dark:bg-neutral-300/10 dark:text-neutral-200',
    },
    promptx: {
        strip: 'bg-purple-500',
        tile: 'bg-purple-500/10 text-purple-600 dark:text-purple-400',
    },
    telegram: {
        strip: 'bg-sky-500',
        tile: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
    },
    line: {
        strip: 'bg-green-500',
        tile: 'bg-green-500/10 text-green-600 dark:text-green-400',
    },
    linkedin: {
        strip: 'bg-blue-600',
        tile: 'bg-blue-600/10 text-blue-700 dark:text-blue-400',
    },
    whatsapp: {
        strip: 'bg-lime-500',
        tile: 'bg-lime-500/10 text-lime-700 dark:text-lime-400',
    },
    channel: {
        strip: 'bg-stone-500',
        tile: 'bg-stone-500/10 text-stone-700 dark:text-stone-300',
    },
    facebook: {
        strip: 'bg-sky-600',
        tile: 'bg-sky-600/10 text-sky-700 dark:text-sky-400',
    },
    instagram: {
        strip: 'bg-pink-500',
        tile: 'bg-pink-500/10 text-pink-600 dark:text-pink-400',
    },
    threads: {
        strip: 'bg-neutral-700 dark:bg-neutral-300',
        tile: 'bg-neutral-500/10 text-neutral-700 dark:text-neutral-300',
    },
    slack: {
        strip: 'bg-purple-700',
        tile: 'bg-purple-700/10 text-purple-800 dark:text-purple-300',
    },
    discord: {
        strip: 'bg-indigo-600',
        tile: 'bg-indigo-600/10 text-indigo-700 dark:text-indigo-300',
    },
    mail: {
        strip: 'bg-red-500',
        tile: 'bg-red-500/10 text-red-600 dark:text-red-400',
    },
};

// What starts a run is marked the same whichever service it is of
export const TRIGGER_STRIP = 'bg-emerald-500';

export const iconOf = (type?: NodeType): Component =>
    (type && ICONS[type.icon]) || Workflow;

export const toneOf = (type?: NodeType) =>
    (type && TONES[type.group]) || TONES.data;

/** A palette group's colours, by its name: a template's services drawn as chips. */
export const groupTone = (group: string) => TONES[group] ?? TONES.data;

/**
 * A step's name where its group's name is already said, as in the palette:
 * "Tavily: read pages" under Tavily is "Read pages", "Tavily API: search" is
 * "Search". A method's own name -- Telegram's getMe -- keeps its letters.
 */
export const labelWithin = (type: NodeType, group?: string) => {
    const at = type.label.indexOf(': ');

    if (!group || at < 0) {
        return type.label;
    }

    const before = type.label.slice(0, at).toLowerCase().replace(/ api$/, '');
    const name = group.toLowerCase();

    if (before !== name && name.split(' ')[0] !== before) {
        return type.label;
    }

    const rest = type.label.slice(at + 2);

    return /^[a-z]+[A-Z]/.test(rest)
        ? rest
        : rest.charAt(0).toUpperCase() + rest.slice(1);
};

/** One call of a service's API as it is, not a friendly step: "tavily.api.search". */
export const isRawApi = (type: NodeType) =>
    /^[a-z0-9_]+\.api\./.test(type.type);

// What a step does in a few words, for a tip: its description says
// everything it gives out, for whoever sets it up -- or an AI writing it --
// and that whole is too long to read while pointing
const SUMMARY_ENDS = [': ', ' -- ', '; ', ', and gives out', ', gives out'];

export function summaryOf(type?: NodeType): string {
    const whole = (type?.description ?? '').trim();
    let summary = whole.match(/^.*?[.!?](?=\s|$)/s)?.[0] ?? whole;

    for (const end of SUMMARY_ENDS) {
        const at = summary.indexOf(end);

        // A cut that would leave a word or two keeps the rest
        if (at >= 12) {
            summary = summary.slice(0, at).replace(/[,.]$/, '') + '.';
        }
    }

    return summary;
}

// What a way out is called on the canvas; a single one needs no name
// The way a failed step goes, when it is set to (App\Support\Workflow\NodeTypes::ERROR)
export const ERROR_WAY = 'on-error';

export const handleLabel = (handle: string) =>
    ({
        true: 'true',
        false: 'false',
        approved: 'approved',
        rejected: 'rejected',
        // A reply that could not go, for a push to send instead
        unsent: 'not sent',
        [ERROR_WAY]: 'on error',
    })[handle] ?? '';

/**
 * The ways out of one step: its kind's, or a Switch's own -- each way it
 * names, then "otherwise" (App\Support\Workflow\NodeTypes::outputsOf).
 */
export function outputsOf(step: StepNode, type?: NodeType): string[] {
    const ways = ownWays(step, type);

    // Its error path comes last, only on a step set to have one (waysOutOf)
    return step.onError === 'branch' && !type?.trigger
        ? [...ways, ERROR_WAY]
        : ways;
}

function ownWays(step: StepNode, type?: NodeType): string[] {
    if (step.type === 'logic.switch') {
        const named = (Array.isArray(step.config.ways) ? step.config.ways : [])
            .map((way: { name?: unknown }) =>
                typeof way?.name === 'string' ? way.name.trim() : '',
            )
            .filter((name: string) => name !== '' && name !== 'otherwise');

        return [...new Set<string>(named), 'otherwise'];
    }

    return type?.outputs ?? ['out'];
}

// Which ways out mean no, drawn in red; the other named ones in green
export const isNo = (handle: string) =>
    ['false', 'rejected', 'unsent', ERROR_WAY].includes(handle);

/** How a step of a run reads: one that took its error path didn't just succeed. */
export const shownStatus = (
    step: Pick<RunStep, 'status' | 'handle'>,
): ShownStatus =>
    step.status === 'succeeded' && step.handle === ERROR_WAY
        ? 'errored'
        : step.status;

/**
 * What a step on an error path can read, for one that has not been down it
 * yet: as App\Support\Workflow\Engine::fail gives it, with its words made up.
 */
export const errorSample = (step: Pick<StepNode, 'label' | 'key'>) => ({
    error: 'What went wrong',
    message: 'What went wrong',
    step: step.label,
    key: step.key,
    attempt: 1,
});

/** "Set data 2" → "set_data_2": a key a formula can name, not yet taken. */
export function freshKey(label: string, taken: Set<string>): string {
    const base =
        label
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .replace(/^(\d)/, 's_$1')
            .slice(0, 32) || 'step';

    let key = base;

    for (let n = 2; taken.has(key); n++) {
        key = `${base}_${n}`;
    }

    return key;
}

const randomId = () => Math.random().toString(36).slice(2, 10);

/** A new step of a kind, set up with that kind's defaults. */
export function newStep(
    type: NodeType,
    position: { x: number; y: number },
    taken: Set<string>,
): StepNode {
    return {
        id: randomId(),
        key: freshKey(type.label, taken),
        type: type.type,
        nodeVersion: type.version,
        label: type.label,
        position: { x: Math.round(position.x), y: Math.round(position.y) },
        config: Object.fromEntries(
            type.config.map((setting) => [
                setting.name,
                setting.type === 'token'
                    ? freshToken()
                    : plainCopy(setting.default ?? null),
            ]),
        ),
        onError: 'stop',
    };
}

/**
 * A copy of settings, which are plain JSON. Not structuredClone: what the
 * page holds is wrapped by Vue, and a wrapped list can't be cloned that way.
 */
export const plainCopy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** A webhook's secret address: 32 letters and digits, from the browser's own randomness. */
export function freshToken(): string {
    const letters =
        'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const bytes = crypto.getRandomValues(new Uint8Array(32));

    return Array.from(bytes, (byte) => letters[byte % letters.length]).join('');
}

/** A step's settings copied, with any secret address of its own made afresh. */
export function copyConfig(
    type: NodeType,
    config: Record<string, unknown>,
): Record<string, unknown> {
    const copy = plainCopy(config) as Record<string, unknown>;

    for (const setting of type.config) {
        if (setting.type === 'token') {
            copy[setting.name] = freshToken();
        }
    }

    return copy;
}

export const edgeId = (
    source: string,
    sourceHandle: string,
    target: string,
): string => `${source}.${sourceHandle}.${target}`;

// How a run or a step's status is shown: an icon, its colour, a word
export function statusLook(status: ShownStatus | RunStatus): {
    icon: Component;
    tone: string;
    label: string;
    spin?: boolean;
} {
    switch (status) {
        case 'queued':
        case 'pending':
            return {
                icon: Clock,
                tone: 'text-muted-foreground',
                label: status === 'queued' ? 'Queued' : 'Waiting its turn',
            };
        case 'running':
            return {
                icon: Loader2,
                tone: 'text-sky-600 dark:text-sky-400',
                label: 'Running',
                spin: true,
            };
        case 'waiting':
        case 'retry_wait':
            return {
                icon: CircleDashed,
                tone: 'text-amber-600 dark:text-amber-400',
                label: 'Waiting',
            };
        case 'succeeded':
            return {
                icon: CircleCheck,
                tone: 'text-emerald-600 dark:text-emerald-400',
                label: 'Succeeded',
            };
        case 'failed':
            return { icon: CircleX, tone: 'text-destructive', label: 'Failed' };
        case 'errored':
            return {
                icon: CircleAlert,
                tone: 'text-amber-600 dark:text-amber-400',
                label: 'Failed, took its error path',
            };
        case 'skipped':
            return {
                icon: CircleSlash,
                tone: 'text-muted-foreground',
                label: 'Skipped',
            };
        default:
            return {
                icon: Ban,
                tone: 'text-muted-foreground',
                label: 'Cancelled',
            };
    }
}

/** "84 ms", "1.2 s", "2 min 5 s" */
/** A count of tokens in a few figures: 950, 1.2k, 34k, 1.5M. */
export function tokenCount(count: number): string {
    if (count < 1000) {
        return String(count);
    }

    const [size, unit] = count < 1_000_000 ? [1000, 'k'] : [1_000_000, 'M'];
    const shown = count / size;

    return `${shown < 10 ? Math.round(shown * 10) / 10 : Math.round(shown)}${unit}`;
}

/** The steps that ask a model, whose output says what they used. */
export const AI_STEPS = ['ai.chat', 'ai.agent'];

/**
 * What an AI step's answer used, as its host told it (output.tokens), in
 * a few words and in full; null for a step that isn't one, or isn't done.
 */
export function stepTokens(step: {
    node_type: string;
    status: string;
    output: unknown;
}): { text: string; detail: string } | null {
    if (!AI_STEPS.includes(step.node_type) || step.status !== 'succeeded') {
        return null;
    }

    const tokens = (step.output as { tokens?: unknown } | null)?.tokens as
        | { input?: number; output?: number }
        | null
        | undefined;

    if (!tokens || typeof tokens !== 'object') {
        return {
            text: 'tokens not told',
            detail: 'Its host didn’t say how many tokens the answer used.',
        };
    }

    const input = tokens.input ?? 0;
    const output = tokens.output ?? 0;

    return {
        text: `${tokenCount(input + output)} tokens`,
        detail: `${input.toLocaleString()} read · ${output.toLocaleString()} written`,
    };
}

export function duration(ms: number | null): string {
    if (ms === null) {
        return '';
    }

    if (ms < 1000) {
        return `${ms} ms`;
    }

    if (ms < 60000) {
        return `${(ms / 1000).toFixed(1)} s`;
    }

    return `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`;
}

/** A setting written over several lines: a template, or a named value. */
export const textBox =
    'border-input bg-background placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 w-full rounded-md border px-3 py-2 font-mono text-xs shadow-xs outline-none focus-visible:ring-[3px] disabled:opacity-60';

/** What a button's value does, and what is written of it once that is said. */
export function readDoes(
    does: Does[],
    value: string,
): { way: Does; rest: string } {
    const address = does.find(
        (way) => way.address && new RegExp(way.address, 'i').test(value),
    );

    if (address) {
        return { way: address, rest: value };
    }

    const prefixed = does.find(
        (way) => way.prefix && value.startsWith(way.prefix),
    );

    return prefixed
        ? { way: prefixed, rest: value.slice(prefixed.prefix!.length) }
        : { way: does.find((way) => !way.prefix) ?? does[0], rest: value };
}

/** A button's value, from what it does and what was written of it. */
export function writeDoes(way: Does, rest: string): string {
    return way.address && new RegExp(way.address, 'i').test(rest)
        ? rest
        : (way.prefix ?? '') + rest;
}
