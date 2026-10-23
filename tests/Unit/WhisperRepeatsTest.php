<?php

namespace Tests\Unit;

use App\Support\Whisper\Repeats;
use PHPUnit\Framework\TestCase;

/**
 * What Whisper says more than once is taken out (#84), and nothing else is.
 */
class WhisperRepeatsTest extends TestCase
{
    private const SAID = 'ปัจจุบันนี้ แมลงที่ไม่สามารถพับปีกไปข้างหลังได้ มีเพียงแมลงปอและแมลงชีปะขาว';

    public function test_a_run_said_again_and_again_is_kept_once()
    {
        $this->assertSame('ขอบคุณครับ', Repeats::once('ขอบคุณครับขอบคุณครับขอบคุณครับ'));
        $this->assertSame('thank you very much', Repeats::once('thank you very much thank you very much'));
    }

    public function test_a_sentence_started_again_is_cut_where_it_comes_round()
    {
        // As Pathumma said one FLEURS sentence: twice over, the second time cut short
        $this->assertSame(self::SAID, Repeats::overAgain(self::SAID.'ปัจจุบันนี้ แมลงที่ไม่สามารถพับปีกไปด้'));
    }

    public function test_a_piece_saying_again_what_one_just_before_said_is_left_out()
    {
        $tidy = Repeats::tidy([
            ['from' => 0, 'to' => 4000, 'text' => 'Welcome to the weekly call, everyone.'],
            ['from' => 4000, 'to' => 8000, 'text' => 'Welcome to the weekly call, everyone.'],
            ['from' => 8000, 'to' => 9000, 'text' => 'Yes.'],
            ['from' => 9000, 'to' => 10000, 'text' => 'Yes.'],
            ['from' => 10000, 'to' => 14000, 'text' => 'Shipping is on Friday.'],
        ]);

        $this->assertSame(['Welcome to the weekly call, everyone.', 'Yes.', 'Yes.', 'Shipping is on Friday.'], array_column($tidy, 'text'));
        $this->assertSame([0, 8000, 9000, 10000], array_column($tidy, 'from'));
    }

    public function test_words_said_once_are_left_as_they_are()
    {
        $segments = [
            ['from' => 0, 'to' => 5000, 'text' => self::SAID],
            ['from' => 5000, 'to' => 9000, 'text' => 'Room 1101, then 2020 and 1999.'],
        ];

        $this->assertSame($segments, Repeats::tidy($segments));
    }
}
