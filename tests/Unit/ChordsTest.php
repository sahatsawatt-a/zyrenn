<?php

namespace Tests\Unit;

use App\Support\Music\Chords;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * Chord names read as the Music app's page reads them: the same cases,
 * tests/fixtures/chords.json, are run there (lib/chords.test.ts).
 */
class ChordsTest extends TestCase
{
    /** @return array<string, array{0: string, 1: list<int>, 2: int}> */
    public static function cases(): array
    {
        $fixture = json_decode((string) file_get_contents(__DIR__.'/../fixtures/chords.json'), true);

        return collect($fixture['cases'])->mapWithKeys(fn (array $case) => [$case['name'] => [$case['name'], $case['pitches'], $case['bass']]])->all();
    }

    #[DataProvider('cases')]
    public function test_a_chord_is_read_by_its_name(string $name, array $pitches, int $bass)
    {
        $this->assertSame(['pitches' => $pitches, 'bass' => $bass], Chords::read($name));
    }

    public function test_what_isnt_a_chord_is_refused()
    {
        $fixture = json_decode((string) file_get_contents(__DIR__.'/../fixtures/chords.json'), true);

        foreach ($fixture['refused'] as $name) {
            $this->assertNull(Chords::read($name), $name);
        }
    }

    public function test_chords_are_written_in_each_style_as_the_page_writes_them()
    {
        $held = Chords::notes([[1, 'C'], [3, 'G']], 'sustain', 4, 4);
        $this->assertSame([8.0, 8.0, 8.0], array_column(array_filter($held, fn ($n) => $n['t'] === 0.0), 'd'));
        $this->assertCount(12, Chords::notes([[1, 'C']], 'block', 4, 1));
        $this->assertCount(24, Chords::notes([[1, 'C']], 'strum', 4, 1));
        // Every style keeps a chord's notes within its bars
        foreach (Chords::STYLES as $style) {
            $this->assertLessThan(8, max(array_column(Chords::notes([[1, 'F'], [2, 'G']], $style, 4, 2), 't')), $style);
        }
        $rising = Chords::notes([[1, 'C']], 'arpeggio', 4, 1);
        $this->assertSame([60, 64, 67, 72, 60, 64, 67, 72], array_column($rising, 'p'));
        // Two eighths a beat, all in the bar
        $this->assertSame([0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5], array_map('floatval', array_column($rising, 't')));
        $this->assertSame([40, 40, 40, 40], array_column(Chords::notes([[1, 'C/E']], 'sustain', 4, 1, bass: true), 'p'));
    }
}
