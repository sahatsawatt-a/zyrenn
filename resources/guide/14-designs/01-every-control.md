# What every control does

**Where to find it:** Menu > **3D** > **Designs** > open a design. Parts and sizes are on the left, the 3D preview is in the middle, and the part you pick is on the right.

Designs have a lot of controls, so here they all are, by where they sit on the screen.

## Adding things

These sit in the **Add** row at the top left, as small icons. Hover over one to see its name.

| Control                      | Where                                           | What it does                               |
| ---------------------------- | ----------------------------------------------- | ------------------------------------------ |
| Shape icons                  | **Add** row                                     | Adds that shape as a new part              |
| **Use another design whole** | Last icon in the **Add** row                    | Places one of your designs inside this one |
| **Code**                     | Under the **Add** row                           | Shows the design as text, one part a line  |
| **A case for a board**       | Top of the **Designs** list, outside any design | Builds an enclosure for you                |
| **From OpenSCAD**            | Top of the **Designs** list, outside any design | Reads an OpenSCAD design                   |

## The parts list

**Where:** on the left, under **Parts**.

Each row is one part, built in order. From a row you can pick, rename, hide, copy, move or remove it.

Hiding a part is a good way to see inside a case. A hidden part isn't removed, so remember to show it again before printing.

## The part you've picked

**Where:** the panel on the right, once you pick a part on the preview or in the list.

| Control                         | What it does                              | Tip                                 |
| ------------------------------- | ----------------------------------------- | ----------------------------------- |
| **Part name**                   | What the part is called                   | Good names make formulas readable   |
| Position and size fields        | Where it is and how big                   | Type a formula, such as `width + 2` |
| **Colour** / **Its own colour** | How it looks on screen                    | Doesn't affect the print            |
| **Copy** / **A copy beside it** | Makes another of this part                | Then change what differs            |
| **Ghost**                       | Shows it for reference, not in the result | Show a board inside its case        |
| **Take it away**                | Removes the part                          | Ctrl+Z brings it back               |

A part can also be set as a hole, so it cuts away from the solids around it.

## Repeat and mirror

**Where:** in the right-hand panel, with a part picked.

| Control                     | What it does                      |
| --------------------------- | --------------------------------- |
| **Repeat**                  | Makes a row of copies             |
| **Copies**                  | How many                          |
| **Every**                   | How far apart                     |
| **Along**                   | Which direction the row goes      |
| **Wrap round the middle**   | Arranges copies in a circle       |
| **Mirror**                  | Flips a copy across the middle    |
| **No more copies this way** | Stops repeating in that direction |

## Numbers

Every number works the same way: use its buttons or the arrow keys, drag its label, or type. A field also takes a formula.

**Sizes**, on the left under **Parts**, holds the named values for the whole design. Put anything you might change there, like wall thickness or board width, and use the name in your parts. Then one change updates everything.

**Moves and sizes snap to**, in the tools above the preview, sets the step when dragging handles. Choose 1 mm for precise work, or switch **Snap** off for free movement.

## Looking at it

**Where:** the tools above the preview. **Holes** shows or hides the cut-outs, and **Preview** pauses building while you make several changes.

| Control                       | What it does                                                  |
| ----------------------------- | ------------------------------------------------------------- |
| **Look from**                 | Jumps to the front, back, left, right, top, bottom or 3D view |
| **Look at it from the start** | Resets the view. Double-clicking does the same                |
| **Look**                      | Shows 4 sides, or every side at once                          |
| Drag on the preview           | Turns it by hand                                              |

## Finishing

**Where:** **Export**, the purple button at the top of the left side. Undo and redo are above the preview.

| Control             | What it does                                       |
| ------------------- | -------------------------------------------------- |
| **For a slicer**    | Exports STL or 3MF, to your Drive or as a download |
| **To print now**    | Opens it in OrcaSlicer or Bambu Studio             |
| **Undo** / **Redo** | Ctrl+Z and Ctrl+Shift+Z                            |

**Something is wrong in it** appears when a formula or part can't be built, and it says what's wrong.

## Out to other 3D tools

**Export** also has **OBJ** and **GLB**, for renderers, games and other 3D tools. OBJ is in millimetres. GLB is in metres with Y up, as that format is defined, so it arrives at its true size. Neither carries a part's colours yet; GLB comes out in one grey.
