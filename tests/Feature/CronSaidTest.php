<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\Workflow\CronSaid;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/**
 * A schedule's cron line read back in words, with the next times it runs in
 * its own time zone -- worked out as the schedule itself runs it -- and a
 * line that isn't one said at once.
 */
class CronSaidTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_usual_lines_in_words()
    {
        $said = [
            '*/5 * * * *' => 'Every 5 minutes',
            '0 * * * *' => 'Every hour',
            '30 * * * *' => 'Every hour at :30',
            '0 9 * * *' => 'Every day at 9:00',
            '0 9 * * 1-5' => 'Weekdays at 9:00',
            '0 9 * * 1' => 'Mondays at 9:00',
            '15 8,17 * * 1,5' => 'Mondays and Fridays at 8:15 and 17:15',
            '0 10 * * 0,6' => 'Weekends at 10:00',
            '0 9 1 * *' => 'The 1st of each month at 9:00',
            '0 0 25 12 *' => 'Each December 25th at 0:00',
            '0 9-17 * * 1-5' => 'Every hour from 9:00 to 17:00, weekdays',
            '*/15 * * * 1-5' => 'Every 15 minutes, weekdays',
            '0 */2 * * *' => 'Every 2 hours',
        ];

        foreach ($said as $line => $words) {
            $this->assertSame($words, CronSaid::words($line), $line);
        }

        // What words can't say plainly is said part by part
        $this->assertSame('Minute 5-10, hour 3, day *, month *, weekday *', CronSaid::words('5-10 3 * * *'));
    }

    public function test_its_next_runs_in_its_own_time_zone()
    {
        // A Friday at 10:30 in Bangkok
        Carbon::setTestNow(Carbon::parse('2026-11-06 10:30', 'Asia/Bangkok'));

        $of = CronSaid::of('0 9 * * 1-5', 'Asia/Bangkok');

        $this->assertTrue($of['valid']);
        $this->assertSame('Weekdays at 9:00', $of['said']);
        $this->assertSame('Asia/Bangkok', $of['zone']);
        $this->assertSame(['2026-11-09T09:00:00+07:00', '2026-11-10T09:00:00+07:00', '2026-11-11T09:00:00+07:00'], $of['next']);

        // A zone it doesn't know is the app's own
        $this->assertSame(config('app.timezone'), CronSaid::of('0 9 * * *', 'Mars/Base')['zone']);
        Carbon::setTestNow();
    }

    public function test_a_line_that_isnt_one_is_said_at_once()
    {
        foreach (['', '0 9 * *', '61 9 * * *', 'every day'] as $line) {
            $of = CronSaid::of($line);
            $this->assertFalse($of['valid'], $line);
            $this->assertStringStartsWith('Not a schedule yet', $of['said']);
            $this->assertSame([], $of['next']);
        }
    }

    public function test_asked_for_by_the_editor()
    {
        $this->actingAs(User::factory()->create())
            ->getJson(route('workflows.cron-said', ['line' => '0 9 * * 1', 'zone' => 'Asia/Bangkok']))
            ->assertOk()
            ->assertJsonPath('said', 'Mondays at 9:00')
            ->assertJsonCount(3, 'next');

        $this->getJson(route('workflows.cron-said', ['line' => 'nope']))->assertJsonPath('valid', false);
    }
}
