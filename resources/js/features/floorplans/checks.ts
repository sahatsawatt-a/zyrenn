// A plan looked over for what usually goes wrong (#140), by rules of thumb
// from Thailand's building rules (Ministerial Regulation 55 of B.E. 2543 and
// those after it, as commonly summarised): a bedroom of 8 m² at least and
// 2.5 m across, a corridor of 1 m, a habitable room 2.6 m high, windows and
// doors to the outside of a tenth of a room's floor, a stair's risers no
// taller than 20 cm and treads no shallower than 22 cm, 80 cm wide. These
// are hints for planning, not a check against the law: the app says so.
import type { RoomShape } from './geometry';
import { inside } from './geometry';
import type { Furniture, Opening, PlanSettings, Stair, Wall } from './model';
import { clampAt, leftOf, pointAlong } from './model';
import { risersFor } from './drawing';

export type Finding = {
    /** The piece it is about, to pick it. */
    id: string | null;
    level: 'warn' | 'note';
    text: string;
};

const SQ = 100 * 100;

/** What takes people from the ground up to a raised floor's door. */
const UP_TO_A_DOOR = new Set(['entry-steps', 'ramp']);

/** A piece's box corners on the board, turned about its top-left as Konva turns it. */
const cornersOfBox = (item: Furniture) => {
    const r = ((item.rotation || 0) * Math.PI) / 180;
    const along = { x: Math.cos(r), y: Math.sin(r) };
    const across = { x: -Math.sin(r), y: Math.cos(r) };
    const at = (u: number, v: number) => ({
        x: item.x + along.x * u + across.x * v,
        y: item.y + along.y * u + across.y * v,
    });

    return [
        at(0, 0),
        at(item.width, 0),
        at(item.width, item.height),
        at(0, item.height),
    ];
};

/** How narrow a room is: the smaller side of its box, near enough for most rooms. */
const narrowSide = (room: RoomShape): number => {
    const xs = room.outline.map((p) => p.x);
    const ys = room.outline.map((p) => p.y);

    return Math.min(
        Math.max(...xs) - Math.min(...xs),
        Math.max(...ys) - Math.min(...ys),
    );
};

/** The doors and windows in a room's walls that open to the outside, and their area. */
function outsideOpenings(
    room: RoomShape,
    walls: Map<string, Wall>,
    openings: Opening[],
): number {
    let area = 0;

    for (const opening of openings) {
        const wall = walls.get(opening.plan.wall);

        if (!wall?.plan.exterior) {
            continue;
        }

        const middle = pointAlong(
            wall.plan,
            clampAt(wall.plan, opening.plan.width, opening.plan.at),
        );
        const n = leftOf(wall.plan);
        const reach = wall.plan.thickness / 2 + 5;
        const touches =
            inside(
                { x: middle.x + n.x * reach, y: middle.y + n.y * reach },
                room.outline,
            ) ||
            inside(
                { x: middle.x - n.x * reach, y: middle.y - n.y * reach },
                room.outline,
            );

        if (touches) {
            area += opening.plan.width * opening.plan.height;
        }
    }

    return area;
}

const HABITABLE = new Set([
    'living',
    'bedroom',
    'kitchen',
    'dining',
    'office',
    'other',
]);

export function checkStorey(
    settings: PlanSettings,
    storeyId: string,
    rooms: RoomShape[],
    walls: Map<string, Wall>,
    openings: Opening[],
    stairs: Stair[],
    furniture: Furniture[] = [],
): Finding[] {
    const findings: Finding[] = [];
    const storey = settings.storeys.find((one) => one.id === storeyId);

    for (const room of rooms) {
        const label = room.room;
        const name = label?.text || 'A room';
        const use = label?.plan.use ?? 'other';
        const m2 = room.area / SQ;

        if (use === 'bedroom') {
            if (m2 < 8) {
                findings.push({
                    id: label?.id ?? null,
                    level: 'warn',
                    text: `${name} is ${m2.toFixed(1)} m²: a bedroom is usually 8 m² at least.`,
                });
            }

            if (narrowSide(room) < 250) {
                findings.push({
                    id: label?.id ?? null,
                    level: 'warn',
                    text: `${name} is ${(narrowSide(room) / 100).toFixed(2)} m across: a bedroom is usually 2.5 m across at least.`,
                });
            }
        }

        if (use === 'hall' && narrowSide(room) < 100) {
            findings.push({
                id: label?.id ?? null,
                level: 'warn',
                text: `${name} is ${(narrowSide(room) / 100).toFixed(2)} m wide: a corridor is usually 1 m wide at least.`,
            });
        }

        if (HABITABLE.has(use) && label) {
            const ceiling = label.plan.ceiling ?? storey?.height ?? 280;
            // The floor above is about 15 cm thick, under a ceiling not set lower
            const clear = label.plan.ceiling ?? ceiling - 15;

            if (clear < 260) {
                findings.push({
                    id: label.id,
                    level: 'warn',
                    text: `${name}'s ceiling is ${(clear / 100).toFixed(2)} m: a room lived in is usually 2.6 m high at least.`,
                });
            }

            const opened = outsideOpenings(room, walls, openings);

            if (opened < room.area * 0.1) {
                findings.push({
                    id: label.id,
                    level: 'note',
                    text: `${name} has ${(opened / SQ).toFixed(1)} m² of windows and doors to the outside: a tenth of its floor (${(m2 / 10).toFixed(1)} m²) is usual for light and air.`,
                });
            }
        }
    }

    // A floor raised off the ground: a door out needs steps or a ramp in
    // front of it, on the lowest storey
    const lowest = Math.min(...settings.storeys.map((one) => one.elevation));

    if (settings.raised > 20 && (storey?.elevation ?? 0) <= lowest) {
        const ups = furniture
            .filter((one) => UP_TO_A_DOOR.has(one.plan.piece))
            .map(cornersOfBox);
        const out = openings.find((opening) => {
            const wall = walls.get(opening.plan.wall);

            if (
                opening.kind !== 'door' ||
                opening.plan.sill !== 0 ||
                !wall?.plan.exterior
            ) {
                return false;
            }

            const middle = pointAlong(
                wall.plan,
                clampAt(wall.plan, opening.plan.width, opening.plan.at),
            );
            const n = leftOf(wall.plan);
            const reach = wall.plan.thickness / 2 + 30;
            const met = [reach, -reach].some((by) =>
                ups.some((box) =>
                    inside(
                        { x: middle.x + n.x * by, y: middle.y + n.y * by },
                        box,
                    ),
                ),
            );

            return !met;
        });

        if (out) {
            findings.push({
                id: out.id,
                level: 'warn',
                text: `The floor is ${Math.round(settings.raised)} cm above the ground: a door out needs steps or a ramp outside (put "Steps up to a door" or "Ramp up to a door" in front of it; a ramp of 1 in 8 or gentler, 1 in 12 for a wheelchair).`,
            });
        }
    }

    for (const stair of stairs) {
        const here = storey?.height ?? 280;
        const risers = risersFor(here, stair.plan.risers);
        const riser = here / risers;
        const tread = stair.width / Math.max(1, risers - 1);

        if (riser > 20) {
            findings.push({
                id: stair.id,
                level: 'warn',
                text: `The stair's risers are ${riser.toFixed(1)} cm: 20 cm is the most usually allowed.`,
            });
        }

        if (tread < 22) {
            findings.push({
                id: stair.id,
                level: 'warn',
                text: `The stair's treads are ${tread.toFixed(1)} cm deep: 22 cm is the least usually allowed; make it longer.`,
            });
        }

        if (stair.height < 80) {
            findings.push({
                id: stair.id,
                level: 'warn',
                text: `The stair is ${stair.height.toFixed(0)} cm wide: 80 cm is the least usually allowed.`,
            });
        }
    }

    return findings;
}
