// A step in a few words, as a run and a caption say it -- the same words the
// server says it in (BrowserCheck::say).

import type { Step } from './steps';

/** A page's address, short: its host and path, or "a page of its own". */
const address = (url = '') => {
    if (url.toLowerCase().startsWith('data:')) {
        return 'a page of its own';
    }

    try {
        const parsed = new URL(url);

        return `${parsed.host}${parsed.pathname}`.replace(/\/$/, '');
    } catch {
        return url;
    }
};

const ordinal = (n: number) =>
    `${n}${[11, 12, 13].includes(n % 100) ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

// One of several sharing a name: which
const which = (step: Step) =>
    step.nth ? `the ${ordinal(Number(step.nth))} ` : '';

// " holding Shift", " with the right button" -- or nothing
function holding(step: Step) {
    const how = [
        step.keys?.trim() ? `holding ${step.keys.trim()}` : null,
        step.button === 'right' || step.button === 'middle'
            ? `with the ${step.button} button`
            : null,
        step.pointer === 'pen'
            ? 'with a pen'
            : step.pointer === 'touch'
              ? 'with a finger'
              : null,
    ].filter(Boolean);

    return how.length ? ` ${how.join(', ')}` : '';
}

const pixels = (by: string) => `${by.trim().replace(/\s*,\s*/, ', ')} px`;

function counted(points: string) {
    const n = points.match(/-?[\d.]+\s*,\s*-?[\d.]+/g)?.length ?? 0;

    return `${n} point${n === 1 ? '' : 's'}`;
}

/** A step in a few words, as a run and a caption say it (BrowserCheck::say). */
export function say(step: Step): string {
    switch (step.do) {
        case 'open':
            return `Open ${address(step.url)}`;
        case 'click':
            return `Click ${which(step)}"${step.target ?? ''}"`;
        case 'hover':
            return `Point at ${which(step)}"${step.target ?? ''}"`;
        case 'upload':
            return `Add "${step.text || 'a file'}" to "${step.target ?? ''}"`;
        case 'back':
            return 'Go back';
        case 'scroll':
            return step.target
                ? `Scroll to ${which(step)}"${step.target}"`
                : 'Scroll down';
        case 'gone':
            return `Expect not to see "${step.target ?? ''}"`;
        case 'address':
            return `Expect the address to have "${step.text ?? ''}"`;
        case 'type':
            return `Type "${step.text ?? ''}" into "${step.target ?? ''}"`;
        case 'paste':
            return `Paste "${step.text ?? ''}"${step.target ? ` into ${which(step)}"${step.target}"` : ''}`;
        case 'choose':
            return `Choose "${step.text ?? ''}" in "${step.target ?? ''}"`;
        case 'press':
            return `Press ${step.key ?? 'Enter'}`;
        case 'see':
            return `Expect to see ${which(step)}"${step.target ?? ''}"`;
        case 'down':
            return `${Number(step.clicks) === 2 ? 'Double-click and hold' : 'Press down on'} ${which(step)}"${step.target ?? ''}"${holding(step)}`;
        case 'move':
            if (step.motion === 'path') {
                return `Move along a path${step.target ? ` on "${step.target}"` : ''}`;
            }

            if (step.by?.trim()) {
                return `Move by ${pixels(step.by)}`;
            }

            if (!step.target) {
                return `Move through ${counted(step.points ?? '')}`;
            }

            return step.points?.trim()
                ? `Move across ${which(step)}"${step.target}"`
                : `Move to ${which(step)}"${step.target}"`;
        case 'up':
            return 'Let go';
        case 'drag': {
            const thing = `${which(step)}"${step.target ?? ''}"`;
            const how =
                step.motion === 'path'
                    ? `draw a path on ${thing}`
                    : step.onto?.trim()
                      ? `drag ${thing} onto "${step.onto.trim()}"`
                      : step.by?.trim()
                        ? `drag ${thing} by ${pixels(step.by)}`
                        : `draw across ${thing}`;

            return `${Number(step.clicks) === 2 ? 'Double-click and ' : ''}${how}${holding(step)}`.replace(
                /^./,
                (first) => first.toUpperCase(),
            );
        }
        case 'launch':
            return `Open the app "${step.text ?? ''}"`;
        case 'install':
            return `Install "${step.text || 'an app'}"`;
        case 'clear':
            return `Clear the data of "${step.text ?? ''}"`;
        case 'set':
            return setting(step.target ?? '', step.text ?? '');
        default:
            return 'Take a picture';
    }
}

/** A device's setting in words (BrowserCheck::setting). */
function setting(what: string, to: string): string {
    switch (what) {
        case 'airplane':
            return `Turn airplane mode ${to}`;
        case 'wifi':
            return `Turn Wi-Fi ${to}`;
        case 'touches':
            return `Turn showing taps ${to}`;
        case 'rotation':
            return to === 'auto'
                ? 'Let the screen turn by itself'
                : `Turn the screen to ${to}`;
        case 'width':
            return to === 'phone'
                ? "Make the screen a phone's width"
                : to === 'reset'
                  ? "Put the screen's width back"
                  : `Make the screen ${to} points wide`;
        default:
            return 'Set the device';
    }
}
