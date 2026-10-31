<?php

namespace Tests\Unit;

use App\Support\Drive\VideoCodec;
use Tests\TestCase;

class VideoCodecTest extends TestCase
{
    private function codecOf(string $bytes): ?string
    {
        $path = tempnam(sys_get_temp_dir(), 'codec-');
        file_put_contents($path, $bytes);

        try {
            return VideoCodec::of($path);
        } finally {
            unlink($path);
        }
    }

    public function test_it_reads_the_picture_tracks_codec_past_the_sound_and_the_bytes()
    {
        $this->assertSame('hvc1', $this->codecOf(self::movie('hvc1')));
        $this->assertSame('avc1', $this->codecOf(self::movie('avc1')));
    }

    public function test_it_says_nothing_of_what_is_no_movie()
    {
        $this->assertNull($this->codecOf('{"not": "a video"}'));
        // Cut off before its index
        $this->assertNull($this->codecOf(substr(self::movie('hvc1'), 0, 40)));
        $this->assertNull(VideoCodec::of('/nowhere/at/all.mov'));
    }
}
