<?php

namespace App\Mcp\Tools\Boards;

use App\Mcp\Tools\UserTool;
use App\Support\Board\Markings;
use App\Support\Board\Parts;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description(<<<'TEXT'
The electronic parts a circuit is built from on a breadboard -- an LED, a resistor, a transistor, a
battery, a motor, an Uno -- and the system's 3D parts boards are made of ("system:soic_16", a chip; a
header, a capacitor), and what each is rated for. Without "part": each one's id, name and what it is
for. With "part" (its id, its name, a word it goes by such as "cr2032" or "pp3", or the
schematic symbol it is drawn as, such as "led"): that part in full -- the values it comes in, its
ratings as a datasheet gives them (volts, amps, watts, what it holds), "limits" it is rated to run
at and "peaks" the most it survives (in SI, "20mA", "0.25W"), which the bench warns past, and its pins;
"variants" -- an LED's colours -- with what each value changes; "family" and "type" for one of several
(a Battery: "2 × AA, 3 V", "9 V (PP3)", "CR2032 coin cell, 3 V"). A value may say its own rating:
a resistor "220 1W" is held to 1 W. "marking" says how its value is marked on it (bands, a three-figure
code, print, its colour); give "value" too for that value's: a 4.7k resistor's bands, a 100n capacitor's "104".
A schematic's resistor, LED or diode is held to what the part it is built as is rated for.
TEXT)]
class GetPart extends UserTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'part' => $schema->string()->max(60)->description('One part, by id ("bb_led"), name ("9 V battery"), a word it goes by ("cr2032") or its schematic symbol ("led"). Leave out for them all.'),
            'value' => $schema->string()->max(30)->description('With "part": one of its values ("4.7k", "100n"), to say how it is marked on the part -- its colour bands, its code, what is printed on it.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $this->targetUser($request);
        $validated = $request->validate(['part' => ['nullable', 'string', 'max:60'], 'value' => ['nullable', 'string', 'max:30']]);

        if (! isset($validated['part'])) {
            return Response::structured(['parts' => array_values(array_map(fn (array $part) => array_filter([
                'id' => $part['id'],
                'name' => $part['label'] ?? $part['id'],
                'use' => $part['use'] ?? $part['option'] ?? null,
            ]), Parts::current()))]);
        }

        $part = Parts::find($validated['part']);

        if ($part === null) {
            return Response::error("There is no part \"{$validated['part']}\". Leave out \"part\" for them all.");
        }

        return Response::structured([
            ...Parts::described($part),
            ...(isset($validated['value']) ? ['marked' => Markings::marked($part, $validated['value'])] : []),
        ]);
    }
}
