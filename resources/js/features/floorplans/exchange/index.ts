// A floor plan's ways in and out, each in the format its trade uses: IFC4 for
// BIM (Revit, ArchiCAD, any IFC viewer), DXF for CAD, Sweet Home 3D for home
// design, and a sheet to print (SVG at true scale, which prints as PDF).

/** What an importer gives back: the board's settings it found, and the items, each with a fresh id. */
export type { Imported } from './common';

/** The plan as an IFC4 STEP file (ISO 16739-1 in ISO 10303-21), stable GlobalIds from `options.salt`. */
export { exportIfc } from './ifc';
export type { IfcOptions } from './ifc';

/** An IFC4 or IFC2x3 file read in: storeys, walls, doors, windows, rooms, stairs, furniture, plus a count of each. */
export { importIfc } from './ifcRead';
export type { IfcSummary } from './ifcRead';

/** One storey as an R12 DXF in millimetres on the AIA / NCS layers. */
export { exportDxf } from './dxf';
export type { DxfOptions } from './dxf';

/** Any DXF read in as shapes to trace over (board units, with layers), and walls found from paired lines. */
export { importDxf } from './dxfUnderlay';
export type { DxfUnderlay, UnderlayShape } from './dxfUnderlay';

/** The plan as a Sweet Home 3D home: the .sh3d zip's bytes. */
export { exportSh3d } from './sh3d';

/** A Sweet Home 3D home read in: a .sh3d's bytes, or a Home.xml's text. */
export { importSh3d } from './sh3d';

/** One storey as a printable sheet: SVG sized in millimetres, at a standard scale, with title block. */
export { planSheet } from './svg';
export type { Paper, SheetOptions } from './svg';

/** The line every drawn plan carries. */
export { DISCLAIMER } from './plan2d';
