// Robots to start from: written as any design is, so what they show is how
// to write one's own. Offered when a new design is made, and used by the
// tests of the physics. The last four (#154) do a job: pick a block up and
// set it down, walk, balance, sort.

export type Sample = {
    key: string;
    title: string;
    about: string;
    source: string;
};

export const SAMPLES: Sample[] = [
    {
        key: 'arm',
        title: 'Robot arm',
        about: 'Two servos on a base: a shoulder that turns, an elbow that lifts',
        source: `// A two-servo arm: an MG996R in the base turns the shoulder, an SG90 at the top of the upper arm lifts the elbow. Try the sliders, or play "wave"
base: fixed
let reach = 80 from 50 to 120
foot: cylinder 70, 12 color #334155
shoulder_servo: component system:mg996r at 10.35, 0, 3
shoulder_horn: component system:mg996r_horn at 0, 0, 42
upper: box 14, 14, reach at 0, 0, 42 color #f59e0b
elbow_servo: component system:sg90 at 5.2, -36, 42 + reach turn -90, 0, 0
fore: box 10, 10, 60 at 0, 0, 42 + reach color #fbbf24
claw: box 18, 6, 12 at 0, 0, 102 + reach color #ef4444
shoulder: joint hinge z at 0, 0, 42 from -90 to 90 parts shoulder_horn, upper, elbow_servo by shoulder_servo torque 9.4 speed 350
elbow: joint hinge y at 0, 0, 42 + reach from -90 to 90 parts fore, claw on shoulder by elbow_servo
hand: tip at 0, 0, 108 + reach on elbow
wave: move shoulder 0s 0, 1s 60, 2s -60, 3s 0; elbow 0s 0, 1s 70, 2s -40, 3s 0
`,
    },
    {
        key: 'car',
        title: 'Two-wheel car',
        about: 'Two DC motors, a ball caster, a distance sensor and two line sensors',
        source: `// Drive with W A S D, or let a sketch drive it. Two TT gear motors along the chassis's sides turn its wheels
base: free
chassis: box 140, 56, 6 at 0, 0, 22 color #0f766e
deck: box 70, 56, 30 at -20, 0, 28 color #134e4a
motors: component system:tt_motor at -3.7, 37.4, 21.25 turn 0, 0, 180 mirror y
wheel_l: cylinder 65, 8 at 20, 52, 32.5 turn 90, 0, 0 color #1f2937
wheel_r: cylinder 65, 8 at 20, -52, 32.5 turn 90, 0, 0 color #1f2937
caster: sphere 20 at -55, 0, 0 color #9ca3af
caster_post: cylinder 10, 12 at -55, 0, 10 color #9ca3af
eyes: box 8, 45, 20 at 66, 0, 28 color #2563eb
left: joint wheel y at 20, 48, 32.5 parts wheel_l by motors
right: joint wheel y at 20, -48, 32.5 parts wheel_r by motors
sonar: sensor distance at 72, 0, 38 facing 1, 0, 0 to 400
line_l: sensor line at 60, 12, 20 to 3
line_r: sensor line at 60, -12, 20 to 3
square: move left 0s 0, 0.1s 0.8, 1.5s 0.8, 1.6s -0.6, 2.1s -0.6, 2.2s 0; right 0s 0, 0.1s 0.8, 1.5s 0.8, 1.6s 0.6, 2.1s 0.6, 2.2s 0
`,
    },
    {
        key: 'real_arm',
        title: 'SCARA arm from real parts',
        about: 'An MG996R and an SG90 from the Parts library, a pen at the tip',
        source: `// SCARA arm from real parts
// An MG996R in the base turns the shoulder, an SG90 at the end of the first arm turns the elbow, a pen at the tip: both turn about upright axes, as a SCARA's do. Try the sliders, or play "draw"
base: fixed
let reach1 = 90 from 60 to 140
let reach2 = 70 from 40 to 120
plate: box 90, 90, 5 round 4 color #334155
plate_screws: component system:button_screw with d = 3, length = 8 at 38, 38, 5 mirror x, y
shoulder_servo: component system:mg996r at 10.35, 0, 5
shoulder_horn: component system:mg996r_horn at 0, 0, 44
link1: box reach1 + 24, 26, 4 round 4 at reach1 / 2, 0, 50 color #f59e0b
link1_screws: component system:socket_screw with d = 2, length = 6 at 0, 0, 54 repeat 2 every 16 along x
elbow_servo: component system:sg90 at reach1 + 5.2, 0, 54
elbow_horn: component system:sg90_horn at reach1, 0, 81 turn 0, 0, 90
link2: box reach2 + 16, 14, 3 round 3 at reach1 + reach2 / 2, 0, 84.6 color #fbbf24
pen: cylinder 9, 37 sides 32 at reach1 + reach2, 0, 47.6 color #ef4444
pen_tip: cone 1.5, 9, 7 sides 32 at reach1 + reach2, 0, 40.6 color #f8fafc
shoulder: joint hinge z at 0, 0, 44 from -90 to 90 parts shoulder_horn, link1, link1_screws, elbow_servo by shoulder_servo torque 9.4 speed 350
elbow: joint hinge z at reach1, 0, 81 from -90 to 90 parts elbow_horn, link2, pen, pen_tip on shoulder by elbow_servo torque 1.8 speed 600
pen_point: tip at reach1 + reach2, 0, 40.6 on elbow
draw: move shoulder 0s 0, 1.5s 40, 3s -40, 4.5s 0; elbow 0s 0, 1.5s -70, 3s 70, 4.5s 0
`,
    },
    {
        key: 'real_car',
        title: 'Robot car from real parts',
        about: 'TT motors and wheels, a ball caster, an Uno, four AA cells and an HC-SR04',
        source: `// Robot car from real parts
// Two TT gear motors and their wheels, a ball caster behind, an Uno on brass standoffs, four AA cells and an HC-SR04 looking ahead, on a clear acrylic deck. Drive it with W A S D, or let a program steer it
base: free
let deck = 43.75
chassis: box 170, 96, 3 round 6 at 0, 0, deck color #bae6fdb0
motors: component system:tt_motor at 43.7, 37.4, 21.25 mirror y
wheel_l: component system:tt_wheel at 20, 62, 0
wheel_r: component system:tt_wheel at 20, -62, 0 turn 0, 0, 180
caster: component system:ball_caster at -62, 0, 0
caster_posts: component system:standoff_ff with d = 3, length = deck - 21 at -62, 0, 21 repeat 2 every 40 along x
uno_posts: component system:standoff with d = 3, length = 10 at 56.75, 8.89, deck + 3
uno_posts_2: component system:standoff with d = 3, length = 10 at 56.75, -19.05, deck + 3
uno_posts_3: component system:standoff with d = 3, length = 10 at 5.95, 24.13, deck + 3
uno_posts_4: component system:standoff with d = 3, length = 10 at 4.68, -24.13, deck + 3
uno: component system:arduino_uno at 25, 0, deck + 13
cells_holder: component system:aa_holder_4 at -50, 0, deck + 3
cells: component system:aa_cell at -57.25, -25.25, deck + 12.5 turn -90, 0, 0 repeat 2 every 29 along x
cells_reversed: component system:aa_cell at -42.75, 25.25, deck + 12.5 turn 90, 180, 0 repeat 2 every 29 along x
sonar_board: component system:hcsr04 at 80, 0, deck + 3 turn 0, 0, 90
ir_posts: box 4, 4, 25.75 at 70, 14, 18 mirror y color #94a3b8
ir_boards: box 12, 10, 1.6 at 70, 14, 16.4 mirror y color #1d4ed8
left: joint wheel y at 20, 37.4, 32.5 parts wheel_l by motors
right: joint wheel y at 20, -37.4, 32.5 parts wheel_r by motors
sonar: sensor distance at 92, 0, 65 facing 1, 0, 0 to 400
line_l: sensor line at 70, 14, 16 to 3
line_r: sensor line at 70, -14, 16 to 3
square: move left 0s 0, 0.1s 0.8, 1.5s 0.8, 1.6s -0.6, 2.1s -0.6, 2.2s 0; right 0s 0, 0.1s 0.8, 1.5s 0.8, 1.6s 0.6, 2.1s 0.6, 2.2s 0
`,
    },
    {
        key: 'gripper',
        title: 'Pick-and-place arm',
        about: 'A SCARA arm whose two fingers close on a block, lift it, carry it and set it down on another',
        source: `// Pick-and-place arm
// A SCARA arm with a hand, each joint turned by a real servo: an MG996R in the base turns the shoulder and an SG90 at the end of the first arm the elbow (its horn set so it bends from -60° to 120°). On the hand, a second SG90 turns it square to the block through two 20-tooth gears, a third lowers and raises it by a 30-tooth pinion on a rack (half a turn, 47 mm), and a fourth closes both fingers through a linkage, holding the block by their grip alone. Play "stack": it picks up the red block and sets it down on the blue one
base: fixed
let reach1 = 90
let reach2 = 70
let tip = reach1 + reach2
plate: box 90, 90, 5 round 4 color #334155
plate_screws: component system:button_screw with d = 3, length = 8 at 38, 38, 5 mirror x, y
shoulder_servo: component system:mg996r at 10.35, 0, 5
shoulder_horn: component system:mg996r_horn at 0, 0, 44
link1: box reach1 + 24, 26, 4 round 4 at reach1 / 2, 0, 50 color #f59e0b
elbow_servo: component system:sg90 at reach1 + 5.2, 0, 54
elbow_horn: component system:sg90_horn at reach1, 0, 81 turn 0, 0, 90
link2: box reach2 + 30, 14, 3 round 3 at reach1 + reach2 / 2 + 7, 0, 84.6 color #fbbf24
wrist_spacer: box 22, 12, 3 at tip - 14.8, 0, 87.6 color #475569
wrist_servo: component system:sg90 at tip - 14.8, 0, 90.6
wrist_pinion: component system:spur_gear with m = 1, teeth = 20, width = 6, bore = 5 at tip - 20, 0, 117.6
guide: box 16, 16, 30 at tip, 0, 87.6 color #475569
wrist_gear: component system:spur_gear with m = 1, teeth = 20, width = 6, bore = 8 at tip, 0, 117.6
lift_bracket: box 34, 26, 3 at tip + 20, -18, 87.9 color #475569
lift_servo: component system:sg90 at tip + 28.45, -30, 97 turn -90, 0, 0
lift_pinion: component system:spur_gear with m = 1, teeth = 30, width = 6, bore = 5 at tip + 23.25, -3, 97 turn -90, 0, 0
quill: box 8, 8, 70 at tip, 0, 86 color #94a3b8
lift_rack: component system:gear_rack with m = 1, teeth = 20, width = 6, back = 3 at tip + 4, 0, 121 turn 0, 90, 0
palm: box 14, 64, 5 at tip, 0, 81 color #475569
claw_servo: component system:sg90 at tip, 18, 86
claw_horn: component system:sg90_horn at tip - 5.2, 18, 113 turn 0, 0, 90
finger_l: box 12, 4, 24 at tip, 27, 59 color #ef4444
finger_r: box 12, 4, 24 at tip, -27, 59 color #ef4444
shoulder: joint hinge z at 0, 0, 44 from -90 to 90 parts shoulder_horn, link1, elbow_servo by shoulder_servo torque 9.4 speed 350
elbow: joint hinge z at reach1, 0, 81 from -60 to 120 parts elbow_horn, link2, wrist_spacer, wrist_servo, wrist_pinion on shoulder by elbow_servo torque 1.8 speed 600
wrist: joint hinge z at tip, 0, 87.6 from -90 to 90 parts guide, wrist_gear, lift_bracket, lift_servo, lift_pinion on elbow by wrist_servo torque 1.8 speed 600
lift: joint slide z at tip, 0, 81 from -47 to 0 parts quill, lift_rack, palm, claw_servo, claw_horn on wrist by lift_servo torque 1.2 speed 157
grip_l: joint slide y at tip, 27, 59 from -15 to 0 parts finger_l on lift by claw_servo torque 0.6 speed 50
grip_r: joint slide y at tip, -27, 59 from 0 to 15 parts finger_r on lift by claw_servo torque 0.6 speed 50
touch: sensor touch at tip, 0, 76 on lift
hand: tip at tip, 0, 59 on lift
stack: move shoulder 0s 0, 1s -39.4, 3.6s -39.4, 5.4s 50.6, 8.4s 50.6, 9.4s 0; elbow 0s 0, 1s 94.1, 3.6s 94.1, 5.4s 94.1, 8.4s 94.1, 9.4s 0; wrist 0s 0, 1s -54.7, 8.4s -54.7, 9.4s 0; lift 0s 0, 1s 0, 1.8s -47, 2.4s -47, 3.2s 0, 5.4s 0, 6s -18, 7.8s -18, 8.4s 0; grip_l 0s 0, 1.8s 0, 2.4s -13, 7.2s -13, 7.8s 0; grip_r 0s 0, 1.8s 0, 2.4s 13, 7.2s 13, 7.8s 0
`,
    },
    {
        key: 'walker',
        title: 'Four-legged walker',
        about: 'Eight SG90 servos, a hip and a knee for each leg, walking by a trot',
        source: `// Four-legged walker
// Eight SG90s from the Parts library, a hip and a knee for each leg, under a deck with an Uno. Turn on Loop and play "walk": a trot, each diagonal pair of legs stepping together while the other pair pushes back
base: free
let hip = 100
let thigh = 45
let shin = 48
let stride = 15
let lift = 25
deck: box 120, 80, 4 round 6 at 0, 0, hip + 6 color #0f766e
uno: component system:arduino_uno at 0, 0, hip + 12
fl_hip_servo: component system:sg90 at 34.8, 5, hip turn -90, 180, 0
fl_hip_horn: component system:sg90_horn at 40, 32, hip turn -90, 0, 0
fl_thigh: box 12, 4, thigh + 10 round 2 at 40, 38, hip - thigh - 5 color #f59e0b
fl_knee_servo: component system:sg90 at 40, 5, hip - thigh + 5.2 turn -90, -90, 0
fl_shin: box 10, 4, shin round 2 at 40, 42, hip - thigh - shin + 2 color #fbbf24
fl_foot: sphere 12 at 40, 42, 0 color #1f2937
fr_hip_servo: component system:sg90 at 34.8, -5, hip turn 90, 180, 0
fr_hip_horn: component system:sg90_horn at 40, -32, hip turn 90, 0, 0
fr_thigh: box 12, 4, thigh + 10 round 2 at 40, -38, hip - thigh - 5 color #f59e0b
fr_knee_servo: component system:sg90 at 40, -5, hip - thigh + 5.2 turn 90, -90, 0
fr_shin: box 10, 4, shin round 2 at 40, -42, hip - thigh - shin + 2 color #fbbf24
fr_foot: sphere 12 at 40, -42, 0 color #1f2937
bl_hip_servo: component system:sg90 at -34.8, 5, hip turn -90, 0, 0
bl_hip_horn: component system:sg90_horn at -40, 32, hip turn -90, 0, 0
bl_thigh: box 12, 4, thigh + 10 round 2 at -40, 38, hip - thigh - 5 color #f59e0b
bl_knee_servo: component system:sg90 at -40, 5, hip - thigh + 5.2 turn -90, -90, 0
bl_shin: box 10, 4, shin round 2 at -40, 42, hip - thigh - shin + 2 color #fbbf24
bl_foot: sphere 12 at -40, 42, 0 color #1f2937
br_hip_servo: component system:sg90 at -34.8, -5, hip turn 90, 0, 0
br_hip_horn: component system:sg90_horn at -40, -32, hip turn 90, 0, 0
br_thigh: box 12, 4, thigh + 10 round 2 at -40, -38, hip - thigh - 5 color #f59e0b
br_knee_servo: component system:sg90 at -40, -5, hip - thigh + 5.2 turn 90, -90, 0
br_shin: box 10, 4, shin round 2 at -40, -42, hip - thigh - shin + 2 color #fbbf24
br_foot: sphere 12 at -40, -42, 0 color #1f2937
fl_hip: joint hinge y at 40, 32, hip from -60 to 60 parts fl_hip_horn, fl_thigh, fl_knee_servo by fl_hip_servo torque 1.8 speed 600
fl_knee: joint hinge y at 40, 32, hip - thigh from -90 to 90 parts fl_shin, fl_foot on fl_hip by fl_knee_servo torque 1.8 speed 600
fr_hip: joint hinge y at 40, -32, hip from -60 to 60 parts fr_hip_horn, fr_thigh, fr_knee_servo by fr_hip_servo torque 1.8 speed 600
fr_knee: joint hinge y at 40, -32, hip - thigh from -90 to 90 parts fr_shin, fr_foot on fr_hip by fr_knee_servo torque 1.8 speed 600
bl_hip: joint hinge y at -40, 32, hip from -60 to 60 parts bl_hip_horn, bl_thigh, bl_knee_servo by bl_hip_servo torque 1.8 speed 600
bl_knee: joint hinge y at -40, 32, hip - thigh from -90 to 90 parts bl_shin, bl_foot on bl_hip by bl_knee_servo torque 1.8 speed 600
br_hip: joint hinge y at -40, -32, hip from -60 to 60 parts br_hip_horn, br_thigh, br_knee_servo by br_hip_servo torque 1.8 speed 600
br_knee: joint hinge y at -40, -32, hip - thigh from -90 to 90 parts br_shin, br_foot on br_hip by br_knee_servo torque 1.8 speed 600
tilt: sensor tilt
heading: sensor heading
walk: move fl_hip 0s -stride, 0.6s stride, 1.2s -stride; br_hip 0s -stride, 0.6s stride, 1.2s -stride; fr_hip 0s stride, 0.6s -stride, 1.2s stride; bl_hip 0s stride, 0.6s -stride, 1.2s stride; fl_knee 0s 0, 0.6s 0, 0.9s lift, 1.2s 0; br_knee 0s 0, 0.6s 0, 0.9s lift, 1.2s 0; fr_knee 0s 0, 0.3s lift, 0.6s 0, 1.2s 0; bl_knee 0s 0, 0.3s lift, 0.6s 0, 1.2s 0
`,
    },
    {
        key: 'balancer',
        title: 'Self-balancing robot',
        about: 'Two TT motors under a tall frame, held up by its tilt sensor and a PID program',
        source: `// Self-balancing robot
// Two TT motors and their wheels under a tall frame, an Uno in the middle and the cells on top, as real balancers carry them. On its own it falls over; its IMU's tilt and a PID program keep it up
base: free
let deck = 43.75
let back = -12
chassis: box 76, 96, 3 round 6 at back, 0, deck color #bae6fdb0
motors: component system:tt_motor at 23.7, 37.4, 21.25 mirror y
wheel_l: component system:tt_wheel at 0, 62, 0
wheel_r: component system:tt_wheel at 0, -62, 0 turn 0, 0, 180
posts: box 6, 6, 130 at back, 40, deck + 3 mirror y color #94a3b8
middle: box 76, 96, 3 round 6 at back, 0, deck + 60 color #bae6fdb0
uno: component system:arduino_uno at back, 0, deck + 63
top: box 76, 96, 3 round 6 at back, 0, deck + 130 color #bae6fdb0
cells_holder: component system:aa_holder_4 at back, 0, deck + 133
left: joint wheel y at 0, 37.4, 32.5 parts wheel_l by motors
right: joint wheel y at 0, -37.4, 32.5 parts wheel_r by motors
tilt: sensor tilt
travel: sensor angle on left
`,
    },
    {
        key: 'conveyor',
        title: 'Conveyor and sorter',
        about: 'Rollers carry blocks past a distance sensor; a pusher shoves the tall ones off',
        source: `// Conveyor and sorter
// Thirteen rollers, each turned by its own N20 gear motor (geared to about 64 turns a minute) through the side beam, carry blocks past an eye looking down at them: a tall block stops the line, and an SG90 on the pusher's box swings a crank that shoves the paddle out on its rod and the block off the side; a short one rides on to the end
base: fixed
let top = 80
beams: box 270, 6, 20 at 120, 41, top - 21 mirror y color #475569
legs: box 10, 10, top - 21 at 0, 41, 0 mirror y repeat 2 every 240 along x color #475569
roller_0: cylinder 18, 76 sides 24 at 0, 38, top - 9 turn 90, 0, 0 color #9ca3af
roller_1: cylinder 18, 76 sides 24 at 20, 38, top - 9 turn 90, 0, 0 color #9ca3af
roller_2: cylinder 18, 76 sides 24 at 40, 38, top - 9 turn 90, 0, 0 color #9ca3af
roller_3: cylinder 18, 76 sides 24 at 60, 38, top - 9 turn 90, 0, 0 color #9ca3af
roller_4: cylinder 18, 76 sides 24 at 80, 38, top - 9 turn 90, 0, 0 color #9ca3af
roller_5: cylinder 18, 76 sides 24 at 100, 38, top - 9 turn 90, 0, 0 color #9ca3af
roller_6: cylinder 18, 76 sides 24 at 120, 38, top - 9 turn 90, 0, 0 color #9ca3af
roller_7: cylinder 18, 76 sides 24 at 140, 38, top - 9 turn 90, 0, 0 color #9ca3af
roller_8: cylinder 18, 76 sides 24 at 160, 38, top - 9 turn 90, 0, 0 color #9ca3af
roller_9: cylinder 18, 76 sides 24 at 180, 38, top - 9 turn 90, 0, 0 color #9ca3af
roller_10: cylinder 18, 76 sides 24 at 200, 38, top - 9 turn 90, 0, 0 color #9ca3af
roller_11: cylinder 18, 76 sides 24 at 220, 38, top - 9 turn 90, 0, 0 color #9ca3af
roller_12: cylinder 18, 76 sides 24 at 240, 38, top - 9 turn 90, 0, 0 color #9ca3af
roller_motors: component system:n20_motor at 0, 70, top - 9 turn 90, 0, 0 repeat 13 every 20 along x
stand: box 40, 30, top + 12 at 172, 85, 0 color #475569
pusher_box: box 40, 30, 24 at 172, 85, top + 12 color #f59e0b
pusher_servo: component system:sg90 at 177.2, 85, top + 36
pusher_horn: component system:sg90_horn at 172, 85, top + 63 turn 0, 0, 90
paddle: box 64, 4, 34 at 172, 50, top + 4 color #ef4444
paddle_rod: box 10, 34, 10 at 172, 68, top + 16 color #9ca3af
eye_post: box 10, 10, 54 at 185, 85, top + 36 color #475569
eye_arm: box 10, 95, 8 at 185, 42, top + 82 color #475569
eye_board: box 20, 44, 3 at 185, 0, top + 79 color #2563eb
r0: joint wheel y at 0, 0, top - 9 parts roller_0 by roller_motors torque 0.1 speed 382
r1: joint wheel y at 20, 0, top - 9 parts roller_1 by roller_motors torque 0.1 speed 382
r2: joint wheel y at 40, 0, top - 9 parts roller_2 by roller_motors torque 0.1 speed 382
r3: joint wheel y at 60, 0, top - 9 parts roller_3 by roller_motors torque 0.1 speed 382
r4: joint wheel y at 80, 0, top - 9 parts roller_4 by roller_motors torque 0.1 speed 382
r5: joint wheel y at 100, 0, top - 9 parts roller_5 by roller_motors torque 0.1 speed 382
r6: joint wheel y at 120, 0, top - 9 parts roller_6 by roller_motors torque 0.1 speed 382
r7: joint wheel y at 140, 0, top - 9 parts roller_7 by roller_motors torque 0.1 speed 382
r8: joint wheel y at 160, 0, top - 9 parts roller_8 by roller_motors torque 0.1 speed 382
r9: joint wheel y at 180, 0, top - 9 parts roller_9 by roller_motors torque 0.1 speed 382
r10: joint wheel y at 200, 0, top - 9 parts roller_10 by roller_motors torque 0.1 speed 382
r11: joint wheel y at 220, 0, top - 9 parts roller_11 by roller_motors torque 0.1 speed 382
r12: joint wheel y at 240, 0, top - 9 parts roller_12 by roller_motors torque 0.1 speed 382
pusher: joint slide y at 172, 50, top + 20 from -95 to 0 parts paddle, paddle_rod by pusher_servo torque 0.38 speed 317
eye: sensor distance at 185, 0, top + 78 facing 0, 0, -1 to 30
`,
    },
];
