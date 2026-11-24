<script setup lang="ts">
// Why the video player shows nothing: the browser can't play the file at
// all, or plays only its sound -- an iPhone's HEVC video in a browser
// without HEVC -- with the file to download and play elsewhere.

defineProps<{
    problem: 'error' | 'no-picture';
    // A copy that plays everywhere is still being made of it
    making?: boolean;
    src: string;
}>();

const hevcPlays = () =>
    !!document
        .createElement('video')
        .canPlayType('video/mp4; codecs="hvc1.1.6.L93.B0"');
</script>

<template>
    <div
        class="pointer-events-none absolute inset-x-0 top-0 bottom-14 flex flex-col items-center justify-center gap-1 px-6 text-center text-sm"
        data-test="vp-problem"
    >
        <p class="font-medium">
            {{
                problem === 'error'
                    ? 'This video can’t be played in this browser'
                    : 'This browser can’t show this video’s picture'
            }}
        </p>
        <p class="text-xs text-white/70">
            <template v-if="making"
                >A copy that plays here is being made. Open it again in a little
                while.</template
            >
            <template v-else-if="!hevcPlays()"
                >It may be HEVC (H.265), as iPhones record. Safari or a phone
                plays it, or download it.</template
            >
            <template v-else>Download it to play it elsewhere.</template>
        </p>
        <a
            :href="src"
            download
            class="pointer-events-auto mt-2 rounded-md bg-white/15 px-3 py-1.5 text-xs font-medium hover:bg-white/25"
            data-test="vp-download"
            >Download</a
        >
    </div>
</template>
