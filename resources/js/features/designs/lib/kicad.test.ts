import { describe, expect, it } from 'vitest';
import { boardFromKicad, readExpressions } from './kicad';

// A small board as KiCad 8 writes one: a 50 × 30 outline, two M3 mounting
// holes, a plated pin that is not a screw hole, and a turned footprint
const PCB = `(kicad_pcb (version 20240108) (generator "pcbnew")
  (general (thickness 1.2) (legacy_teardrops no))
  (gr_rect (start 100 50) (end 150 80) (stroke (width 0.1) (type default)) (fill none) (layer "Edge.Cuts"))
  (gr_line (start 0 0) (end 500 500) (layer "F.SilkS"))
  (footprint "MountingHole:MountingHole_3.2mm_M3" (layer "F.Cu") (at 104 54)
    (pad "" np_thru_hole circle (at 0 0) (size 3.2 3.2) (drill 3.2) (layers "*.Cu" "*.Mask")))
  (footprint "MountingHole:MountingHole_3.2mm_M3_Pad" (layer "F.Cu") (at 146 76 90)
    (pad "1" thru_hole circle (at 0 0) (size 6 6) (drill 3.2) (layers "*.Cu")))
  (footprint "Connector_PinHeader_2.54mm:PinHeader_1x02" (layer "F.Cu") (at 125 65)
    (pad "1" thru_hole rect (at 0 0) (size 1.7 1.7) (drill 1) (layers "*.Cu")))
  (footprint "Turned" (layer "F.Cu") (at 130 60 90)
    (pad "" np_thru_hole circle (at 5 0) (size 2.5 2.5) (drill 2.5) (layers "*.Cu")))
)`;

describe('reading a KiCad board', () => {
    it('reads S-expressions, quoted words and all', () => {
        expect(readExpressions('(a "b c" (d 1 2))')).toEqual([
            ['a', 'b c', ['d', '1', '2']],
        ]);
    });

    it('takes the board’s size from its outline and its thickness', () => {
        const board = boardFromKicad(PCB, 'Sensor')!;

        expect(board).toMatchObject({
            name: 'Sensor',
            width: 50,
            depth: 30,
            thickness: 1.2,
            ports: [],
        });
    });

    it('finds the screw holes, up the page from its middle, and leaves pins alone', () => {
        const { holes } = boardFromKicad(PCB)!;

        expect(holes).toEqual([
            { x: -21, y: 11, diameter: 3.2 },
            { x: 21, y: -11, diameter: 3.2 },
            // Turned 90°: 5 along x becomes 5 up the page
            { x: 5, y: 10, diameter: 2.5 },
        ]);
    });

    it('is nothing without an outline', () => {
        expect(
            boardFromKicad('(kicad_pcb (general (thickness 1.6)))'),
        ).toBeNull();
        expect(boardFromKicad('not a board')).toBeNull();
    });
});
