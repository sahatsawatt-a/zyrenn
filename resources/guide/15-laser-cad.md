# Laser CAD

**Where to find it:** Menu > **Boards** > **Laser CAD**, then open a drawing or press **New drawing**.

Laser CAD is for drawing parts to cut on a laser: exact to the millimetre, on a sheet of the size and material you choose.

<video src="/images/guide/tour-laser-cad.webm" title="Show me: Start a drawing"></video>

![A new drawing: its sheet, Box and For the laser along the top, the drawing tools along the foot](/images/guide/laser-cad-sheet.png)

**New drawing** asks for the sheet first. Pick your cutter's size and the material, and press **Start drawing**:

![The A new drawing box: its name, sheet size, thickness and material](/images/guide/laser-cad-new.png)

## In short

- A drawing works like a board, with millimetres, a grid and snapping.
- Each line is set to cut, score or engrave.
- The **Box** maker makes finger-jointed boxes for you.
- Export to SVG or DXF for your cutter.

## An example

A small name tag on 3 mm plywood uses all three kinds of line:

| Part                          | Set to      | Result                   |
| ----------------------------- | ----------- | ------------------------ |
| Rounded rectangle, 60 × 25 mm | **Cut**     | The tag's outline        |
| Small circle, 4 mm            | **Cut**     | A hole for a key ring    |
| A name in text                | **Engrave** | Burned into the surface  |
| A line just inside the edge   | **Score**   | A thin decorative border |

## Start a drawing

1. Open **Laser CAD** and start **A new drawing**.
2. Under **The sheet**, choose its size and material, or **My own size**.
3. Draw with the board's shape tools. Everything snaps to the millimetre grid.
4. Type exact values for X, Y, width, height and **Turned, in degrees** in the panel.

The basics of drawing are the same as on a board. See [Shapes, sticky notes and text](/guide/boards/shapes-and-text).

## What the laser does

Pick a line, then choose **What the laser does**:

| Choice      | Meaning                              |
| ----------- | ------------------------------------ |
| **Cut**     | Goes right through                   |
| **Score**   | Marks a line without cutting through |
| **Engrave** | Burns in an area or words            |

Each has the colour laser software reads, and lines are drawn as hairlines on the board.

## Join and cut shapes

Select shapes to make one outline: join them, cut one out of the lowest, or keep only where they overlap. For leather, you can add stitch holes along an edge.

## Make a box

**Box** makes **A box with finger joints**:

1. Give the box's size, and use the sheet you've set.
2. Or choose **Round a board**, for a box around a common board or a KiCad file, with **Add the holes** for its screws and ports.
3. The panels are laid out on the sheet, and you can see the box built in 3D.

## Send it to the cutter

**For the laser** exports the drawing, **In millimetres, kerf allowed for**:

- **SVG:** hairline cuts, with a layer for each colour.
- **DXF:** a layer for each kind of line.

Kerf is the width of material the laser burns away. Set it for your machine and material, and test on scrap first, because it varies. Words are engraved as outlines, so you don't need the font on the cutter's computer.

## Make it 3D

An outline can become a 3D design as thick as the sheet, holes and all, in the material's colour. It opens in [Designs](/guide/designs).

## How long a job takes

**Sheet** also shows how far the laser cuts and scores on this drawing, and about how long that takes, once you give your machine's **Speed** and the number of **Passes**. Moves between shapes and engraving aren't counted, so a real job takes longer.
