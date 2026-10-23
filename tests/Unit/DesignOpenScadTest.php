<?php

namespace Tests\Unit;

use App\Support\Design\DesignText;
use App\Support\Design\OpenScad;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * OpenSCAD read into a design's own text. The cases in
 * tests/fixtures/openscad.json are built as designs by openscad.test.ts and
 * come out where OpenSCAD puts them; here, each reads to its text, and what
 * can't be read is said by its line.
 */
class DesignOpenScadTest extends TestCase
{
    /** @return array<string, array{0: array<string, mixed>}> */
    public static function cases(): array
    {
        $fixtures = json_decode((string) file_get_contents(__DIR__.'/../fixtures/openscad.json'), true);

        return array_combine(array_column($fixtures['cases'], 'name'), array_map(fn (array $c) => [$c], $fixtures['cases']));
    }

    /** @return array<string, array{0: array<string, mixed>}> */
    public static function problems(): array
    {
        $fixtures = json_decode((string) file_get_contents(__DIR__.'/../fixtures/openscad.json'), true);

        return array_combine(array_column($fixtures['problems'], 'name'), array_map(fn (array $c) => [$c], $fixtures['problems']));
    }

    /** @param  array<string, mixed>  $case */
    #[DataProvider('cases')]
    public function test_each_case_reads_to_its_design(array $case)
    {
        $read = OpenScad::translate($case['scad']);

        $this->assertSame([], $read['problems']);
        $this->assertSame($case['design'], $read['source']);
        $this->assertSame([], DesignText::read($read['source'])['problems']);
    }

    /** @param  array<string, mixed>  $case */
    #[DataProvider('problems')]
    public function test_what_a_design_cant_make_is_said_by_its_line(array $case)
    {
        $read = OpenScad::translate($case['scad']);

        $this->assertSame($case['line'], $read['problems'][0]['line'] ?? null, json_encode($read['problems']));
        $this->assertStringContainsString($case['says'], $read['problems'][0]['message']);
    }

    public function test_sizes_stay_sliders_through_moves_and_lists()
    {
        $read = OpenScad::translate("size = [60, 40, 5];\nd = 4; // [2:8]\ndifference() {\n    cube(size, center = true);\n    translate([size.x / 2 - 6, 0, -5]) cylinder(d = d, h = 10);\n}");

        $this->assertStringContainsString("let size_x = 60\nlet size_y = 40\nlet size_z = 5\nlet d = 4 from 2 to 8", $read['source']);
        $this->assertStringContainsString('block: box size_x, size_y, size_z at 0, 0, -size_z / 2', $read['source']);
        $this->assertStringContainsString('cut: hole cylinder d, 10 at size_x / 2 - 6, 0, -5', $read['source']);
    }

    public function test_degrees_become_radians_and_a_function_its_formula()
    {
        $read = OpenScad::translate("r = 20;\nfunction at(a) = [r * cos(a), r * sin(a), 0];\ntranslate(at(30)) cube(2, center = true);");

        // The loop's angle is a number, the radius a size: x = r * cos(30 * pi / 180)
        $this->assertStringContainsString('at 0.866025 * r, r / 2, -1', $read['source']);

        $live = OpenScad::translate("a = 30;\nr = 20;\ntranslate([r * cos(a), 0, 0]) cube(2);");
        $this->assertStringContainsString('r * cos(a * pi / 180) + 1', $live['source']);
    }

    public function test_what_is_read_near_enough_is_noted()
    {
        $words = OpenScad::translate('linear_extrude(1) text("HI", size = 5);');
        $this->assertStringContainsString('centred on their place', $words['notes'][0]);
        $this->assertStringContainsString('// Note: ', $words['source']);

        $test = OpenScad::translate("big = 1; // [0:1]\nif (big > 0) cube(10); else cube(5);");
        $this->assertStringContainsString("moving a slider won't change it", $test['notes'][0]);
        $this->assertStringContainsString('box 10, 10, 10', $test['source']);

        // A plain group goes after the cuts, so they can't reach it
        $after = OpenScad::translate("cube([20, 20, 2]);\ndifference() { translate([0, 0, 2]) cube([10, 10, 10]); translate([5, 5, -5]) cylinder(d = 3, h = 30); }");
        $this->assertSame([], $after['notes']);
        $this->assertMatchesRegularExpression('/^cut: .*\nblock_2: box 20, 20, 2/m', $after['source']);

        // One group's cut reaching another group's part: OpenSCAD cut only its own
        $reaching = OpenScad::translate("difference() { cube([20, 20, 2]); translate([15, 15, -1]) cylinder(d = 2, h = 4); }\ndifference() { translate([0, 0, 2]) cube([10, 10, 10]); translate([5, 5, -5]) cylinder(d = 3, h = 30); }");
        $this->assertStringContainsString('the cut on line 2 also cuts the part on line 1', implode(' ', $reaching['notes']));

        // A difference with nothing after its first part cuts nothing: said, as a model wrote it
        $alone = OpenScad::translate("module body() { cube(10); translate([5, 5, -1]) cylinder(d = 2, h = 12); }\ndifference() { body(); }");
        $this->assertStringContainsString('Line 2: this difference() has only one part in it', $alone['notes'][0]);

        $apart = OpenScad::translate("translate([50, 0, 0]) cube(5);\ndifference() { cube(10); translate([5, 5, -1]) cylinder(d = 3, h = 12); }");
        $this->assertSame([], $apart['notes']);
    }

    public function test_it_knows_openscad_from_a_designs_own_text()
    {
        $this->assertTrue(OpenScad::looksLike('difference() { cube(10); cylinder(d = 2, h = 20); }'));
        $this->assertFalse(OpenScad::looksLike("case: box 60, 40, 25\ninside: hole box 56, 36, 25 at 0, 0, 2"));
    }
}
