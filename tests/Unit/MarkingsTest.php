<?php

namespace Tests\Unit;

use App\Support\Board\Markings;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/** Values as parts are marked with them: the same cases the page reads (markings.test.ts). */
class MarkingsTest extends TestCase
{
    /** @return array<string, mixed> */
    private static function fixtures(): array
    {
        return json_decode((string) file_get_contents(__DIR__.'/../fixtures/markings.json'), true);
    }

    public static function bandCases(): iterable
    {
        foreach (self::fixtures()['bands'] as $case) {
            yield "{$case['amount']} in {$case['count']}" => [$case['amount'], $case['count'], $case['colours']];
        }
    }

    #[DataProvider('bandCases')]
    public function test_bands(float $amount, int $count, array $colours)
    {
        $this->assertSame($colours, Markings::bands($amount, $count));
    }

    public function test_codes_amounts_short_and_series()
    {
        $cases = self::fixtures();

        foreach ($cases['codes'] as $case) {
            $this->assertSame($case['code'], Markings::code($case['amount']));
        }

        foreach ($cases['amounts'] as $case) {
            $this->assertEqualsWithDelta(1, Markings::readAmount($case['written']) / $case['amount'], 1e-9, $case['written']);
        }

        foreach ($cases['short'] as $case) {
            $this->assertSame($case['short'], Markings::short($case['amount']));
        }

        foreach ($cases['series'] as $case) {
            $got = Markings::series($case['series'], $case['from'], $case['to']);
            $this->assertCount(count($case['values']), $got);

            foreach ($case['values'] as $at => $value) {
                $this->assertEqualsWithDelta(1, $got[$at] / $value, 1e-9);
            }
        }
    }
}
