<?php

namespace Tests\Unit;

use App\Support\Design\DesignText;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class DesignTextTest extends TestCase
{
    /**
     * The same cases as resources/js/features/designs/lang/parse.test.ts.
     *
     * @return array<string, array{array<string, mixed>}>
     */
    public static function cases(): array
    {
        $fixtures = json_decode((string) file_get_contents(__DIR__.'/../fixtures/designs.json'), true);

        return collect($fixtures['cases'])->mapWithKeys(fn ($case) => [$case['title'] => [$case]])->all();
    }

    #[DataProvider('cases')]
    public function test_a_design_reads_as_the_page_reads_it(array $case)
    {
        $read = DesignText::read($case['source']);

        $this->assertSame(count($case['sizes']), count($read['sizes']));
        foreach ($case['sizes'] as $i => $size) {
            $this->assertSame($size, array_intersect_key($read['sizes'][$i], $size));
        }

        $this->assertSame(count($case['parts']), count($read['parts']));
        foreach ($case['parts'] as $i => $part) {
            $this->assertEquals($part, array_intersect_key($read['parts'][$i], $part), $part['name']);
        }

        $this->assertSame($case['problems'], array_values(array_unique(array_column($read['problems'], 'line'))));

        if (isset($case['robot'])) {
            $this->assertEquals($case['robot'], $read['robot']);
        }
    }

    public function test_a_part_or_a_size_is_changed_by_its_name()
    {
        $source = "let w = 60 from 30 to 150 // how wide\nlet d = 40\ncase: box w, d, 25\nusb: hole box 12, 10, 6";

        $changed = DesignText::change($source, ['case' => 'box w, d, 30 round 3', 'usb' => null, 'post' => 'cylinder 5, 6', 'ghost' => null], ['w' => 80, 'q' => 1]);

        $this->assertSame("let w = 80 from 30 to 150 // how wide\nlet d = 40\ncase: box w, d, 30 round 3\npost: cylinder 5, 6", $changed['source']);
        $this->assertSame(['q', 'ghost'], $changed['missing']);
    }
}
