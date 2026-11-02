<?php

namespace Tests\Unit;

use App\Support\Music\Strums;
use Tests\TestCase;

/**
 * Guitar shapes and chords played in patterns as the Music app's page
 * writes them: the same cases, tests/fixtures/strums.json, are run there
 * (lib/strums.test.ts).
 */
class StrumsTest extends TestCase
{
    /** @return array<string, mixed> */
    private function fixture(): array
    {
        return json_decode((string) file_get_contents(base_path('tests/fixtures/strums.json')), true);
    }

    public function test_chords_are_shaped_as_a_guitar_plays_them()
    {
        foreach ($this->fixture()['shapes'] as $shape) {
            $this->assertSame($shape['strings'], Strums::shape($shape['name'], $shape['capo']), "{$shape['name']} capo {$shape['capo']}");
        }
    }

    public function test_patterns_play_chords_as_the_page_plays_them()
    {
        foreach ($this->fixture()['cases'] as $case) {
            $notes = Strums::notes(
                $case['chords'],
                Strums::pattern($case['kind'], $case['said'], $case['options']),
                $case['beats'],
                $case['to_bar'],
                $case['tempo'],
            );

            $this->assertEquals(
                array_map(fn ($n) => [$n['p'], round((float) $n['t'], 3), round((float) $n['d'], 3), round((float) $n['v'], 3)], $case['notes']),
                array_map(fn ($n) => [$n['p'], $n['t'], $n['d'], $n['v']], $notes),
                "{$case['kind']} {$case['said']}",
            );
        }
    }

    public function test_presets_are_found_by_name_and_text_is_a_pattern_too()
    {
        $this->assertSame('D-DU-UDU', Strums::pattern('strum', 'ballad')['text']);
        $this->assertSame('DD-U', Strums::pattern('strum', 'DD-U', ['intensity' => 0.8])['text']);
        $this->assertSame(0.8, Strums::pattern('strum', 'DD-U', ['intensity' => 0.8])['intensity']);
    }
}
