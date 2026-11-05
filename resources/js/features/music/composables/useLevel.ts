import { ref, watch } from 'vue';

// How much of the studio shows, chosen by the person and kept on this
// device: "simple" -- the default -- the few controls a song needs and a
// guide through making one; "full" every setting, for those who know what
// they want; "studio" a screen of its own, to mix and check a song as well.

export type Level = 'simple' | 'full' | 'studio';

const KEY = 'zyrenn.music.level';

function kept(): Level {
    try {
        const kept = localStorage.getItem(KEY);

        return kept === 'full' || kept === 'studio' ? kept : 'simple';
    } catch {
        return 'simple';
    }
}

// One for the page: every part of the studio reads the same
const level = ref<Level>(kept());

watch(level, (now) => {
    try {
        localStorage.setItem(KEY, now);
    } catch {
        // Storage blocked: chosen again next time
    }
});

export function useLevel() {
    return level;
}
