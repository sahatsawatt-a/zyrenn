<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\User;
use App\Models\Voice\Voice;
use App\Models\Voice\VoiceTake;
use App\Support\Voice\Voices;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * The Lab's Voice tab: text-to-speech tried plainly (#83), and a voice of
 * one's own (#87) -- sentences recorded into one's Drive, each checked, the
 * kept ones learnt from at night, spoken at a saved point. Speech, both ways,
 * faked.
 */
class LabVoiceTest extends TestCase
{
    use RefreshDatabase;

    private const ENGINES = [
        ['key' => 'f5_thai', 'name' => 'F5-TTS Thai', 'about' => 'Copies a voice.', 'langs' => ['th', 'en', 'mixed'], 'voices' => [], 'copies' => true],
        ['key' => 'kokoro', 'name' => 'Kokoro', 'about' => 'English.', 'langs' => ['en'], 'voices' => ['af_heart'], 'copies' => false],
    ];

    /**
     * Text-to-speech on: these engines, and a recording that sounds like
     * `$sound` (from /measure).
     *
     * @param  array<string, mixed>  $sound
     */
    private array $sound = [];

    private function fakeTts(array $sound = ['seconds' => 4.2, 'mean_db' => -22.0, 'peak_db' => -3.0, 'clipped' => 0, 'quiet_start' => 0.3, 'quiet_end' => 0.4]): void
    {
        // Faked once: a second Http::fake of the same address would be answered by the first
        $this->sound = $sound;

        if (config('services.tts.url')) {
            return;
        }

        config(['services.tts.url' => 'http://tts:3000']);
        Http::fake([
            'tts:3000/health' => Http::response(['ok' => true, 'engines' => self::ENGINES, 'voices' => []]),
            'tts:3000/speak' => Http::response('RIFFwav', 200, ['Content-Type' => 'audio/wav', 'X-Took-Ms' => '1800', 'X-Seconds' => '3.10']),
            'tts:3000/measure' => fn () => Http::response($this->sound),
            'tts:3000/voices' => Http::response(['id' => 'abcdef123456', 'name' => 'Mine']),
            'tts:3000/voices/abcdef123456/takes/*' => Http::response(['ok' => true, 'takes' => 1]),
            'tts:3000/voices/abcdef123456/train/stop' => Http::response(['state' => 'stopping']),
            'tts:3000/voices/abcdef123456/train' => fn (Request $r) => Http::response($r->method() === 'GET'
                ? ['state' => 'training', 'update' => 600, 'saved' => [300, 600], 'running' => true, 'takes' => 20]
                : ['state' => 'starting']),
        ]);
    }

    private string $heard = '';

    private function record(User $user, Voice $voice, int $n, string $heard): VoiceTake
    {
        $this->heard = $heard;
        $this->fakeWhisper(fn () => [['type' => 'result', 'text' => $this->heard, 'language' => 'th', 'duration_ms' => 4200, 'backend' => 'cuda', 'segments' => []]]);
        $this->actingAs($user)->post(route('lab.voice.record', $voice), ['n' => $n, 'audio' => UploadedFile::fake()->create('take.webm', 40, 'audio/webm')], ['Accept' => 'application/json'])
            ->assertCreated()
            ->assertJsonPath('state', VoiceTake::CHECKING);
        $this->work();

        return $voice->takes()->where('n', $n)->firstOrFail();
    }

    public function test_text_is_spoken_by_an_engine_and_in_ones_own_voice()
    {
        $this->fakeTts();
        $user = User::factory()->create();

        $this->actingAs($user)->getJson(route('lab.voice'))->assertOk()->assertJsonPath('on', true)->assertJsonPath('engines.1.key', 'kokoro')->assertJsonPath('sentences', 525);
        $this->actingAs($user)->post(route('lab.voice.speak'), ['text' => 'Hello there.', 'engine' => 'kokoro', 'voice' => 'af_heart', 'lang' => 'en'], ['Accept' => 'application/json'])
            ->assertOk()
            ->assertHeader('Content-Type', 'audio/wav')
            ->assertHeader('X-Seconds', '3.1');

        // One's own voice goes by its ref_id here, and by its id there, at a saved point
        $voice = Voice::query()->forceCreate(['user_id' => $user->id, 'name' => 'Mine', 'tts_voice' => 'abcdef123456', 'picked' => 600]);
        $this->actingAs($user)->post(route('lab.voice.speak'), ['text' => 'สวัสดีครับ', 'engine' => 'f5_thai', 'voice' => $voice->ref_id, 'lang' => 'th'])->assertOk();
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/speak') && $r['voice'] === 'abcdef123456@600');
        $this->actingAs($user)->post(route('lab.voice.speak'), ['text' => 'สวัสดีครับ', 'engine' => 'f5_thai', 'voice' => $voice->ref_id.'@300', 'lang' => 'th'])->assertOk();
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/speak') && $r['voice'] === 'abcdef123456@300');

        // It copies a recording in the sentence's language, unless told to keep to its first
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/speak') && ($r['clip'] ?? null) === Voice::CLIP_MATCH);
        $this->actingAs($user)->patchJson(route('lab.voice.update', $voice), ['clip' => Voice::CLIP_FIRST])->assertOk()->assertJsonPath('clip', Voice::CLIP_FIRST);
        $this->actingAs($user)->post(route('lab.voice.speak'), ['text' => 'เปิด Drive', 'engine' => 'f5_thai', 'voice' => $voice->ref_id, 'lang' => 'mixed'])->assertOk();
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/speak') && ($r['clip'] ?? null) === Voice::CLIP_FIRST);
        $this->actingAs($user)->patchJson(route('lab.voice.update', $voice), ['clip' => 'any'])->assertJsonValidationErrors('clip');

        // A recording chosen for a language goes along; only a kept one of that language
        $voice->update(['clip' => Voice::CLIP_MATCH]);
        $voice->takes()->create(['n' => 10, 'lang' => 'mixed', 'text' => 'ใน Lab ให้เลือกแท็บ Speech', 'state' => VoiceTake::KEPT]);
        $voice->takes()->create(['n' => 11, 'lang' => 'en', 'text' => 'Burn peat.', 'state' => VoiceTake::AGAIN]);
        $this->actingAs($user)->patchJson(route('lab.voice.update', $voice), ['clips' => ['mixed' => 10]])->assertOk()->assertJsonPath('clips', ['mixed' => 10]);
        $this->actingAs($user)->patchJson(route('lab.voice.update', $voice), ['clips' => ['en' => 11]])->assertStatus(422);
        $this->actingAs($user)->patchJson(route('lab.voice.update', $voice), ['clips' => ['en' => 10]])->assertStatus(422);
        $this->actingAs($user)->post(route('lab.voice.speak'), ['text' => 'เปิด Drive', 'engine' => 'f5_thai', 'voice' => $voice->ref_id, 'lang' => 'mixed'])->assertOk();
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/speak') && ($r['clips'] ?? null) === '{"mixed":10}');
        // Back to chosen for it
        $this->actingAs($user)->patchJson(route('lab.voice.update', $voice), ['clips' => ['mixed' => null]])->assertOk()->assertJsonPath('clips', []);

        // Not another's, and only an engine it has
        $this->actingAs(User::factory()->create())->postJson(route('lab.voice.speak'), ['text' => 'x', 'engine' => 'f5_thai', 'voice' => $voice->ref_id, 'lang' => 'th'])->assertForbidden();
        $this->actingAs($user)->postJson(route('lab.voice.speak'), ['text' => 'x', 'engine' => 'piper', 'lang' => 'th'])->assertJsonValidationErrors('engine');
    }

    public function test_a_sentence_recorded_is_kept_in_the_drive_checked_and_learnt_from()
    {
        $this->fakeTts();
        Storage::fake(DriveFile::DISK);
        $user = User::factory()->create();
        $ref = $this->actingAs($user)->postJson(route('lab.voice.store'), ['name' => 'Mine'])->assertCreated()->assertJsonPath('next.n', 1)->json('ref_id');
        $voice = Voice::query()->where('ref_id', $ref)->firstOrFail();
        $first = Voices::sentence(1);

        // Said right: kept, copied as its voice, and sent to learn from
        $take = $this->record($user, $voice, 1, $first['text']);
        $this->assertSame(VoiceTake::KEPT, $take->state);
        $this->assertSame([], $take->problems);
        $this->assertTrue($take->learnt_from);
        $this->assertSame('abcdef123456', $voice->fresh()->tts_voice);
        $this->assertSame('Voice recordings', $take->file->folder->parent->name ?? $take->file->folder->name);
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/voices/abcdef123456/takes/1') && $r->method() === 'PUT');

        // Said wrong and too quiet: to be said again, and why
        $this->fakeTts(['seconds' => 3.0, 'mean_db' => -45.0, 'peak_db' => -20.0, 'clipped' => 0, 'quiet_start' => 0.2, 'quiet_end' => 0.2]);
        $again = $this->record($user, $voice, 2, 'อะไรก็ไม่รู้');
        $this->assertSame(VoiceTake::AGAIN, $again->state, json_encode($again->problems));
        $this->assertContains('too quiet', $again->problems);
        $this->assertContains('it doesn’t sound like the sentence', $again->problems);

        $this->actingAs($user)->getJson(route('lab.voice.show', $voice))
            ->assertJsonPath('kept', 1)
            ->assertJsonPath('takes.1.state', VoiceTake::AGAIN)
            ->assertJsonPath('next.n', 3)
            // The next of each language, to record what one chooses, and how many of each are left
            ->assertJsonPath('next_in.th.n', 4)
            ->assertJsonPath('next_in.mixed.n', 5)
            ->assertJsonPath('next_in.en.n', 3)
            ->assertJsonPath('left', ['th' => 178, 'mixed' => 120, 'en' => 225]);
        $this->actingAs($user)->getJson(route('lab.voice.show', [$voice, 'after' => 5]))
            ->assertJsonPath('next_in.th.n', 6)
            ->assertJsonPath('next_in.en.n', 7);

        // Let go of: out of the Drive and what it learns from
        $file = $take->file;
        $this->actingAs($user)->deleteJson(route('lab.voice.forget', [$voice, 1]))->assertOk()->assertJsonPath('kept', 0);
        $this->assertModelMissing($file);
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/voices/abcdef123456/takes/1') && $r->method() === 'DELETE');

        // One's own: no one else's to see or record into
        $this->actingAs(User::factory()->create())->getJson(route('lab.voice.show', $voice))->assertForbidden();
    }

    public function test_it_learns_once_enough_is_kept_now_or_at_night()
    {
        $this->fakeTts();
        $user = User::factory()->create();
        $voice = Voice::query()->forceCreate(['user_id' => $user->id, 'name' => 'Mine', 'tts_voice' => 'abcdef123456']);

        $this->actingAs($user)->postJson(route('lab.voice.train', $voice), ['hours' => 1])->assertUnprocessable()->assertJsonPath('message', 'Keep at least 20 recordings first (0 so far).');

        foreach (Voices::sentences() as $s) {
            if ($s['n'] > Voice::LEARNS_FROM) {
                break;
            }
            $voice->takes()->create(['n' => $s['n'], 'lang' => $s['lang'], 'text' => $s['text'], 'state' => VoiceTake::KEPT, 'seconds' => 4.0, 'learnt_from' => true]);
        }

        $this->travelTo(now()->setTime(13, 0));
        $this->actingAs($user)->postJson(route('lab.voice.train', $voice), ['hours' => 2])
            ->assertOk()
            ->assertJsonPath('progress.state', 'training')
            ->assertJsonPath('progress.saved', [300, 600])
            ->assertJsonPath('minutes', 1.3);
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/train') && $r->method() === 'POST' && (int) $r['until'] === now()->addHours(2)->getTimestamp());

        $this->actingAs($user)->postJson(route('lab.voice.stop', $voice))->assertOk();
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/train/stop'));

        // Picked a saved point to speak with; and set to learn at night, it starts at its hour
        $this->actingAs($user)->patchJson(route('lab.voice.update', $voice), ['picked' => 600, 'nightly' => true, 'train_from' => '22:30', 'train_to' => '06:00'])
            ->assertOk()->assertJsonPath('picked', 600);
        Http::fake(['tts:3000/voices/abcdef123456/train' => Http::response(['state' => 'starting'])]);
        $this->travelTo(now()->setTime(22, 30));
        $this->artisan('voices:nightly')->expectsOutputToContain('Mine is learning until 06:00')->assertSuccessful();
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/train') && $r->method() === 'POST' && (int) $r['until'] === now()->addDay()->setTime(6, 0)->getTimestamp());
    }

    public function test_how_wrong_a_sentence_was_heard()
    {
        $this->assertSame(0.0, Voices::wrong('สวัสดี ครับ', 'สวัสดีครับ'));
        $this->assertEqualsWithDelta(0.1, Voices::wrong('สวัสดีครับ', 'สวัสดีคับ'), 0.0001);
        $this->assertSame(1.0, Voices::wrong('Hello', ''));

        // Thai with English in it: the English heard in Thai letters is not held against it
        $said = 'ระบบจะส่ง notification ไปที่ LINE ทุกเช้าเวลาแปดโมงครึ่ง';
        $this->assertGreaterThan(Voices::MOST_WRONG, Voices::wrong($said, 'ระบบจะส่งโนติฟิเคชั่นไปที่ไลน์ทุกเช้าเวลาแปดโมงครึ่ง'));
        $this->assertSame(0.0, Voices::wrongMixed($said, 'ระบบจะส่งโนติฟิเคชั่นไปที่ไลน์ทุกเช้าเวลาแปดโมงครึ่ง'));
        $this->assertSame(0.0, Voices::wrongMixed('ใน Lab ให้เลือกแท็บ Speech แล้วกด Transcribe', 'ในแล็บให้เลือกแท็บสปีดจ์แล้วกด transcribe'));
        // Words left out still count; another sentence is far off
        $this->assertEqualsWithDelta(0.22, Voices::wrongMixed($said, 'ระบบจะส่งโนติฟิเคชั่นไปที่ไลน์เช้าเวลาแปดโมง'), 0.01);
        $this->assertGreaterThan(Voices::MOST_WRONG, Voices::wrongMixed($said, 'วันนี้อากาศดีมากไปเที่ยวทะเลกันไหม'));

        // Numbers heard as digits are the words the sentence writes, in its language
        $this->assertSame('two plus seven is less than ten .', trim((string) preg_replace('/\s+/', ' ', Voices::spelled('2 plus 7 is less than 10.', 'en'))));
        $this->assertSame(0.0, Voices::wrong('Take the lift to the seventh floor, twelve percent faster.', Voices::spelled('Take the lift to the 7th floor, 12% faster.', 'en')));
        $this->assertSame(0.0, Voices::wrong('It costs one thousand five hundred baht.', Voices::spelled('It costs 1,500 baht.', 'en')));
        $this->assertSame(0.0, Voices::wrongMixed('พี่เขาเป็น project manager ดูแลทีมสิบห้าคน', Voices::spelled('พี่เขาเป็นโปรเจกต์เมเนเจอร์ดูแลทีม 15 คน', 'mixed')));
        $this->assertSame(0.0, Voices::wrong('ยอดขายเพิ่มขึ้นยี่สิบเอ็ดเปอร์เซ็นต์', Voices::spelled('ยอดขายเพิ่มขึ้น 21%', 'th')));
    }
}
