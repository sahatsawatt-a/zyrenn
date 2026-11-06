# Designs

**Where to find it:** Menu > **3D** > **Designs**, then open one or press **New design**.

Designs are 3D parts made from sizes: cases, mounts, brackets and anything else you want to print. A design is built from named parts, each added or cut away as a hole, and everything updates as you change a number.

<video src="/images/guide/tour-designs.webm" title="Show me: Start a design"></video>

<video src="/images/guide/tour-case.webm" title="Show me: Make a case for a board"></video>

![A design: the Add row, Parts and Sizes on the left, the preview in the middle, the picked part on the right](/images/guide/designs-builder.png)

## In short

- Start from **New design**, or **A case for a board** at the top of the Designs list.
- Add shapes, then move and size them by hand or by typing numbers.
- A part can be a solid or a hole.
- Export for printing as STL or 3MF, or open it straight in a slicer.

| To learn about            | Read                                                                |
| ------------------------- | ------------------------------------------------------------------- |
| Which button does what    | [What every control does](/guide/designs/every-control)             |
| Habits that save reprints | [Tips for good parts](/guide/designs/tips)                          |
| A full example            | [Build a case for a board](/guide/build-something/case-for-a-board) |

## Make a design

1. Open **Designs** in the menu and start a new one.
2. Give it a **Title**.
3. In the **Add** row at the top left, click a shape icon. Hover over an icon to see its name. A new design already has one part, called `body`.
4. Click the part on the preview, or in the **Parts** list, to choose it.
5. Use the handles on the preview to move, turn and size it, or type in the panel on the right.

Your parts are listed in order. From the list you can move, rename, hide, copy or remove each one.

## Numbers and formulas

- Every number is a stepper. Use its buttons or the arrow keys, drag its label, or type a value.
- **Sizes**, on the left under **Parts**, are named values such as `wall` or `width`. A part can use them in a formula, so changing one size updates everything that depends on it.
- Measurements can be in mm, cm or m.

Editing a part by hand keeps any formula it uses where it can.

## Holes

Make a part a hole to cut it out of the solids around it. That's how you make screw holes, cable slots and hollow cases. A **Ghost** shows a part for reference without it becoming part of the design.

## Repeat and mirror

- **Repeat** makes a row of copies, using **Copies** and **Every** for the spacing.
- **Wrap round the middle** arranges copies in a circle.
- **Mirror** flips a copy to the other side.

## A case for a board

On the **Designs** list, not inside a design, **A case for a board** builds an enclosure around a board such as an ESP32, Uno, Nano, Pico or Raspberry Pi 4, around **My own size**, or from a KiCad board file.

1. Pick the board.
2. Set the **Wall**, **Room round it** and **Room above**.
3. Choose **Holes for** the ports you need.
4. Keep it as a normal design, then change anything you like.

## Look at it from every side

**Look from** jumps to the front, back, left, right, top, bottom or a 3D view, or shows 4 sides or every side at once. Drag to turn it by hand. Check a design from several sides before printing, since a problem on the back won't show from the front.

## Print it

The strip under the preview shows the design's size, volume and print weight. Press **Export**, the purple button at the top left, and choose:

- **For a slicer:** export as STL or 3MF, in millimetres, to your Drive or as a download.
- **To print now:** open it directly in OrcaSlicer or Bambu Studio, through a link that lasts half an hour.

## Other ways in

- **Code** shows a design as text, one part a line, which you can edit directly.
- **From OpenSCAD**, at the top of the **Designs** list, reads an OpenSCAD design.
- **Use another design whole**, the last icon in the **Add** row, places one of your designs inside this one.
- A cut outline from [Laser CAD](/guide/laser-cad) can be made into a 3D design.
