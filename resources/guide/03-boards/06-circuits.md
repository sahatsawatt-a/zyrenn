# Circuits on a board

**Where to find it:** Menu > Boards > open a board > **Shapes** in the bar along the foot > **Electrical**. Once a part is on the board, **Circuit** appears in the bar along the top, and **Values** too when the circuit has a power source.

Click **Shapes**, in the middle of the bar along the foot of the board, then click **Electrical** in its list (it starts folded). It holds parts with pins: resistors, capacitors, LEDs, transistors, switches, op-amps, logic gates, and boards and sensors such as an ESP32 or a DHT22, each with its pins named.

## Wires

Draw a connector from one pin to another and it becomes a wire. The connector button is to the right of **Shapes** in the bar along the foot. Each part is numbered as it is put down: R1, R2, C1. **R** turns a selected part, as does **Turn a quarter turn** in the row of small icons at the top of the panel on the right.

## Lay one out from text

**From text…**, on the same row as **Electrical** in the **Shapes** list, at its right (it shows once **Electrical** is open), opens a window that takes a circuit written the way a note's **/circuit** block is, and lays it out on the board:

```markdown
V1: 9V
R1: 330
D1: led red
V1 -- R1 -- D1 -- V1
```

See Notes, then Circuits, for everything the text can say.

## The Circuit panel

**Circuit**, in the bar along the top of the board, opens a window. It shows once there is a circuit part on the board. The window has tabs: **Parts** lists the parts and their values, and **Nets** lists what each wire joins. Problems it finds, such as anything left unconnected, are listed at the top. The buttons at the foot of the window: **Copy as text** gives the circuit in the note's form; **Copy parts (CSV)** gives a parts list for a spreadsheet.

**Values**, a button in the bar along the top of the board (it also shows as a tab in the **Circuit** window), works the circuit out and writes each wire's voltage and each part's current beside it. It only appears when the circuit has something to drive it, such as a battery or a power source. Click it again to hide the numbers.

## Live logic

A logic circuit on a board runs. With the Select tool picked, click a switch to flip it, or a clock to start it ticking, and the wires and lamps show what follows. A switch that is on feeds the circuit a 1.
