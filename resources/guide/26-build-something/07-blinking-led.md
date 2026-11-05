# Build a blinking LED

You'll wire an LED to an Arduino Uno and program it, with no parts to buy or burn out. It's the classic first circuit.

## What you'll build

This is the circuit as a diagram, drawn live. The power comes from the Uno's pin, through the resistor and the LED, and back to ground:

```circuit
V1: 5V
R1: 220
D1: led red
V1 -- R1 -- D1 -- V1
```

And this is what pin 13 will do: on for half a second, then off for half a second.

```timing
title: Pin 13
LED: 1100110011
```

## Wire it

![The Breadboard and Uno start: the board, the breadboard, and Run and Build at the bottom left](/images/guide/circuits-uno.png)

1. Open **Circuits**, press **New circuit**, pick **Breadboard and Uno** and press **Start wiring**. The Uno and a half breadboard are already there.
2. In the bar along the foot, press the second button, which holds the parts. Add an LED and a resistor.
3. Click the resistor and choose 220 Ω from its list of values.
4. With **Wire**, connect pin 13 to the resistor.
5. Connect the resistor to the LED's long leg, its anode.
6. Connect the LED's short leg to GND.

The resistor limits the current. Without it, a real LED or pin could be damaged, so try removing it and see what the bench says.

## Program it

Write this sketch for the Uno:

```
void setup() {
  pinMode(13, OUTPUT);
}

void loop() {
  digitalWrite(13, HIGH);
  delay(500);
  digitalWrite(13, LOW);
  delay(500);
}
```

Run it, and the LED blinks. If it doesn't, check that the LED isn't in backwards, which is the most common cause.

## Change it

- Change both `delay` values, and see how the blink changes.
- Add a second LED on another pin.
- Add a button, and only blink while it's pressed.

## Build the real one

**Build** gives you the wiring as steps for a real bench, lighting each one up as you go.

## Next

- See [Circuits](/guide/circuits).
- Show it in a lesson. See [Build a course lesson](/guide/build-something/course-lesson).
