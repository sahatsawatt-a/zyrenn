// The words the plan's panels offer for each choice: how a door opens, what
// a room is used as, what a floor or a wall is finished in, the roof.
import type {
    CeilingKind,
    DoorStyle,
    FenceStyle,
    Finish,
    GateStyle,
    RoofFinish,
    RoofKind,
    RoomUse,
    WindowStyle,
} from '../model';

export const DOOR_STYLES: { value: DoorStyle; label: string }[] = [
    { value: 'single', label: 'Swing' },
    { value: 'double', label: 'Double swing' },
    { value: 'sliding', label: 'Sliding' },
    { value: 'double-sliding', label: 'Double sliding' },
    { value: 'folding', label: 'Folding' },
    { value: 'roller', label: 'Roller shutter' },
    { value: 'opening', label: 'Opening, no door' },
];

/** A fence's make, and a gate's way of opening. */
export const FENCE_STYLES: { value: FenceStyle; label: string }[] = [
    { value: 'mesh', label: 'Steel mesh' },
    { value: 'palisade', label: 'Palisade' },
    { value: 'hedge', label: 'Hedge' },
];

export const GATE_STYLES: { value: GateStyle; label: string }[] = [
    { value: 'sliding', label: 'Sliding, motorised' },
    { value: 'swing', label: 'Two leaves, swing' },
];

export const WINDOW_STYLES: { value: WindowStyle; label: string }[] = [
    { value: 'sliding', label: 'Sliding' },
    { value: 'casement', label: 'Casement' },
    { value: 'double-casement', label: 'Double casement' },
    { value: 'awning', label: 'Awning' },
    { value: 'fixed', label: 'Fixed' },
];

export const CEILINGS: { value: CeilingKind; label: string }[] = [
    { value: 'board', label: 'Plasterboard' },
    { value: 'tiles', label: 'Ceiling tiles, LED panels' },
    { value: 'mesh', label: 'Steel mesh' },
    { value: 'concrete', label: 'Concrete slab' },
];

export const ROOM_USES: { value: RoomUse; label: string }[] = [
    { value: 'living', label: 'Living room' },
    { value: 'bedroom', label: 'Bedroom' },
    { value: 'kitchen', label: 'Kitchen' },
    { value: 'dining', label: 'Dining room' },
    { value: 'bathroom', label: 'Bathroom' },
    { value: 'toilet', label: 'Toilet' },
    { value: 'hall', label: 'Hall' },
    { value: 'office', label: 'Office' },
    { value: 'laundry', label: 'Laundry' },
    { value: 'storage', label: 'Storage' },
    { value: 'garage', label: 'Garage' },
    { value: 'balcony', label: 'Balcony' },
    { value: 'other', label: 'Other' },
];

export const FINISHES: { value: Finish; label: string }[] = [
    { value: 'tile', label: 'Tile' },
    { value: 'wood', label: 'Wood' },
    { value: 'vinyl', label: 'Vinyl' },
    { value: 'marble', label: 'Marble' },
    { value: 'stone', label: 'Stone' },
    { value: 'concrete', label: 'Concrete' },
    { value: 'carpet', label: 'Carpet' },
    { value: 'paint', label: 'Paint' },
    { value: 'plaster', label: 'Plaster' },
    { value: 'brick', label: 'Brick' },
    { value: 'metal', label: 'Metal sheet' },
    { value: 'panel', label: 'Metal panel' },
    { value: 'polished', label: 'Polished concrete' },
    { value: 'carpet-tile', label: 'Carpet tiles' },
];

export const WALL_FINISHES = FINISHES.filter((one) =>
    [
        'paint',
        'plaster',
        'brick',
        'concrete',
        'wood',
        'tile',
        'stone',
        'metal',
    ].includes(one.value),
);

export const ROOFS: { value: RoofKind; label: string }[] = [
    { value: 'hip', label: 'Hip' },
    { value: 'gable', label: 'Gable' },
    { value: 'shed', label: 'Shed (one slope)' },
    { value: 'arch', label: 'Curved (barrel)' },
    { value: 'flat', label: 'Flat' },
    { value: 'none', label: 'None' },
];

export const ROOF_FINISHES: { value: RoofFinish; label: string }[] = [
    { value: 'tile', label: 'Tiles' },
    { value: 'metal', label: 'Metal sheet' },
    { value: 'shingle', label: 'Shingles' },
    { value: 'concrete', label: 'Concrete' },
];
