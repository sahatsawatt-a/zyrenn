import type { DriveFile } from '@/lib/drive';

// A spreadsheet as the server reads it (Support/Spreadsheet/Workbook)

/** A cell: what it shows, and when they apply its type, value, formula, link, note and look. */
export type Cell = {
    v: string;
    // n number, d date, b true/false, e error; text has none
    t?: 'n' | 'd' | 'b' | 'e';
    n?: number;
    f?: string;
    l?: string;
    c?: string;
    s?: number;
};

/** A look cells share: an index into the book's `styles`. */
export type Look = {
    b?: true;
    i?: true;
    u?: true;
    x?: true;
    c?: string;
    bg?: string;
    h?: 'left' | 'center' | 'right' | 'justify';
    w?: true;
    pt?: number;
    bdt?: true;
    bdb?: true;
    bdl?: true;
    bdr?: true;
};

export type Picture = {
    // Its number on the sheet, as edits name it
    n: number;
    at: string;
    x: number;
    y: number;
    w: number;
    h: number;
    name: string;
    file?: string;
    // One that grows with its cells: the cell its bottom right is in
    to?: string;
    x2?: number;
    y2?: number;
};

/** A sheet as the book lists it, without its cells. */
export type SheetAbout = {
    name: string;
    hidden: boolean;
    range: string | null;
    rows: number;
    cols: number;
    cut: boolean;
    freeze: { rows: number; cols: number } | null;
};

/** Some rows of a sheet, and what goes with them. */
export type SheetRows = SheetAbout & {
    // The file's version these rows were read from
    version: string;
    from: number;
    to: number;
    grid: (Cell | null)[][];
    merges: string[];
    width: number;
    height: number;
    widths: Record<string, number>;
    heights: Record<string, number>;
    hidden_rows: number[];
    hidden_cols: number[];
    pictures: Picture[];
};

export type Book = {
    version: string;
    sheets: SheetAbout[];
    styles: Look[];
    converted: boolean;
    file: DriveFile;
    editable: boolean;
    writable: boolean;
    kept_original?: boolean;
    moved_to?: DriveFile | null;
};

/** One edit, as SheetEdits takes it (MCP's edit-spreadsheet sends the same). */
export type Edit =
    | {
          op: 'set';
          sheet: number;
          cell: string;
          value: string | number | boolean | null;
      }
    | {
          op: 'set';
          sheet: number;
          cell: string;
          values: (string | number | null)[][];
      }
    | {
          op: 'clear';
          sheet: number;
          range: string;
          contents?: boolean;
          formats?: boolean;
      }
    | { op: 'merge_cells'; sheet: number; range: string }
    | { op: 'unmerge_cells'; sheet: number; range: string }
    | {
          op: 'insert_rows' | 'delete_rows';
          sheet: number;
          at: number;
          count?: number;
      }
    | {
          op: 'insert_cols' | 'delete_cols';
          sheet: number;
          at: string;
          count?: number;
      }
    | { op: 'add_sheet'; name: string; at?: number }
    | { op: 'rename_sheet'; sheet: number; name: string }
    | { op: 'delete_sheet'; sheet: number }
    | { op: 'link'; sheet: number; cell: string; url: string }
    | {
          op: 'style';
          sheet: number;
          range: string;
          bold?: boolean;
          italic?: boolean;
          underline?: boolean;
          strikethrough?: boolean;
          size?: number;
          color?: string | null;
          fill?: string | null;
          align?: 'left' | 'center' | 'right' | '';
          wrap?: boolean;
          format?: string;
          border?:
              | 'all'
              | 'outline'
              | 'bottom'
              | 'top'
              | 'top_bottom'
              | 'none';
          border_color?: string | null;
      }
    | {
          op: 'width';
          sheet: number;
          at: string;
          count?: number;
          px: number | null;
      }
    | {
          op: 'height';
          sheet: number;
          at: number;
          count?: number;
          px: number | null;
      }
    | {
          op: 'picture';
          sheet: number;
          n: number;
          at?: string;
          x?: number;
          y?: number;
          w?: number;
          h?: number;
          to?: string;
          x2?: number;
          y2?: number;
          remove?: boolean;
      }
    | { op: 'add_picture'; sheet: number; file: string; at: string };
