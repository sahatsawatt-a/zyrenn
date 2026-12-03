/** Something in an editor's menu: done, not to be done just now, or more of them; '-' is a line between. */
export type EditorMenuItem =
    | '-'
    | {
          label: string;
          /** Its keys, as they are said. */
          keys?: string;
          run?: () => unknown;
          off?: boolean;
          items?: EditorMenuItem[];
          test?: string;
      };

export type EditorMenu = { label: string; items: EditorMenuItem[] };
