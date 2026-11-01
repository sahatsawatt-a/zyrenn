// A connector: which faces it leaves by, the path it takes between them, and
// the caps drawn on each end. Each part is a file of its own here; this is
// what the rest of the app imports. How a board's lines are routed together
// is ../routing.
export type { Ends, SidesById } from './ends';
export {
    attachmentsOf,
    endsOf,
    heldFor,
    pinFor,
    sidesById,
    sidesOf,
} from './ends';
export { elbowPath, simplified, STUB } from './elbow';
export { connectorPoints, pathBetween } from './paths';
export {
    isJumper,
    isWire,
    JUMPER_COLOURS,
    JUMPER_STUB,
    jumperLook,
    looksLikeJumper,
    onRealPart,
} from './jumpers';
export type { HeadPart } from './heads';
export { dashFor, headParts, headRoom, headsOf, trimmedPoints } from './heads';
export { isSwept, LABEL_HEIGHT, labelWidth, midpointOf } from './labels';
export { connectorHops, hopRadius, hopsOnTop } from './hops';
export type { ConnectorLook } from './types';
export { CONNECTOR_TYPES, connectorTypeOf, HEAD_TYPES } from './types';
