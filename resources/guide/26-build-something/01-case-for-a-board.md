# Build a case for a board

You'll make a 3D-printable case for an ESP32 board, with a hole for its USB port.

**You need:** nothing to start with. A 3D printer if you want to hold the result.

## What you'll build

A two-piece case, a base and a lid, using sizes like these:

| Size          | Example    | Why                                |
| ------------- | ---------- | ---------------------------------- |
| Board         | 55 × 28 mm | Measure your own, as boards vary   |
| Wall          | 2 mm       | Strong enough to handle            |
| Room round it | 1 mm       | So the board drops in              |
| Room above    | 12 mm      | Clears the tallest part            |
| Outside       | 61 × 34 mm | Board + room + wall, on both sides |

## Make the case

<video src="/images/guide/tour-case.webm" title="Show me: Make a case for a board"></video>

![The A case for a board box: the board, Holes for, the Wall and Room sliders, and Make the case](/images/guide/designs-case-dialog.png)

1. Open **Designs** in the menu, and press **A case for a board** at the top of the list. Don't open a design first, because the button is on the list.
2. Under **Board**, pick the ESP32. If yours isn't listed, choose **My own size** and type its measurements.
3. Set **Wall** to 2 mm. Thin walls break, and thick ones waste time.
4. Set **Room round it** to about 1 mm, so the board drops in easily.
5. Set **Room above** to clear the tallest part on the board.
6. Under **Holes for**, tick the USB port.
7. Make the case.

It opens as a normal design, so you can change everything.

## Check it fits

![The case it makes: its parts in a list, a slider for each size, and the base and lid in the preview](/images/guide/designs-case.png)

1. Use **Look from** and check each side.
2. In the parts list, hide the lid to look inside.
3. Check the USB hole lines up with the port.

## Change it

Say you want it taller:

1. Open **Sizes**.
2. Change the height.
3. Watch every part that uses it follow.

That's why named sizes are worth using. Try adding a hole for a cable: in the **Add** row, press the cylinder icon, set it as a hole in the panel on the right, and drag it through the wall.

## Print it

1. Choose **To print now** to open it in your slicer, or **For a slicer** to save a file.
2. Print the base and lid with their flat sides down.
3. Test-fit before printing several, as printers vary.

## Next

- See [What every control does](/guide/designs/every-control) to learn the rest.
- Read [Tips for good parts](/guide/designs/tips).
- Lay the same case out for a laser with **Box** in [Laser CAD](/guide/laser-cad).
