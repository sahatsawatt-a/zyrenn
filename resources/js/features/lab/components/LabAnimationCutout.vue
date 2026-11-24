<script setup lang="ts">
import { ref } from 'vue';
import {
    H,
    INK,
    JACKET,
    JACKET_DARK,
    SHIRT,
    SHOES,
    SKIN,
    SKIN_DARK,
    TROUSERS,
    W,
} from '../animation/figure';

// The Lab animation's 2D cut-out: each part turns at its joint, taking the
// parts below with it, with faint frames either side (onion skin). Drawn as
// an SVG, which a video of it is made from (svg).

defineProps<{
    /** A track's value, at the playhead or at `when`. */
    value: (key: string, when?: number) => number;
    at: number;
    /** The faint frames' moments. */
    ghosts: number[];
    mouthOf: (when: number) => string;
}>();

const svg = ref<SVGSVGElement | null>(null);

const turn = (degrees: number, x: number, y: number) =>
    `rotate(${degrees} ${x} ${y})`;

defineExpose({ svg });
</script>

<template>
    <svg
        ref="svg"
        :viewBox="`0 0 ${W} ${H}`"
        class="block w-full"
        data-test="lab-anim-2d"
        xmlns="http://www.w3.org/2000/svg"
    >
        <defs>
            <linearGradient id="anim-wall" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stop-color="#eef0f3" />
                <stop offset="1" stop-color="#dfe3e9" />
            </linearGradient>
        </defs>
        <rect :width="W" :height="H" fill="url(#anim-wall)" />

        <!-- Far: windows, moving a quarter as fast as the floor -->
        <g :transform="`translate(${-value('camera') * 0.25} 0)`">
            <g
                v-for="n in 6"
                :key="n"
                :transform="`translate(${n * 150 - 260} 46)`"
            >
                <rect width="92" height="150" rx="3" fill="#d3dae3" />
                <rect
                    x="6"
                    y="6"
                    width="80"
                    height="138"
                    rx="2"
                    fill="#e9eef4"
                />
                <path
                    d="M 46 6 V 144 M 6 75 H 86"
                    stroke="#d3dae3"
                    stroke-width="3"
                />
            </g>
        </g>

        <!-- Near: the floor, a desk and a plant, moving with the camera -->
        <g :transform="`translate(${-value('camera')} 0)`">
            <rect x="-500" y="318" width="1640" height="60" fill="#c9cfd8" />
            <rect x="-500" y="318" width="1640" height="3" fill="#b9c0cb" />
            <g transform="translate(470 248)">
                <rect width="150" height="8" rx="2" fill="#8a6f5a" />
                <rect x="10" y="8" width="6" height="62" fill="#6f5a49" />
                <rect x="134" y="8" width="6" height="62" fill="#6f5a49" />
                <rect
                    x="20"
                    y="-34"
                    width="54"
                    height="34"
                    rx="2"
                    fill="#2b3240"
                />
                <rect x="42" y="0" width="10" height="4" fill="#2b3240" />
            </g>
            <g transform="translate(-190 250)">
                <path d="M 12 68 L 6 30 L 34 30 L 28 68 Z" fill="#7b8794" />
                <path
                    d="M 20 30 C 0 0 -6 -20 4 -36 M 20 30 C 24 -6 34 -26 46 -34 M 20 30 C 14 4 22 -14 18 -44"
                    stroke="#5f7a62"
                    stroke-width="7"
                    fill="none"
                    stroke-linecap="round"
                />
            </g>

            <!-- A soft shadow under the feet -->
            <ellipse
                :cx="320 + value('x')"
                cy="318"
                rx="46"
                ry="5"
                fill="#1c212c"
                opacity="0.12"
            />

            <g
                v-for="(when, n) in [...ghosts, at]"
                :key="n"
                :opacity="when === at ? 1 : 0.2"
                :transform="`translate(${320 + value('x', when)} 0)`"
            >
                <!-- Legs: hip, then knee -->
                <g
                    v-for="side in ['L', 'R']"
                    :key="side"
                    :transform="
                        turn(
                            -value(`leg${side}`, when),
                            side === 'L' ? -9 : 9,
                            196,
                        )
                    "
                >
                    <path
                        :d="`M ${side === 'L' ? -19 : -1} 194 h 20 l -2 60 h -16 z`"
                        :fill="side === 'L' ? '#262d3d' : TROUSERS"
                    />
                    <g
                        :transform="
                            turn(
                                value(`knee${side}`, when),
                                side === 'L' ? -9 : 9,
                                252,
                            )
                        "
                    >
                        <path
                            :d="`M ${side === 'L' ? -17 : 1} 250 h 16 l -1 58 h -14 z`"
                            :fill="side === 'L' ? '#262d3d' : TROUSERS"
                        />
                        <path
                            :d="`M ${side === 'L' ? -19 : -1} 306 h 18 q 14 0 14 9 v 3 h -32 z`"
                            :fill="SHOES"
                        />
                    </g>
                </g>

                <!-- The body leans from the hips, taking all above with it -->
                <g :transform="turn(value('lean', when), 0, 196)">
                    <!-- Far arm, behind the body -->
                    <g :transform="turn(-value('armL', when), -20, 120)">
                        <path
                            d="M -27 116 h 13 l -1 56 h -11 z"
                            :fill="JACKET_DARK"
                        />
                        <g :transform="turn(-value('elbowL', when), -20, 170)">
                            <path
                                d="M -25 168 h 10 l -1 46 h -8 z"
                                :fill="JACKET_DARK"
                            />
                            <ellipse
                                cx="-20"
                                cy="219"
                                rx="6"
                                ry="8"
                                :fill="SKIN_DARK"
                            />
                        </g>
                    </g>
                    <!-- Jacket, shirt and collar -->
                    <path
                        d="M -26 112 Q 0 104 26 112 L 24 198 Q 0 202 -24 198 Z"
                        :fill="JACKET"
                    />
                    <path d="M -8 108 L 0 140 L 8 108 Z" :fill="SHIRT" />
                    <path
                        d="M 0 140 L 0 196"
                        stroke="#2f394d"
                        stroke-width="2"
                    />
                    <rect
                        x="-7"
                        y="96"
                        width="14"
                        height="14"
                        rx="4"
                        :fill="SKIN_DARK"
                    />
                    <!-- Near arm, in front -->
                    <g :transform="turn(-value('armR', when), 20, 120)">
                        <path
                            d="M 14 116 h 13 l -1 56 h -11 z"
                            :fill="JACKET"
                        />
                        <g :transform="turn(-value('elbowR', when), 20, 170)">
                            <path
                                d="M 15 168 h 10 l -1 46 h -8 z"
                                :fill="JACKET"
                            />
                            <ellipse
                                cx="20"
                                cy="219"
                                rx="6"
                                ry="8"
                                :fill="SKIN"
                            />
                        </g>
                    </g>
                    <!-- The head turns at the neck; its eyes and mouth are drawings swapped in -->
                    <g :transform="turn(value('head', when), 0, 100)">
                        <ellipse cx="0" cy="76" rx="21" ry="25" :fill="SKIN" />
                        <path
                            d="M -22 74 C -24 46 22 44 22 70 C 16 58 -2 56 -14 62 Z"
                            fill="#2a2522"
                        />
                        <path
                            d="M -13 70 h 8 M 5 70 h 8"
                            :stroke="INK"
                            stroke-width="1.6"
                            stroke-linecap="round"
                        />
                        <template v-if="value('eyes', when) >= 0.5">
                            <circle cx="-9" cy="78" r="2.2" :fill="INK" />
                            <circle cx="9" cy="78" r="2.2" :fill="INK" />
                        </template>
                        <path
                            v-else
                            d="M -12 78 h 6 M 6 78 h 6"
                            :stroke="INK"
                            stroke-width="1.6"
                            stroke-linecap="round"
                        />
                        <path
                            d="M 0 80 l -2 7 h 3"
                            fill="none"
                            :stroke="SKIN_DARK"
                            stroke-width="1.4"
                            stroke-linecap="round"
                        />
                        <g
                            :data-mouth="
                                when === at ? mouthOf(when) : undefined
                            "
                        >
                            <path
                                v-if="mouthOf(when) === 'closed'"
                                d="M -5 92 q 5 2 10 0"
                                fill="none"
                                stroke="#7a3b35"
                                stroke-width="1.6"
                                stroke-linecap="round"
                            />
                            <ellipse
                                v-else-if="mouthOf(when) === 'small'"
                                cx="0"
                                cy="92.5"
                                rx="3.5"
                                ry="2"
                                fill="#6b2f2a"
                            />
                            <ellipse
                                v-else-if="mouthOf(when) === 'open'"
                                cx="0"
                                cy="93"
                                rx="5"
                                ry="3.6"
                                fill="#6b2f2a"
                            />
                            <ellipse
                                v-else
                                cx="0"
                                cy="93.5"
                                rx="6.5"
                                ry="5"
                                fill="#6b2f2a"
                            />
                        </g>
                    </g>
                </g>
            </g>
        </g>
    </svg>
</template>
