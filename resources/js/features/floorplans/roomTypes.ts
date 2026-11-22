// Room types (#187): a room on a floor plan kept to put on any plan again --
// its walls cut to it, its doors and windows, what stands in it, its name,
// floor, ceiling and use -- as one of one's own things made on a board
// (board_shapes, kind "room"; the user's own on every plan, a project's on
// its plans). Each room put down from one is tagged with it (`plan.type`):
// a copy (follow false) is on its own from then on; one following its type
// is put down again whenever the type is updated, from the type's new
// revision, where it stands now and turned as it is. Walls a room is put
// against are shared, not doubled (merge.ts). The server does the putting
// down again for the plans other than the one the type was updated from
// (App\Support\FloorPlan\RoomTypes); both agree on the shared cases in
// tests/fixtures/room-type-placements.json.
//
// A type's items are kept with their top left (of the walls' centre lines)
// at 0,0, on no storey, with ids of their own (w1, o1, p1…).
//
// Its parts: roomTypeModel (a type and its tag), roomTypeMake (a room made a
// type), roomTypeTurn (flipped, turned, laid out), roomTypePlace (put down,
// and put down again), roomTypeChanges (changed by hand since).
export { tagOf, middleOf } from './roomTypeModel';
export type {
    Turn,
    RoomTypeTag,
    TypeItem,
    RoomType,
    Placed,
} from './roomTypeModel';
export { roomTypeOf } from './roomTypeMake';
export {
    turnedSize,
    transformItems,
    untransformItems,
    laidOut,
} from './roomTypeTurn';
export {
    placeRoomType,
    placedRooms,
    whereNow,
    replaced,
} from './roomTypePlace';
export type { Replaced } from './roomTypePlace';
export { changedHere, shapeOf } from './roomTypeChanges';
