// A robot's program as blocks (#153), kept with its design: the blocks as
// Blockly saves them, and the Uno's pins its sketch drives, as the person
// changed them. Read here without Blockly: the compiler, the runner and the
// Arduino writer all work on this plain data, so only the editor loads it.

/** A block as Blockly's JSON keeps it: the parts of it this app reads. */
export type BlockState = {
    type: string;
    id?: string;
    x?: number;
    y?: number;
    fields?: Record<string, unknown>;
    inputs?: Record<string, { block?: BlockState; shadow?: BlockState }>;
    next?: { block?: BlockState; shadow?: BlockState };
    extraState?: Record<string, unknown> | string;
    /** Turned off in the editor: older Blockly said enabled, newer why not. */
    enabled?: boolean;
    disabledReasons?: string[];
};

/** A workspace as Blockly's serialization.workspaces.save gives it. */
export type Workspace = {
    blocks?: { languageVersion?: number; blocks?: BlockState[] };
    variables?: { name: string; id: string; type?: string }[];
    [more: string]: unknown;
};

/** An Uno's pins, by joint or sensor, by what each wire is for: "7", "A0". */
export type Pins = Record<string, Record<string, string>>;

export type Program = {
    blocks: Workspace;
    pins?: Pins;
};

export const emptyProgram = (): Program => ({ blocks: {} });

/** How many blocks it has, its shadows not counted. */
export function blockCount(workspace: Workspace | null | undefined): number {
    const count = (block: BlockState | undefined): number =>
        block
            ? 1 +
              Object.values(block.inputs ?? {}).reduce(
                  (sum, input) => sum + count(input.block),
                  0,
              ) +
              count(block.next?.block)
            : 0;

    return (workspace?.blocks?.blocks ?? []).reduce(
        (sum, block) => sum + count(block),
        0,
    );
}
