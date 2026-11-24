import { computed, ref } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import {
    applyFit,
    choruses,
    groupsOf,
    partPlace,
    placeOf,
    planFit,
    spansOf,
    writeLyrics,
} from '../lib/lyrics';
import type { LyricGroup } from '../lib/lyrics';
import type { Lyric, SongContent } from '../lib/song';
import { secondsAt } from '../lib/tempo';
import type { StudioPlan } from './useStudio';

// The words to sing fitted to the song (LyricsDialog's Fit): each part to a
// section, planned in one press and changed by hand, said in plain words,
// then listened to and the line being sung moved earlier or later by ear.
export function useLyricsFit(dialog: {
    content: () => SongContent;
    studio: StudioPlan;
    lines: ComputedRef<Lyric[]>;
    keepLines: (now: Lyric[]) => void;
    keep: () => void;
    tab: Ref<'write' | 'fit' | 'place'>;
    text: Ref<string>;
    // The line being sung while it plays, and a line moved to a place
    singing: () => number;
    moveLine: (at: number, t: number) => void;
}) {
    const {
        content,
        studio,
        lines,
        keepLines,
        keep,
        tab,
        text,
        singing,
        moveLine,
    } = dialog;

    const spans = computed(() =>
        spansOf(content().sections ?? [], content().bars),
    );
    /** The lines as they came, the plan changed against them and applied again. */
    const fitting = ref<{
        lines: Lyric[];
        groups: LyricGroup[];
        plan: number[];
    } | null>(null);

    /** What is there now, its parts read: a plan from where each line already is. */
    function startFit() {
        const lines = content().lyrics.map((line) => ({ ...line }));
        const groups = groupsOf(lines);
        const inSpan = (group: LyricGroup) => {
            const t = lines[group.from].t;

            return t === null
                ? -1
                : spans.value.findIndex(
                      (span) =>
                          t >= (span.bar - 1) * content().beats &&
                          t < span.toBar * content().beats,
                  );
        };

        fitting.value = { lines, groups, plan: groups.map(inSpan) };
    }

    const applyPlan = () => {
        if (fitting.value) {
            keepLines(
                applyFit(
                    fitting.value.lines,
                    fitting.value.groups,
                    fitting.value.plan,
                    spans.value,
                    content().beats,
                ),
            );
        }
    };

    /** One press: what is written, each part in the section it most likely is. */
    const fitToSong = () => {
        keep();
        tab.value = 'fit';
        text.value = writeLyrics(content().lyrics);
        const lines = content().lyrics.map((line) => ({ ...line }));
        const groups = groupsOf(lines);
        const plan = planFit(groups, spans.value);
        const next = applyFit(
            lines,
            groups,
            plan,
            spans.value,
            content().beats,
        );
        // Places already there, some set by ear: asked before they go
        const moving = lines.filter(
            (line, at) => line.t !== null && line.t !== next[at].t,
        ).length;
        const go = () => {
            fitting.value = { lines, groups, plan };
            applyPlan();
            heardLast.value = -1;
            moved.value = '';
            refitting.value = null;
        };

        if (moving) {
            refitting.value = { moving, go };
        } else {
            go();
        }
    };

    /** A fit waiting on a yes, because it would move lines already placed. */
    const refitting = ref<{ moving: number; go: () => void } | null>(null);

    const NO_SECTION = '-1';

    const changePlan = (group: number, section: string) => {
        if (fitting.value) {
            fitting.value.plan[group] = Number(section);
            applyPlan();
        }
    };

    /** A part's own bars and how long its lines get, to see if they fit. */
    const planNote = (group: number) => {
        const plan = fitting.value;
        const place =
            plan &&
            partPlace(
                plan.lines,
                plan.groups,
                plan.plan,
                spans.value,
                content().beats,
                group,
            );

        if (!plan || !place) {
            return { text: 'Won’t show while playing', warn: '' };
        }

        const start = (place.fromBar - 1) * content().beats;
        const seconds =
            secondsAt(content(), start + place.slot) -
            secondsAt(content(), start);

        return {
            text:
                place.fromBar === place.toBar
                    ? `Bar ${place.fromBar} · about ${seconds.toFixed(1)} s a line`
                    : `Bars ${place.fromBar}–${place.toBar} · about ${seconds.toFixed(1)} s a line`,
            warn: seconds < 2.5 ? 'tight' : seconds > 12 ? 'very long' : '',
        };
    };

    const unsung = computed(() =>
        spans.value
            .filter((_, at) => !fitting.value?.plan.includes(at))
            .map((span) => span.name),
    );

    /** A chorus with no words is most likely a part in the wrong place. */
    const emptyChoruses = computed(() => choruses(unsung.value));
    const noSections = computed(() => !content().sections?.length);

    /** What is being sung, listened to: nudged by ear, not by numbers. */
    const heardLast = ref(-1);
    const nowAt = computed(() =>
        singing() >= 0 ? singing() : heardLast.value,
    );
    const moved = ref('');

    const listen = () => {
        const first = lines.value.find((line) => line.t !== null);

        if (first) {
            moved.value = '';
            // A bar early, to hear the first line come in
            void studio.play(Math.max(0, (first.t ?? 0) - content().beats));
        }
    };

    const earlierLater = (by: number) => {
        const at = nowAt.value;

        if (at >= 0 && lines.value[at]?.t !== null) {
            const line = lines.value[at];
            moveLine(at, (line.t ?? 0) + by);
            const t = lines.value.find((one) => one.text === line.text)?.t ?? 0;
            moved.value = `Moved ${by < 0 ? 'earlier' : 'later'}, to bar ${placeOf(t, content().beats).replace('.', ', beat ')}`;
            startFit();
        }
    };

    return {
        spans,
        fitting,
        startFit,
        fitToSong,
        refitting,
        NO_SECTION,
        changePlan,
        planNote,
        unsung,
        emptyChoruses,
        noSections,
        heardLast,
        nowAt,
        moved,
        listen,
        earlierLater,
    };
}
