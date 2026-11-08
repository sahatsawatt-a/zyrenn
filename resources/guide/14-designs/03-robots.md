# Robots: joints, moves and physics

**Where to find it:** Menu > **3D** > **Designs** > open a design > **Robot**. Examples to try straight away: [Robots](/demo/robots).

A design can move like the robot it will become. Give it joints and sensors, then try it in physics before you print or wire anything: gravity pulls, wheels grip the floor, walls stop it, and a servo is only as strong as its rating.

## Make it move

Press **Robot**, then open **Make it move**:

1. Choose **Its base**: **Bolted down** for an arm, **Free to roll** for a car.
2. Press **Joint**, choose its kind and axis, and tick the parts it carries. A **Hinge** is a servo that turns between two angles, a **Slide** moves along its axis, and a **Wheel** is a DC motor that turns all the way round.
3. If a joint sits on another one (an elbow on a shoulder), choose that joint in **It rides on**.
4. Press **Sensor** to add a distance sensor (ultrasonic or IR), a line sensor that looks down, a touch switch or a light sensor.

Each one is written into the design's text, so you can fine-tune it under **Code**:

```
base: free
left: joint wheel y at 20, 48, 32.5 parts wheel_l
shoulder: joint hinge z at 0, 0, 42 from -90 to 90 parts tower, upper
sonar: sensor distance at 72, 0, 38 facing 1, 0, 0 to 400
```

To change a joint without its text, open **Change a joint** under **Joints** in the Robot view and pick it. Its ends, what moves it (a servo, a DC motor, or nothing: moved by hand), its torque and speed, and the part that moves it for real are filled in from its line. Change them and press **Keep**: the joint's own line is rewritten, and nothing else. The code view offers a robot line's words as you type them (`joint`, `hinge`, `servo`, `facing`…), and colours them as words.

Say which part moves each joint for real with `by`, naming a servo or motor from the Parts library: `elbow: joint hinge z at 90, 0, 81 parts link2 on shoulder by elbow_servo torque 1.8 speed 600`. One servo can move two joints, as a claw's closes both fingers. A joint you move by hand says `motor none`. A joint that does neither still moves on the screen, but nothing real would move it: the Robot view, the problems under the text, the bill of materials and MCP's get-design say so, in amber. **Moved by hand** in the Robot view marks such a joint.

A hinge's numbers are degrees. A wheel's speed runs from -1 (full back) to 1 (full ahead), and it rolls a robot forward (+x) when its axis is y. Add `torque 1.8` (kg·cm) or `speed 600` (degrees a second) to match the real motor. Without them, a hinge is an SG90 servo and a wheel is a yellow TT gear motor.

## Try it

- **Physics** runs it in a world: an open floor, a walled box, a line track or obstacles. **Pose** moves the joints only, with nothing to push against.
- Drag a joint's slider to set it. Beside the slider is where the joint actually is: a servo that is too weak won't get all the way there.
- Drive a car with **W A S D**, the arrow keys, or by holding the pad's buttons on a phone.
- **Sensors** shows each reading as it changes. A distance sensor's ray is drawn in red.
- **Start again** puts it back where it began.

## Move an arm by its tip

An arm can be posed by where its end is, not joint by joint. Open **Tip**:

- An arm with no tip offers **Add a tip where it ends**. It adds a line such as `hand: tip at 0, 0, 120 on wrist` to the text: the point, and the joint whose parts it is on.
- Type where the tip should go in **x**, **y** and **z** (the design's units) and press Enter, or drag the orange point in the view. The joints that carry the tip turn or slide to get it there, each within its limits. The panel says **There.** or, when it can't reach, how near it gets.
- **Key it** keys the pose in the move that is open, or starts a new move from it.
- In a program, the block **move [tip] to x y z** does the same. On an Arduino, a place given in numbers is worked out beforehand and sent as joint angles. A place worked out as the program runs can't be, and the sketch says so in a comment.
- With a tip and a gripper, **Program** offers **Pick up and stack, by its tip**: the pick-and-place example lifts the red block and sets it down on the blue one by tip places alone.

## Drive by hand

Open **Drive by hand** and press **Follow my hand**. The camera follows one hand, in this browser; nothing is sent anywhere.

- The tip follows your hand from where both were when the hand was first seen: right and left, up and down, and nearer the camera to reach further out.
- A pinch closes the gripper: joints named grip, claw or finger that don't carry the tip. Open your fingers to let go.
- **Record a move**, then **Keep it**: what the arm did is kept as a move, ready to play or to key further.

## Moves

A move is a set of keyframes for the joints. Press play to run it, and turn on **Loop** to repeat it. To make one, press **New move**, set the sliders, then press **Key all here**. Move the playhead and repeat. Pick a row to key just that joint. Drag a key along the timeline to retime it, or press Delete to remove it.
