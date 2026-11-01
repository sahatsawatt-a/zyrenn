/* oxlint-disable unicorn/no-thenable -- an Action's `if` has a `then`, as the
   contract (features/prototypes/interactions.ts) names it; nothing awaits one */
// The kinds of thing that can happen in Play, as ActionPicker offers them:
// what each is called, which one an action is, and what a new one starts as.
import type {
    Action,
    OverlayPlace,
    Transition,
} from '@/features/prototypes/interactions';
import type { ProjectTable } from './tables';

export type Kind =
    | 'none'
    | 'to'
    | 'overlay'
    | 'back'
    | 'close'
    | 'show'
    | 'hide'
    | 'toggle'
    | 'set'
    | 'if'
    | 'all'
    | 'save'
    | 'remove';

export const KINDS: { value: Kind; label: string; deep?: boolean }[] = [
    { value: 'none', label: 'Nothing' },
    { value: 'to', label: 'Go to' },
    { value: 'overlay', label: 'Open over' },
    { value: 'back', label: 'Go back' },
    { value: 'close', label: 'Close overlay' },
    { value: 'show', label: 'Show' },
    { value: 'hide', label: 'Hide' },
    { value: 'toggle', label: 'Show/hide' },
    { value: 'set', label: 'Set a value' },
    { value: 'save', label: 'Save to a table' },
    { value: 'remove', label: 'Delete the row' },
    { value: 'if', label: 'If…', deep: true },
    { value: 'all', label: 'Several', deep: true },
];

export const TRANSITION_WORDS: Record<Transition, string> = {
    slide: 'Slide',
    push: 'Push',
    fade: 'Fade',
    up: 'Up',
    none: 'At once',
};

export const PLACE_WORDS: Record<OverlayPlace, string> = {
    center: 'In the middle',
    bottom: 'At the foot',
    top: 'At the top',
    left: 'At the left',
    right: 'At the right',
};

/** What there is on the board for an action to name. */
export type Offered = {
    screens: { id: string; title: string }[];
    things: { id: string; name: string }[];
    names: string[];
    tables: ProjectTable[];
};

/** Which kind an action is; none for no action. */
export const kindOf = (now: Action | null): Kind => {
    if (!now) {
        return 'none';
    }

    if ('to' in now) {
        return now.overlay ? 'overlay' : 'to';
    }

    for (const each of [
        'back',
        'close',
        'show',
        'hide',
        'toggle',
        'set',
        'if',
        'all',
        'save',
        'remove',
    ] as const) {
        if (each in now) {
            return each;
        }
    }

    return 'none';
};

/** What a new action of a kind starts as: the first of what it needs. */
export const fresh = (next: Kind, offered: Offered): Action | null => {
    const screen = offered.screens[0]?.id;
    const thing = offered.things[0]?.id;
    const name = offered.names[0] ?? 'value';

    switch (next) {
        case 'to':
            return screen ? { to: screen } : null;
        case 'overlay':
            return screen ? { to: screen, overlay: 'center' } : null;
        case 'back':
            return { back: true };
        case 'close':
            return { close: true };
        case 'show':
        case 'hide':
        case 'toggle':
            return thing ? ({ [next]: [thing] } as Action) : null;
        case 'set':
            return { set: name, value: true };
        case 'if':
            return { if: name, then: { back: true } };
        case 'all':
            return { all: [{ back: true }] };
        case 'save':
            return offered.tables[0]
                ? { save: offered.tables[0].ref_id }
                : null;
        case 'remove':
            return offered.tables[0]
                ? { remove: offered.tables[0].ref_id }
                : null;
        default:
            return null;
    }
};

// Which kinds cannot be had here, and why: no screens, nothing to show
export const unavailable = (each: Kind, offered: Offered) =>
    ((each === 'to' || each === 'overlay') && !offered.screens.length) ||
    ((each === 'show' || each === 'hide' || each === 'toggle') &&
        !offered.things.length) ||
    ((each === 'save' || each === 'remove') && !offered.tables.length);
