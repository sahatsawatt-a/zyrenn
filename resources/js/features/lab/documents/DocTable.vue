<script setup lang="ts">
import { computed } from 'vue';

// A table a method wrote as HTML, shown as a table: read with the browser's
// own parser into an inert document, and only its cells' words and spans
// put on the page -- never the HTML itself
const props = defineProps<{ html: string }>();

type Cell = { text: string; head: boolean; rowspan: number; colspan: number };

const rows = computed<Cell[][]>(() => {
    const doc = new DOMParser().parseFromString(props.html, 'text/html');

    return [...doc.querySelectorAll('tr')].map((tr) =>
        [...tr.querySelectorAll('th, td')].map((cell) => ({
            text: (cell.textContent ?? '').trim(),
            head: cell.tagName === 'TH',
            rowspan: Number(cell.getAttribute('rowspan')) || 1,
            colspan: Number(cell.getAttribute('colspan')) || 1,
        })),
    );
});

const caption = computed(
    () =>
        new DOMParser()
            .parseFromString(props.html, 'text/html')
            .querySelector('caption')
            ?.textContent?.trim() ?? '',
);
</script>

<template>
    <div class="overflow-x-auto">
        <table class="w-full border-collapse text-xs">
            <caption
                v-if="caption"
                class="text-muted-foreground pb-1 text-left"
            >
                {{
                    caption
                }}
            </caption>
            <tbody>
                <tr v-for="(row, i) in rows" :key="i">
                    <component
                        :is="cell.head ? 'th' : 'td'"
                        v-for="(cell, j) in row"
                        :key="j"
                        :rowspan="cell.rowspan"
                        :colspan="cell.colspan"
                        class="border-border border px-1.5 py-1 text-left align-top"
                        :class="cell.head ? 'bg-muted font-medium' : ''"
                        >{{ cell.text }}</component
                    >
                </tr>
            </tbody>
        </table>
    </div>
</template>
