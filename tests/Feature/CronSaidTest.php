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
            '0 9-17 * * 1-5' => 'Every hour, 9:00–17:00, weekdays',
            '*/15 * * * 1-5' => 'Every 15 minutes, weekdays',
            '0 */2 * * *' => 'Every 2 hours',
        ];

        foreach ($said as $line => $words) {
            $this->assertSame($words, CronSaid::words($line), $line);
        }

        // What words can't say plainly is said part by part
        $this->assertSame('Minute */7, hour */5, day *, month *, weekday *', CronSaid::words('*/7 */5 * * *'));
    }

    public function test_ranges_steps_and_lists_said_plainly_too()
    {
        $said = [
            // Steps over a span of minutes or hours
            '0-30/5 9 * * *' => 'Every 5 minutes, 9:00–9:30',
            '*/10 9-17 * * 1-5' => 'Every 10 minutes, 9:00–17:50, weekdays',
            '5-10 3 * * *' => 'Every minute, 3:05–3:10',
            '0 8-18/2 * * *' => 'Every 2 hours, 8:00–18:00',
            // Lists of minutes and hours
            '15,45 * * * *' => 'Every hour at :15 and :45',
            '0,30 9 * * *' => 'Every day at 9:00 and 9:30',
            '0,30 9-11 * * *' => 'Every hour at :00 and :30, 9:00–11:30',
            '0 9,12,15,18,21 * * *' => 'Every day at 9:00, 12:00, 15:00, 18:00 and 21:00',
            // Days of the week as a span, days of the month, months
            '0 9 * * 1-3' => 'Monday to Wednesday at 9:00',
            '0 9 1,15 * *' => 'The 1st and 15th of each month at 9:00',
            '0 9 */2 * *' => 'Odd days of the month at 9:00',
            '0 9 */3 * *' => 'Days 1, 4, 7… of the month at 9:00',
            '0 12 * 6-8 *' => 'Every day in June to August at 12:00',
            '0 9 * 6-8 1-3' => 'Monday to Wednesday in June to August at 9:00',
            '0 9 1 1,4,7,10 *' => 'The 1st of January, April, July and October at 9:00',
            // A date and a weekday both: either runs it
            '0 9 1-7 * 1' => 'Days 1–7 of each month, and Mondays at 9:00',
        ];

        foreach ($said as $line => $words) {
            $this->assertSame($words, CronSaid::words($line), $line);
        }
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

    public function test_several_times_each_said_their_runs_together()
    {
        // A Friday at 10:30 in Bangkok
        Carbon::setTestNow(Carbon::parse('2026-11-06 10:30', 'Asia/Bangkok'));

        $of = CronSaid::of("15 8 * * 1-5\n30 17 * * 1-5", 'Asia/Bangkok');

        $this->assertTrue($of['valid']);
        $this->assertSame('Weekdays at 8:15 · Weekdays at 17:30', $of['said']);
        // The soonest of both, in order: Friday 17:30, then Monday 8:15 and 17:30
        $this->assertSame(['2026-11-06T17:30:00+07:00', '2026-11-09T08:15:00+07:00', '2026-11-09T17:30:00+07:00'], $of['next']);

        // One that isn't a line: which time is said
        $bad = CronSaid::of("0 9 * * *\nevery day");
        $this->assertFalse($bad['valid']);
        $this->assertStringStartsWith('Not a schedule yet (time 2)', $bad['said']);
        Carbon::setTestNow();
    }

    public function test_once_on_a_date_said_and_run_once()
    {
        // A Friday at 10:30 in Bangkok
        Carbon::setTestNow(Carbon::parse('2026-11-06 10:30', 'Asia/Bangkok'));

        $of = CronSaid::of("@once 2027-03-03T09:00\n0 9 * * 1", 'Asia/Bangkok');

        $this->assertTrue($of['valid']);
        $this->assertSame('Once, Wed 3 Mar 2027 at 9:00 · Mondays at 9:00', $of['said']);
        // Mondays first; the date's one time among them, in its turn
        $this->assertSame(['2026-11-09T09:00:00+07:00', '2026-11-16T09:00:00+07:00', '2026-11-23T09:00:00+07:00'], $of['next']);
        $this->assertSame(['2027-03-03T09:00:00+07:00'], CronSaid::of('@once 2027-03-03T09:00', 'Asia/Bangkok')['next']);

        // Past, it runs no more
        $this->assertSame([], CronSaid::of('@once 2026-01-01T09:00', 'Asia/Bangkok')['next']);

        // A date that doesn't exist isn't one
        $this->assertFalse(CronSaid::of('@once 2027-06-31T09:00')['valid']);
        $this->assertFalse(CronSaid::of('@once tomorrow')['valid']);
        Carbon::setTestNow();
    }

    public function test_a_past_once_says_whether_it_ran_late_or_was_missed()
    {
        Carbon::setTestNow(Carbon::parse('2027-03-03 12:00', 'Asia/Bangkok'));
        $line = '@once 2027-03-03T09:00';

        $late = CronSaid::of($line, 'Asia/Bangkok', ran: fn () => ['at' => Carbon::parse('2027-03-03 09:42', 'Asia/Bangkok'), 'late' => true]);
        $this->assertSame('Once, Wed 3 Mar 2027 at 9:00: ran late, at 9:42', $late['said']);
        $this->assertSame([], $late['next']);

        $this->assertSame('Once, Wed 3 Mar 2027 at 9:00: ran', CronSaid::of($line, 'Asia/Bangkok', ran: fn () => ['at' => Carbon::parse('2027-03-03 09:00', 'Asia/Bangkok'), 'late' => false])['said']);
        $this->assertSame('Once, Wed 3 Mar 2027 at 9:00: missed so far, runs as soon as it can', CronSaid::of($line, 'Asia/Bangkok', ran: fn () => null)['said']);

        Carbon::setTestNow(Carbon::parse('2027-03-05 12:00', 'Asia/Bangkok'));
        $this->assertSame('Once, Wed 3 Mar 2027 at 9:00: missed', CronSaid::of($line, 'Asia/Bangkok', ran: fn () => null)['said']);

        // With nothing to ask (no workflow), only what it is
        $this->assertSame('Once, Wed 3 Mar 2027 at 9:00', CronSaid::of($line, 'Asia/Bangkok')['said']);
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

    public function test_a_span_that_runs_backwards_isnt_a_schedule()
    {
        // CronExpression lets these through but never runs them, and throws
        // when asked for their next time; the words once threw on the first
        foreach (['30-12/5 9 * * *', '0 9-5 * * *', '0 9 * * 5-1', '0 9 31-1 * *'] as $line) {
            $this->assertFalse(CronSaid::valid($line), $line);
            $of = CronSaid::of($line);
            $this->assertFalse($of['valid'], $line);
            $this->assertStringStartsWith('Not a schedule yet', $of['said']);
        }

        // Asked for in words all the same, it is said part by part
        $this->assertSame('Minute 30-12/5, hour 9, day *, month *, weekday *', CronSaid::words('30-12/5 9 * * *'));
        $this->assertSame('Minute 0, hour 9-5, day *, month *, weekday *', CronSaid::words('0 9-5 * * *'));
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
