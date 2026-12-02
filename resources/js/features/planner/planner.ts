// The content planner (#198): posts a project puts out on social media,
// planned on a calendar, each with a version for every platform it goes to
// -- checked against what that platform takes -- approved, scheduled, and
// published by a workflow. What each platform takes is in platforms.json,
// which the server reads too (App\Support\Planner\Platforms).
import RULES from './platforms.json';

export type Platform = keyof typeof RULES;

export type PostStatus =
    | 'draft'
    | 'approved'
    | 'scheduled'
    | 'publishing'
    | 'posted'
    | 'failed';

/** A picture or video in the project's Drive ("/drive/files/…"). */
export type Picture = { src: string; name: string };

export type Version = { on: boolean; text: string };

/** How one platform took it, as the workflow said (App\Support\Planner\Publishing). */
export type Result = {
    state: 'going' | 'posted' | 'failed';
    url?: string;
    error?: string;
    at: string;
};

export type Post = {
    ref_id: string;
    title: string;
    text: string;
    pictures: Picture[];
    versions: Record<Platform, Version>;
    at: string | null;
    status: PostStatus;
    results: Partial<Record<Platform, Result>>;
    updated_at: string | null;
};

/** The parts of a post the page sends when they change. */
export type PostChanges = Partial<
    Pick<Post, 'title' | 'text' | 'pictures' | 'at'> & {
        versions: Partial<Record<Platform, Partial<Version>>>;
    }
>;

// Each platform's own colour, for its dot on the calendar
const TONES: Record<Platform, string> = {
    facebook: 'bg-sky-600',
    instagram: 'bg-pink-500',
    threads: 'bg-neutral-700 dark:bg-neutral-300',
    linkedin: 'bg-blue-700',
};

export const PLATFORMS = Object.fromEntries(
    (Object.keys(RULES) as Platform[]).map((platform) => [
        platform,
        { ...RULES[platform], tone: TONES[platform] },
    ]),
) as Record<
    Platform,
    {
        label: string;
        most: number;
        picture: boolean;
        /** The most pictures it takes in one post. */
        pictures: number;
        tone: string;
    }
>;

export const ORDER = Object.keys(RULES) as Platform[];

/** The most pictures a post holds: as many as the platform that takes most. */
export const MOST_PICTURES = Math.max(
    ...Object.values(RULES).map((rules) => rules.pictures),
);

export const STATUSES: Record<PostStatus, { label: string; tone: string }> = {
    draft: { label: 'Draft', tone: 'bg-muted text-muted-foreground' },
    approved: {
        label: 'Approved',
        tone: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
    },
    scheduled: {
        label: 'Scheduled',
        tone: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
    },
    publishing: {
        label: 'Going out',
        tone: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
    },
    posted: {
        label: 'Posted',
        tone: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    },
    failed: {
        label: 'Failed',
        tone: 'bg-red-500/15 text-red-700 dark:text-red-300',
    },
};

/** Letters as the server counts them: by character, not by UTF-16 unit. */
export const lengthOf = (text: string) => Array.from(text).length;

/** What a platform posts: its own words, or the post's. */
export const wordsFor = (post: Post, platform: Platform) =>
    post.versions[platform].text || post.text;

// What stands in the way of a version going out, on its platform -- said as
// the server says it (Platforms::problems)
export function problemsOf(post: Post, platform: Platform): string[] {
    const version = post.versions[platform];
    const rules = PLATFORMS[platform];
    const text = wordsFor(post, platform);
    const problems: string[] = [];

    if (!version.on) {
        return problems;
    }

    if (lengthOf(text) > rules.most) {
        problems.push(
            `${lengthOf(text) - rules.most} letters too long: ${rules.label} takes ${rules.most.toLocaleString('en-US')}.`,
        );
    }

    // Several go together as one post -- a carousel -- up to the platform's most
    if (post.pictures.length > rules.pictures) {
        problems.push(
            `${rules.label} takes up to ${rules.pictures} pictures in one post, and this has ${post.pictures.length}.`,
        );
    }

    if (rules.picture && post.pictures.length === 0) {
        problems.push(`${rules.label} needs a picture or a video.`);
    }

    if (!text.trim() && post.pictures.length === 0) {
        problems.push('Nothing to post yet.');
    }

    return problems;
}

/** Its words can't change: on its way out, or out. */
export const out = (post: Post) =>
    post.status === 'publishing' || post.status === 'posted';

export const goingTo = (post: Post) =>
    ORDER.filter((platform) => post.versions[platform].on);

/** It may be approved, scheduled or published: it goes somewhere, and fits there. */
export const ready = (post: Post) =>
    goingTo(post).length > 0 &&
    goingTo(post).every((platform) => !problemsOf(post, platform).length);
