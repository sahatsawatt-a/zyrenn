# Circuits

**Where to find it:** Menu > **Boards** > **Circuits**, then open a circuit or press **New circuit**.

Circuits is a workbench for electronics: an Arduino Uno, breadboards, batteries and parts drawn as they really look, wired with jumpers and actually run. Try an idea here before touching real parts.

<video src="/images/guide/tour-circuits.webm" title="Show me: Start a circuit"></video>

![A new circuit with an Arduino Uno beside a half breadboard, and its Run and Build panel at the bottom left](/images/guide/circuits-uno.png)

**New circuit** asks what to start with. Pick one, and press **Start wiring**:

![The A new circuit box: Empty, Breadboard and Uno, Breadboard, and From a diagram](/images/guide/circuits-new.png)

## In short

- Start **A new circuit**, then add parts and wire them.
- Run it: LEDs light up, motors turn, and the bench warns you about mistakes such as a short circuit.
- Program the Uno with an Arduino sketch.
- A diagram can become a breadboard, and a breadboard can become a diagram.

## Build one

1. Open **Circuits**, press **New circuit**, pick what it starts with and press **Start wiring**.
2. In the bar along the foot, press the second button, which holds the parts. Pick one and place it on the breadboard.
3. Use **Wire**, the button after it, to join holes with jumpers.
4. Click a part to change its value. Resistors, LED colours and pots are picked from the values they really come in.

Parts stay at their true size, and turn only by quarter turns. The toolbar shows only what a circuit uses. A switch brings back the full set of board tools.

## Run it

The bench works out what the circuit does. Set pins by hand, press buttons, and turn knobs. It warns you about problems such as a shorted battery. Pointing at a wire lights up everything joined to it.

## Program the Uno

Write a sketch for the Uno, then run it on the bench. It's compiled for real and runs on an emulated Uno, so `digitalWrite` and `analogRead` do what they would on the real board. It's a good way to test code before you've built anything.

## From a diagram, and back

- **Diagram to breadboard:** a schematic drawn on a board, or **The circuit, as text**, is built on a breadboard the way a person would wire it.
- **Breadboard to diagram:** a breadboard can be read back as its diagram.

The circuit's text is written in a code editor here, as it is in a board's **Circuit from text** and in the wiring guide's box to check against. As you type, it offers what fits where you are:

- after a part's name and its colon (`D1: `), what the part can be: `led`, `resistor`, `npn` and the rest;
- after a part's name and a dot (`D1.`), that part's own pins (`a`, `k`);
- at a wire's end, the parts and nets already written.

A line that can't be read is marked. **Start from an example…**, above the box, puts in one of the examples to change.

See [Circuits on a board](/guide/boards/circuits) and [Circuits in a note](/guide/notes/circuits).

## Build the real thing

**Build** turns the circuit into steps for wiring it on a real bench, lighting up each step, and checks them against its diagram. Pick a part to see it in 3D at its real size.

## In a lesson

Show a circuit in a note, so a reader can run it right there. See [Notes](/guide/notes).

:::callout ⚠️
The bench is a good guide but not a guarantee. Check your wiring and the part's datasheet before powering a real circuit, especially with motors or anything above low voltage.
:::

## Check it in SPICE

In the circuit's panel of parts and wires, **Copy as SPICE** copies a netlist for LTspice or ngspice. Resistors, capacitors, inductors, sources, diodes, LEDs and transistors are written out. The LED and transistor models are general ones, so swap in your datasheet's for real numbers. Anything SPICE needs more for, such as a chip, is named in a comment at the top rather than guessed at.
