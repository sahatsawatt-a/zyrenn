<script setup lang="ts">
import type Konva from 'konva';
import { Shape, Text } from 'vue-konva';
import type { Item } from '../../model/items';
import { fontReady } from '../fonts';
import { DIRECTION, useItemLook } from '../itemLook';
import { arcFor } from '../curve';
import {
    drawCurved,
    drawRich,
    fontOf,
    labelBox,
    labelFontStyle,
    labelHeight,
    lineWidth,
    LINE_HEIGHT,
    shownText,
} from '../labels';
import { wordsPaint } from '../paint';

// The words written in a shape -- or, for a text item, the item itself:
// light Markdown laid out line by line, or plain words wrapped by Konva.
// Double-click any of them to type.
const props = defineProps<{
    item: Item;
    selected: boolean;
    editing: boolean;
}>();

const { ink, ruled } = useItemLook(props);

/** A rich label takes clicks anywhere in its box, not only on its letters. */
const labelHit = (context: Konva.Context, shape: Konva.Shape) => {
    context.beginPath();
    context.rect(0, 0, shape.width(), shape.height());
    context.closePath();
    context.fillStrokeShape(shape);
};

/**
 * The label's box, and how tall to draw it. A label with more words than
 * room is drawn at the height its words need, running out past the edge
 * where it can be seen, rather than losing its last lines without a sign.
 */
const label = (item: Item) => {
    const box = labelBox(item);

    return { ...box, height: Math.max(box.height, labelHeight(item)) };
};

/** The arc plain words bend along, in the label's box; none when straight (#208). */
const arcOf = (item: Item) => {
    if (item.rich || !item.curve) {
        return null;
    }

    const box = labelBox(item);

    return arcFor(
        item.curve,
        lineWidth(item),
        item.fontSize,
        box.width,
        box.height,
    );
};
</script>

<template>
    <!-- Rich: headings, bullets and bold words, laid out line by line.
         Words in a handwritten font wait for it: measured in a stand-in,
         they would stay wrapped as that was -->
    <Shape
        v-if="item.rich && fontReady(item.fontFamily)"
        :config="{
            name: 'rich-label',
            ...label(item),
            sceneFunc: drawRich(item, ink, ruled),
            hitFunc: labelHit,
            fill: ink,
            listening: item.kind === 'text',
            opacity: editing ? 0 : 1,
        }"
    />
    <!-- Words bent along an arc: one line, a letter at a time -->
    <Shape
        v-else-if="fontReady(item.fontFamily) && arcOf(item)"
        :config="{
            name: 'curved-label',
            ...labelBox(item),
            sceneFunc: drawCurved(item, ink),
            hitFunc: labelHit,
            fill: ink,
            listening: item.kind === 'text',
            opacity: editing ? 0 : 1,
        }"
    />
    <Text
        v-else-if="fontReady(item.fontFamily)"
        :config="{
            direction: DIRECTION,
            text: shownText(item),
            ...label(item),
            fontSize: item.fontSize,
            fontFamily: fontOf(item),
            fontStyle: labelFontStyle(item),
            lineHeight: LINE_HEIGHT,
            letterSpacing: item.letterSpacing ?? 0,
            // Words that fade across the label: to a second colour, or
            // through several at an angle
            ...wordsPaint(
                item,
                ink,
                labelBox(item).width,
                labelBox(item).height,
            ),
            align: item.align,
            verticalAlign: item.verticalAlign,
            // A text item has no shape behind it, so its label is the only
            // thing that can be clicked; on other shapes the box is the hit
            // area and the label stays out of it.
            listening: item.kind === 'text',
            opacity: editing ? 0 : 1,
        }"
    />
</template>
