<?php

namespace App\Support\Voice;

use App\Jobs\CheckVoiceTake;
use App\Models\Drive\DriveFile;
use App\Models\User;
use App\Models\Voice\Voice;
use App\Models\Voice\VoiceTake;
use App\Support\Folders;
use App\Support\ThaiPay\BahtText;
use App\Support\Tts\Tts;
use App\Support\Whisper\Whisper;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Collection as EloquentCollection;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Number;
use RuntimeException;

/**
 * A voice of one's own (#87): its sentences recorded into its person's Drive,
 * each checked -- long enough, loud enough, not clipped, saying what it should
 * -- and the kept ones sent to text-to-speech (docker/tts) to learn from.
 */
final class Voices
{
    /** Shorter or longer than this, a recording is said again (seconds). */
    public const SHORTEST = 1.5;

    public const LONGEST = 15.0;

    /** Quieter than this on average, it is said again (dB below full scale). */
    public const QUIETEST = -38.0;

    /** More of the sentence heard wrong than this, it is said again. */
    public const MOST_WRONG = 0.25;

    /**
     * The sentences to record, as resources/js/lib/voice-sentences.json holds
     * them: [{n, lang, text}].
     *
     * @return list<array{n: int, lang: string, text: string}>
     */
    public static function sentences(): array
    {
        static $sentences = null;

        return $sentences ??= array_values((array) (json_decode((string) file_get_contents(resource_path('js/lib/voice-sentences.json')), true)['sentences'] ?? []));
    }

    /** @return array{n: int, lang: string, text: string}|null */
    public static function sentence(int $n): ?array
    {
        return collect(self::sentences())->firstWhere('n', $n);
    }

    /**
     * A sentence recorded: kept in its person's Drive, in "Voice recordings/
     * <name>", and checked in turn. A sentence said again takes the place of
     * the last time.
     */
    public static function record(Voice $voice, int $n, string $path, string $name): VoiceTake
    {
        $sentence = self::sentence($n) ?? throw new RuntimeException('There is no such sentence');
        $user = $voice->user;
        $folder = Folders::ensure($user->driveFolders(), 'Voice recordings/'.(trim(str_replace('/', '-', $voice->name)) ?: 'My voice'), $user);
        $file = DriveFile::keep($path, sprintf('%03d %s', $n, DriveFile::nameOnly($name) ?: 'take.webm'), $user, $folder, $user);

        $take = $voice->takes()->firstWhere('n', $n);

        if ($take !== null) {
            $old = $take->file;
            $take->update(['drive_file_id' => $file->id, 'state' => VoiceTake::CHECKING, 'heard' => null, 'cer' => null, 'problems' => null, 'seconds' => null]);
            $old?->delete();
        } else {
            $take = $voice->takes()->create(['n' => $n, 'lang' => $sentence['lang'], 'text' => $sentence['text'], 'drive_file_id' => $file->id, 'state' => VoiceTake::CHECKING]);
        }

        CheckVoiceTake::dispatch($take);

        return $take;
    }

    /**
     * How it sounds and what speech-to-text hears in it, against the sentence:
     * kept, and sent for the voice to learn from, or to be said again, and why.
     */
    public static function check(VoiceTake $take): void
    {
        $file = $take->file;

        if ($file === null || ! Storage::disk(DriveFile::DISK)->exists($file->path)) {
            $take->update(['state' => VoiceTake::FAILED, 'problems' => ['its recording is gone']]);

            return;
        }

        $path = Storage::disk(DriveFile::DISK)->path($file->path);

        try {
            $sound = Tts::measure($path, $file->name);
            $heard = Whisper::transcribe($path, $file->name, language: $take->lang === 'en' ? 'en' : 'th');
        } catch (RuntimeException $e) {
            $take->update(['state' => VoiceTake::FAILED, 'problems' => [$e->getMessage()]]);

            return;
        }

        $seconds = (float) ($sound['seconds'] ?? 0);
        $cer = self::wrongFor($take, $heard['text']);
        $problems = array_values(array_filter([
            $seconds < self::SHORTEST ? 'too short' : null,
            $seconds > self::LONGEST ? 'too long: a sentence should take under 15 seconds' : null,
            (float) ($sound['clipped'] ?? 0) > 0.001 ? 'clipped: too loud for the microphone' : null,
            is_numeric($sound['mean_db'] ?? null) && (float) $sound['mean_db'] < self::QUIETEST ? 'too quiet' : null,
            (float) ($sound['quiet_start'] ?? 0) > 1.5 || (float) ($sound['quiet_end'] ?? 0) > 2.0 ? 'a long silence before or after' : null,
            $cer > self::MOST_WRONG ? 'it doesn’t sound like the sentence' : null,
        ]));

        $take->update([
            'seconds' => $seconds, 'heard' => $heard['text'], 'cer' => round($cer, 4), 'problems' => $problems,
            'state' => $problems === [] ? VoiceTake::KEPT : VoiceTake::AGAIN,
        ]);

        if ($problems === []) {
            self::learnFrom($take, $path);
        }
    }

    /**
     * A kept recording sent for the voice to learn from; the first one kept
     * also becomes the clip it is copied from, so it speaks before it learns.
     */
    public static function learnFrom(VoiceTake $take, string $path): void
    {
        $voice = $take->voice;

        try {
            if ($voice->tts_voice === null) {
                $voice->update(['tts_voice' => Tts::keepVoice($path, $take->file->name ?? 'take.webm', $take->text, $voice->name)['id']]);
            }

            Tts::putTake((string) $voice->tts_voice, $take->n, $path, $take->file->name ?? 'take.webm', $take->text);
            $take->update(['learnt_from' => true]);
        } catch (RuntimeException) {
            // Kept all the same; sent again by the next one kept or a learning started
        }
    }

    /**
     * Learn it now, until `$until`.
     *
     * @throws RuntimeException when it cannot: too few recordings kept, or another learning
     */
    public static function train(Voice $voice, CarbonInterface $until): void
    {
        $kept = $voice->takes()->where('state', VoiceTake::KEPT)->count();

        if ($voice->tts_voice === null || $kept < Voice::LEARNS_FROM) {
            throw new RuntimeException('Keep at least '.Voice::LEARNS_FROM.' recordings first ('.$kept.' so far)');
        }

        // Any kept one not sent yet (text-to-speech was down when it was kept)
        foreach ($voice->takes()->where('state', VoiceTake::KEPT)->where('learnt_from', false)->with('file')->get() as $take) {
            if ($take->file !== null) {
                self::learnFrom($take, Storage::disk(DriveFile::DISK)->path($take->file->path));
            }
        }

        Tts::train((string) $voice->tts_voice, $until);
        self::refresh($voice);
    }

    /** Where its learning stands, asked of text-to-speech and kept on the voice. */
    public static function refresh(Voice $voice): Voice
    {
        if ($voice->tts_voice === null || ! Tts::on()) {
            return $voice;
        }

        try {
            $voice->update(['progress' => Tts::progress($voice->tts_voice)]);
        } catch (RuntimeException) {
            // As last known
        }

        return $voice;
    }

    /** When tonight's learning stops: the next train_to after now. */
    public static function endOfNight(Voice $voice, ?CarbonInterface $now = null): CarbonInterface
    {
        $now ??= now();
        [$h, $m] = array_map('intval', explode(':', $voice->train_to ?? '07:00'));
        $end = $now->copy()->setTime($h, $m);

        return $end->lessThanOrEqualTo($now) ? $end->addDay() : $end;
    }

    /**
     * The voices whose night starts this minute.
     *
     * @return EloquentCollection<int, Voice>
     */
    public static function dueTonight(?CarbonInterface $now = null): EloquentCollection
    {
        $now ??= now();

        return Voice::query()->where('nightly', true)->where('train_from', $now->format('H:i'))->whereNotNull('tts_voice')->get();
    }

    /** How much of a take's sentence was not heard, its numbers written as the sentence writes them. */
    public static function wrongFor(VoiceTake $take, string $heard): float
    {
        $heard = self::spelled($heard, $take->lang);

        return $take->lang === 'mixed' ? self::wrongMixed($take->text, $heard) : self::wrong($take->text, $heard);
    }

    /**
     * What was heard with its numbers in words, as the sentences write them:
     * speech-to-text writes "2 plus 7 is less than 10" and "12%", the
     * sentences "two plus seven is less than ten" and "twelve percent" --
     * in Thai words for a Thai or mixed sentence.
     */
    public static function spelled(string $heard, string $lang): string
    {
        $thai = $lang !== 'en';
        $heard = (string) preg_replace('/(?<=\d),(?=\d{3})/', '', $heard);

        if (! $thai) {
            $heard = (string) preg_replace_callback('/\b(\d+)(?:st|nd|rd|th)\b/i', fn (array $m) => ' '.Number::spellOrdinal((int) $m[1], 'en').' ', $heard);
        }

        return (string) preg_replace_callback('/(\d+)(?:\.(\d+))?\s*(%?)/', function (array $m) use ($thai) {
            $whole = (int) $m[1];
            $point = $m[2];
            $words = $thai
                ? BahtText::words($whole).($point === '' ? '' : 'จุด'.implode('', array_map(fn (string $d) => BahtText::words((int) $d), str_split($point))))
                : (string) Number::spell($point === '' ? $whole : (float) "{$whole}.{$point}", 'en');

            return ' '.$words.($m[3] === '' ? '' : ($thai ? 'เปอร์เซ็นต์' : ' percent')).' ';
        }, $heard);
    }

    /**
     * Characters heard wrong, over the sentence's: spaces, punctuation and case
     * left out, as #81 measured speech-to-text.
     */
    public static function wrong(string $said, string $heard): float
    {
        $plain = fn (string $s) => mb_str_split((string) preg_replace('/[\s\p{P}]+/u', '', mb_strtolower($s)));
        $a = $plain($said);
        $b = $plain($heard);

        if ($a === []) {
            return 0.0;
        }

        $previous = range(0, count($b));

        foreach ($a as $i => $ca) {
            $current = [$i + 1];

            foreach ($b as $j => $cb) {
                $current[] = min($previous[$j + 1] + 1, $current[$j] + 1, $previous[$j] + ($ca === $cb ? 0 : 1));
            }

            $previous = $current;
        }

        return min(1.0, $previous[count($b)] / count($a));
    }

    /**
     * How much of a sentence of Thai with English in it was not heard. Thai
     * speech-to-text writes the English words as Thai says them --
     * notification as โนติฟิเคชั่น, LINE as ไลน์ -- so they are not held
     * against it: what counts is the sentence's Thai, heard in its order,
     * with whatever the English became between (a longest common run of
     * letters, not an edit distance, so the English written in Thai costs
     * nothing). A sentence of other words still comes out far off.
     */
    public static function wrongMixed(string $said, string $heard): float
    {
        $thai = fn (string $s) => mb_str_split((string) preg_replace('/[^\p{Thai}0-9]+/u', '', $s));
        $a = $thai($said);
        $b = $thai($heard);

        if ($a === []) {
            return self::wrong($said, $heard);
        }

        $previous = array_fill(0, count($b) + 1, 0);

        foreach ($a as $ca) {
            $current = [0];

            foreach ($b as $j => $cb) {
                $current[] = $ca === $cb ? $previous[$j] + 1 : max($previous[$j + 1], $current[$j]);
            }

            $previous = $current;
        }

        return 1 - $previous[count($b)] / count($a);
    }

    /**
     * The voices someone may use: their own, each with how many recordings it keeps (kept_count).
     *
     * @return EloquentCollection<int, Voice>
     */
    public static function of(User $user): EloquentCollection
    {
        return Voice::query()->where('user_id', $user->id)->withCount([
            'takes as kept_count' => fn ($q) => $q->where('state', VoiceTake::KEPT),
        ])->latest()->get();
    }
}
