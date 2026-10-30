import {
    Amphora,
    Box,
    Circle,
    Cone,
    Cylinder,
    LineSquiggle,
    Package,
    Pentagon,
    Spline,
    Type,
} from '@lucide/vue';
import type { Component } from 'vue';
import type { BasicShape, ShapeName } from '../lang/parse';

// The shapes a part can be, as the builder offers them: in the palette, the
// parts list and the tools over the preview.
export const SHAPE_PALETTE: {
    kind: BasicShape;
    label: string;
    icon: Component;
}[] = [
    { kind: 'box', label: 'Box', icon: Box },
    { kind: 'cylinder', label: 'Cylinder', icon: Cylinder },
    { kind: 'cone', label: 'Cone', icon: Cone },
    { kind: 'sphere', label: 'Sphere', icon: Circle },
    { kind: 'prism', label: 'Prism', icon: Pentagon },
    { kind: 'revolve', label: 'Revolve', icon: Amphora },
    { kind: 'tube', label: 'Tube', icon: Spline },
    { kind: 'coil', label: 'Coil', icon: LineSquiggle },
    { kind: 'text', label: 'Text', icon: Type },
];

export const SHAPE_ICONS = {
    ...Object.fromEntries(
        SHAPE_PALETTE.map((shape) => [shape.kind, shape.icon]),
    ),
    // Another design, used whole
    component: Package,
} as Record<ShapeName, Component>;
