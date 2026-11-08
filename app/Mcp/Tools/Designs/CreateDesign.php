<?php

namespace App\Mcp\Tools\Designs;

use App\Http\Controllers\Design\DesignController;
use App\Mcp\Tools\DesignTool;
use App\Models\Design\Design;
use App\Support\Design\OpenScad;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Create a 3D design -- a case, a mount, a bracket, or a room or a house -- written as text, Z up, in
millimetres unless a line "units: cm" or "units: m" says otherwise (it goes out in mm). Sizes come
first, then one named part to a line. Each part is added to the parts above it, or, written "hole",
cut from them; so cut the inside of a case before adding posts inside it.

  let NAME = VALUE [from MIN to MAX] [step S]   a size; with a range it gets a slider
  NAME: [hole] SHAPE ... [at X, Y, Z] [turn X, Y, Z] [repeat N every D along x|y|z] [mirror x|y|z]
        [color #rrggbb, or #rrggbbaa to see through it] [ghost] [wrap]

Shapes: box W, D, H [round R] (upright edges rounded) · cylinder DIAMETER, H [hole d] [sides N] ·
cone D1, D2, H · sphere D · prism x, y; x, y; x, y height H · revolve OUT, UP; OUT, UP; ... [sides N]
(an outline seen from the side, each point how far from the middle and how high, spun round into a
turned shape: a knob, a vase, a resistor's body) · tube x, y, z; x, y, z; ... thick D [sides N] (a
round wire or rod along a smooth curve through its points, in order: a bent lead, a cable, a hook,
a handle) · coil DIAMETER, H, TURNS thick D [sides N] (a wire wound round the upright middle line,
DIAMETER across its outside: a spring) · text "WORDS" size S depth T (Latin letters). "at" is where the middle of the part's base goes; "turn" is degrees about x, y, z; "repeat"
makes N copies centred on the part, D apart (up to three, one per side); "mirror x" adds a copy
mirrored across x = 0. Numbers can be formulas of sizes: w - 2 * wall, min(a, b), sqrt(2), pi.
"// ..." is a comment; "color: #2563eb" colours the whole design, "color #2563eb" after a part that part.
"component REF" is another design used whole, by its ref_id (list-designs) -- or one of the system's,
"component system:aa_cell" (aa_holder_2, aa_holder_4, arduino_uno, dc_motor_130) -- as it is saved, in its
own colours: placed and turned like any part. "with" sizes one by its own sizes (its lets, kept in their
ranges): bolt: component system:socket_screw with d = 4, length = 20 -- the mechanical parts (servos sg90,
mg996r, motors tt_motor, nema17, wheels, socket_screw, hex_nut, washer, standoff, bearing_608, rod,
extrusion_2020 ...) are listed with their sizes by get-part. "ghost" leaves a part out of what is printed
and draws it see-through -- a board inside its case, to see that it fits:
board: component 7n08wwyz3o at 0, 0, wall ghost
"wrap" bends a part round the design's upright middle line (x 0, y 0), at its own distance from it: a
mark made flat in front of a cylinder lies on its round side instead of standing off it:
plus_mark: text "+" size 4 depth 0.1 at 0, -7.15, 40 turn 90, 0, 0 wrap

A case with a lid lip, a USB hole and four posts:
let wall = 2 from 1 to 4
let w = 60 from 30 to 150
let d = 40 from 30 to 150
let h = 25
case: box w, d, h round 3
inside: hole box w - 2 * wall, d - 2 * wall, h at 0, 0, wall
post: cylinder 6, 5 hole 2.5 at 0, 0, wall repeat 2 every w - 14 along x repeat 2 every d - 14 along y
usb: hole box 12, wall * 3, 7 at 0, -d / 2, wall + 4

A design can move as a robot does, tried in the app's physics before it is built:
  NAME: joint hinge|slide|wheel x|y|z at X, Y, Z [from A to B] parts P1, P2, arm_* [on JOINT]
        [motor servo|dc|none] [torque KGCM] [speed PER_SECOND] [by MOTOR_PART]
  NAME: sensor distance|line|touch|light at X, Y, Z [facing X, Y, Z] [to CM] [on JOINT]
  NAME: move JOINT 0s 0, 1s 45 [ease-out], 2s 0; JOINT2 0s 0, 1.5s 90
  NAME: tip at X, Y, Z on JOINT (the point an arm reaches with: posed by where it goes)
  base: fixed (bolted down: an arm) | base: free (rolls about: a car)
A joint carries its parts round its point: a hinge turns from A to B degrees (a servo holds it), a
slide moves from A to B along its axis, a wheel turns for ever (a DC motor; speed in degrees a
second). "on" sits a joint on another's parts (an elbow on a shoulder), so list each part under one
joint only. "by" names the part that moves it for real -- a servo or motor component from the Parts
library (system:sg90, system:mg996r, system:tt_motor...), with its datasheet torque and speed; a
joint moved by hand says "motor none". One with neither is answered as "undriven": it moves on the
screen only, and isn't in the bill. A sensor reads from its point the way it faces (ahead +x unless said; a line sensor looks
down). A move is keys in seconds for each joint. A tip is the point at the end of an arm, on its last
joint's parts: the app moves the arm by it, and a program's "move tip to x, y, z" works out the joints.
  base: free
  chassis: box 120, 80, 10 at 0, 0, 15
  wheel_l: cylinder 40, 6 at 0, 46, 20 turn 90, 0, 0
  left: joint wheel y at 0, 46, 20 parts wheel_l
  sonar: sensor distance at 60, 0, 30 to 400

Text with problems is refused, each problem by line.

Or give "openscad" in place of "source": OpenSCAD -- cube, cylinder, sphere, linear_extrude of square,
circle, polygon and text, translate, rotate, mirror, scale, color, union, difference, modules, functions,
for, if -- read into a design, its variables sizes ("// [10:100]" after one gives its slider). What it
can't make is refused by its OpenSCAD line; what it reads only near enough comes back as "notes".
TEXT)]
class CreateDesign extends DesignTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'title' => $schema->string()->max(255)->description('The design\'s title.')->required(),
            'source' => $schema->string()->max(DesignController::MAX_SOURCE)->description('The design\'s text, as above. Or give "openscad" instead.'),
            'openscad' => $schema->string()->max(DesignController::MAX_SOURCE)->description('OpenSCAD to read into the design, in place of "source".'),
            'folder' => $this->folderArgument($schema, 'Folder to create the design in; folders that don\'t exist yet are created.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $owner = $this->targetOwner($request, changes: true);

        $validated = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'source' => ['required_without:openscad', 'nullable', 'string', 'max:'.DesignController::MAX_SOURCE],
            'openscad' => ['required_without:source', 'nullable', 'string', 'max:'.DesignController::MAX_SOURCE],
            'folder' => ['nullable', 'string', 'max:1000'],
        ]);
        $notes = [];

        if (filled($validated['openscad'] ?? null)) {
            $read = OpenScad::translate($validated['openscad']);

            if ($read['problems'] !== []) {
                return Response::error("Nothing was kept. The OpenSCAD has what a design can't make:\n".implode("\n", array_map(
                    fn (array $problem) => "line {$problem['line']}: {$problem['message']}",
                    $read['problems'],
                )));
            }

            $validated['source'] = $read['source'];
            $notes = $read['notes'];
        }

        if ($wrong = $this->problems((string) $validated['source'])) {
            return $wrong;
        }

        $design = (new Design(['title' => $validated['title'], 'source' => (string) $validated['source']]))->ownedBy($owner, $user);
        $design->folder_id = $this->ensureFolderAt($owner, $validated['folder'] ?? '', $user)?->id;
        $design->save();

        return Response::structured([...$this->answer($design->refresh(), $this->outline($design)), ...($notes === [] ? [] : ['notes' => $notes])]);
    }
}
