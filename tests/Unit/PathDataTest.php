<?php

namespace Tests\Unit;

use App\Support\Board\PathData;
use Tests\TestCase;

/**
 * Path data as the server reads it. The pen reads it the same way
 * (resources/js/features/boards/pen/pathData.ts), and its tests hold the
 * same numbers.
 */
class PathDataTest extends TestCase
{
    public function test_an_arcs_flags_run_on_into_the_next_number_as_icons_write_them()
    {
        // Lucide's zap: "0 00-2.474" is a turn of 0, flags 0 and 0, then -2.474
        $zap = 'M15.914 4a1.5 1.5 0 00-2.474-1.561l-9 9A1.5 1.5 0 005.5 14h4.002a.5.5 0 01.471.666L8.086 20a1.5 1.5 0 002.475 1.56l9-9A1.5 1.5 0 0018.5 10h-3.997a.5.5 0 01-.472-.667z';
        $box = PathData::bounds(PathData::parse($zap));

        $this->assertSame([16.0, 20.0], [round($box['width']), round($box['height'])]);
        $this->assertSame(
            PathData::toString(PathData::parse('M0 0 A1 1 0 0 1 2 0')),
            PathData::toString(PathData::parse('M0 0 a1 1 0 01 2 0')),
        );
    }

    public function test_what_it_cannot_read_ends_it_there()
    {
        $this->assertSame('M0 0 L10 10', PathData::toString(PathData::parse('M0 0 L10 10 L oops')));
    }
}
