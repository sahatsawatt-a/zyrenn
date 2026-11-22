// Furniture in 3D (#140): each piece of the plan's catalogue (floorplans/
// furniture.ts) made of a few plain shapes -- a bed's frame, mattress and
// pillows, a sofa's seat, back and arms, a table's top and legs -- built to
// the size its item has now, not the catalogue's, so a piece made longer on
// the plan is longer here. A piece is built in its own box: x across its
// width, z down its depth from its back (the box's top edge on the plan,
// where a bed's head and a sofa's back are), y up from the floor. Its shapes
// are merged by material, so a sofa is two or three meshes, not twenty.
//
// The pieces are drawn in their own files by kind: home3d, bathroom3d,
// office3d, storage3d, warehouse3d, grounds3d, outdoor3d; Parts (parts.ts)
// is what each draws into.
import { BoxGeometry } from 'three';
import type { Group } from 'three';
import { pieceOf } from '@/features/floorplans/furniture';
import {
    basin,
    bathtub,
    handDryer,
    mirror,
    shower,
    toilet,
    urinal,
    vanity,
} from './bathroom3d';
import {
    bollard,
    car,
    hedge,
    parkingBay,
    parkingLot,
    pylonSign,
    solarPanel,
    sunLounger,
    swimmingPool,
} from './grounds3d';
import {
    barCounter,
    barStool,
    bed,
    cabinet,
    coffeeTable,
    dining,
    dresser,
    fridge,
    shelves,
    sink,
    sofa,
    stove,
    table,
    treadmill,
    tvUnit,
    washer,
} from './home3d';
import type { HouseMaterials } from './materials';
import { metreUv } from './materials';
import {
    accessPillar,
    cameraPole,
    evCharger,
    bollardLight,
    canopy,
    cctvCamera,
    cladding,
    entrySteps,
    fence,
    lightLine,
    planter,
    ramp,
    slidingGate,
    swingGate,
    tree,
    wallLight,
    wallSign,
} from './outdoor3d';
import {
    cartonStack,
    kiosk,
    mobileRack,
    retailShelf,
    speedGate,
    stockRack,
} from './storage3d';
import {
    artwork,
    credenza,
    deskFrame,
    executiveChair,
    floorLamp,
    meetingTable,
    monitorDesk,
    receptionDesk,
    sideChair,
    tallPlant,
    taskChair,
    wallScreen,
    whiteboard,
    workstation,
} from './office3d';
import { Parts, STEEL } from './parts';
import type { Paint, Size } from './parts';
import {
    floorZone,
    forklift,
    goodsLift,
    lockerBank,
    serverRack,
} from './warehouse3d';

export { Parts } from './parts';

export function furnitureModel(
    id: string,
    size: Size,
    colour: string | undefined,
    m: HouseMaterials,
    name = id,
    /** What a sign says: its item's words. */
    words = '',
    /** A lift's floors, metres up it from its foot: a gate at each. */
    stops: number[] = [0],
): Group {
    const p = new Parts();
    const { w, d, h } = size;
    const paint: Paint = {
        colour: colour ?? pieceOf(id)?.colour ?? '#b8b0a4',
        m,
    };

    switch (id) {
        case 'sofa-3':
            sofa(p, size, paint, 3);
            break;
        case 'sofa-2':
            sofa(p, size, paint, 2);
            break;
        case 'armchair':
            sofa(p, size, paint, 1);
            break;
        case 'coffee-table':
            coffeeTable(p, size, paint);
            break;
        case 'tv-unit':
            tvUnit(p, size, paint);
            break;
        case 'bookshelf':
            shelves(p, size, paint);
            break;
        case 'rug':
            p.box(
                m.plain(paint.colour, { roughness: 1 }),
                0,
                w,
                0,
                Math.max(h, 0.008),
                0,
                d,
            );
            break;
        case 'plant':
            tallPlant(p, size, m, paint.colour);
            break;
        case 'bed-king':
        case 'bed-queen':
            bed(p, size, paint, 2);
            break;
        case 'bed-single':
            bed(p, size, paint, 1);
            break;
        case 'nightstand':
        case 'shoe-cabinet':
            cabinet(p, size, paint, id === 'nightstand' ? 1 : 2, null, false);
            break;
        case 'wardrobe':
            cabinet(
                p,
                size,
                paint,
                Math.max(2, Math.round(w / 0.5)),
                null,
                true,
            );
            break;
        case 'dresser':
            dresser(p, size, paint);
            break;
        case 'dining-4':
        case 'dining-6':
            dining(p, size, paint, id === 'dining-4' ? 2 : 3);
            break;
        case 'round-table':
            table(p, size, paint, true);
            break;
        case 'chair':
            sideChair(p, size, m, paint.colour);
            break;
        case 'counter':
            cabinet(
                p,
                size,
                paint,
                Math.max(1, Math.round(w / 0.6)),
                '#5d5a55',
            );
            break;
        case 'island':
            cabinet(
                p,
                size,
                paint,
                Math.max(1, Math.round(w / 0.6)),
                '#ece9e2',
            );
            break;
        case 'wall-cabinet':
            cabinet(
                p,
                size,
                paint,
                Math.max(1, Math.round(w / 0.5)),
                null,
                false,
            );
            break;
        case 'sink':
            sink(p, size, paint);
            break;
        case 'stove':
            stove(p, size, paint);
            break;
        case 'fridge':
            fridge(p, size, paint);
            break;
        case 'washer':
            washer(p, size, paint);
            break;
        case 'toilet':
            toilet(p, size, m);
            break;
        case 'basin':
            basin(p, size, m);
            break;
        case 'bathtub':
            bathtub(p, size, m);
            break;
        case 'shower':
            shower(p, size, m);
            break;
        case 'vanity':
            vanity(p, size, m, paint.colour);
            break;
        case 'mirror':
            mirror(p, size, m);
            break;
        case 'hand-dryer':
            handDryer(p, size, m);
            break;
        case 'entry-steps':
            entrySteps(p, size, m, paint.colour);
            break;
        case 'ramp':
            ramp(p, size, m, paint.colour);
            break;
        case 'retail-shelf':
            retailShelf(p, size, m);
            break;
        case 'stock-rack':
            stockRack(p, size, m);
            break;
        case 'mobile-rack':
            mobileRack(p, size, m);
            break;
        case 'carton-stack':
            cartonStack(p, size, m);
            break;
        case 'speed-gate':
            speedGate(p, size, m);
            break;
        case 'kiosk':
            kiosk(p, size, m);
            break;
        case 'cctv-camera':
            cctvCamera(p, size, m);
            break;
        case 'access-pillar':
            accessPillar(p, size, m);
            break;
        case 'ev-charger':
            evCharger(p, size, m);
            break;
        case 'camera-pole':
            cameraPole(p, size, m);
            break;
        case 'light-line':
            lightLine(p, size, m, paint.colour);
            break;
        case 'fence':
            fence(p, size, m, paint.colour);
            break;
        case 'sliding-gate':
            slidingGate(p, size, m, paint.colour);
            break;
        case 'swing-gate':
            swingGate(p, size, m, paint.colour);
            break;
        case 'desk':
            deskFrame(p, size, m, paint.colour);
            break;
        case 'workstation':
            workstation(p, size, m, paint.colour);
            break;
        case 'meeting-table':
            meetingTable(p, size, m, paint.colour);
            break;
        case 'credenza':
            credenza(p, size, m, paint.colour);
            break;
        case 'whiteboard':
            whiteboard(p, size, m);
            break;
        case 'wall-screen':
            wallScreen(p, size, m);
            break;
        // A shop's counter: a high front people lean on, coloured, and a
        // work top behind it at desk height
        case 'reception-desk':
            receptionDesk(p, size, m, paint.colour);
            break;
        case 'monitor-wall':
            monitorDesk(p, size, m, paint.colour);
            break;
        case 'locker-bank':
            lockerBank(p, size, paint);
            break;
        case 'filing-cabinet':
            cabinet(p, { w, d, h }, paint, 1, null, false);
            for (let k = 1; k < 4; k++) {
                p.box(
                    m.plain('#5c6166', STEEL),
                    w * 0.35,
                    w * 0.65,
                    (h * k) / 4 + 0.04,
                    (h * k) / 4 + 0.06,
                    d,
                    d + 0.02,
                );
            }
            break;
        case 'executive-chair':
            executiveChair(p, size, m, paint.colour);
            break;
        case 'floor-lamp':
            floorLamp(p, size, m);
            break;
        case 'artwork':
            artwork(p, size, m, words || name);
            break;
        case 'office-chair':
            taskChair(p, size, m, paint.colour);
            break;
        case 'car':
            car(p, size, paint);
            break;
        case 'bollard':
            bollard(p, size, paint);
            break;
        case 'tree':
            tree(p, size, m, paint.colour);
            break;
        case 'planter':
            planter(p, size, m, paint.colour);
            break;
        case 'wall-sign':
            wallSign(p, size, m, words);
            break;
        case 'cladding':
            cladding(p, size, m, paint.colour);
            break;
        case 'canopy':
            canopy(p, size, m);
            break;
        case 'wall-light':
            wallLight(p, size, m);
            break;
        case 'bollard-light':
            bollardLight(p, size, m);
            break;
        case 'parking-bay':
            parkingBay(p, size, paint);
            break;
        case 'floor-zone':
            floorZone(p, size, paint, words);
            break;
        case 'forklift':
            forklift(p, size, paint);
            break;
        case 'goods-lift':
            goodsLift(p, size, paint, stops);
            break;
        case 'paving':
            p.box(m.finish('polished'), 0, w, 0, Math.max(h, 0.02), 0, d);
            break;
        case 'lawn':
            p.box(m.grass(), 0, w, 0, Math.max(h, 0.02), 0, d);
            break;
        case 'hedge':
            hedge(p, size, paint);
            break;
        case 'parking-lot':
            parkingLot(p, size, paint);
            break;
        case 'sign':
            pylonSign(p, size, paint, words);
            break;
        // Cast in the walls' own concrete: a pile's column, showing inside
        // as a bump in the wall
        case 'concrete-column':
            p.add(
                metreUv(new BoxGeometry(w, Math.max(h, 0.01), d)),
                m.finish('concrete'),
                w / 2,
                Math.max(h, 0.01) / 2,
                d / 2,
            );
            break;
        case 'swimming-pool':
            swimmingPool(p, size, paint);
            break;
        case 'sun-lounger':
            sunLounger(p, size, paint);
            break;
        case 'bar-counter':
            barCounter(p, size, paint);
            break;
        case 'bar-stool':
            barStool(p, size, paint);
            break;
        case 'treadmill':
            treadmill(p, size, paint);
            break;
        case 'solar-panel':
            solarPanel(p, size, paint);
            break;
        case 'urinal':
            urinal(p, size, paint);
            break;
        case 'server-rack':
            serverRack(p, size, paint);
            break;
        default:
            p.box(m.plain(paint.colour), 0, w, 0, Math.max(h, 0.01), 0, d);
    }

    return p.group(name);
}
