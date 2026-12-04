<?php

namespace Tests\Unit;

use App\Support\Lines;
use App\Support\Note\Quiz;
use PHPUnit\Framework\TestCase;

class LinesTest extends TestCase
{
    public function test_text_is_split_where_its_lines_end_and_nowhere_else()
    {
        $this->assertSame(['one', 'two', '', 'three', ''], Lines::of("one\r\ntwo\r\rthree\n"));
        $this->assertSame([''], Lines::of(''));

        // Each has the byte 0x85 in it, where `\R` without `u` breaks
        foreach (['迷家青年酒店', 'ฅน', 'ฤๅษี', 'Ångström'] as $word) {
            $this->assertSame([$word, 'after'], Lines::of("{$word}\nafter"));
        }

        // Not all UTF-8, a file's text still has its lines
        $this->assertSame(["caf\xE9", 'two'], Lines::of("caf\xE9\ntwo"));
    }

    public function test_a_quiz_in_thai_or_chinese_keeps_its_words()
    {
        $quiz = Quiz::read("? ฤๅษี อยู่ที่ไหน\n- 酒店\n+ ป่า");

        $this->assertSame('ฤๅษี อยู่ที่ไหน', $quiz['questions'][0]['text'] ?? null);
        $this->assertSame(['酒店', 'ป่า'], array_column($quiz['questions'][0]['options'], 'text'));
    }
}
