<?php

namespace App\Support\Drive;

use App\Jobs\TranscribeDriveFile;
use App\Models\Drive\DriveFile;
use App\Models\Drive\Transcript;
use App\Models\Note\Note;
use App\Models\User;
use App\Support\Markdown\TiptapMarkdown;
use App\Support\Whisper\Whisper;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/**
 * The Drive's recordings made into words (#76): asked for from a file's
 * menu, done by speech-to-text (Whisper) on the slow-work queue one at a
 * time, kept as the file's Transcript -- how far it has got and the words so
 * far while it works, so the page can show both.
 */
final class Transcribing
{
    /** How often, at most, a run's progress is written while it works, in seconds. */
    private const SAVE_EVERY = 1.0;

    /** Whether `$file` is a recording that can be transcribed, on a machine that can. */
    public static function wanted(DriveFile $file): bool
    {
        return Whisper::on() && in_array($file->kind, ['audio', 'video'], true);
    }

    /**
     * Puts `$file` in line to be transcribed, again if it was before, as
     * asked by `$by`.
     */
    public static function start(DriveFile $file, ?User $by = null): Transcript
    {
        $transcript = $file->transcript()->updateOrCreate([], [
            'state' => Transcript::WAITING,
            'progress' => 0,
            'language' => null,
            'duration_ms' => null,
            'text' => null,
            'error' => null,
            'requested_by' => $by?->id,
            'started_at' => null,
            'finished_at' => null,
        ]);

        TranscribeDriveFile::dispatch($transcript->id)->afterCommit();

        return $transcript;
    }

    /**
     * Does the transcribing `$transcript` waits for, keeping how it goes on
     * it. Whatever stops it is kept as why.
     */
    public static function run(Transcript $transcript): void
    {
        $file = $transcript->file;

        if ($file === null || $transcript->state !== Transcript::WAITING) {
            return;
        }

        $disk = Storage::disk(DriveFile::DISK);

        if (! Whisper::on() || ! $disk->exists($file->path)) {
            self::fail($transcript, Whisper::on() ? 'Its contents are gone.' : 'Transcribing is not set up on this machine.');

            return;
        }

        $transcript->forceFill(['state' => Transcript::WORKING, 'started_at' => now(), 'progress' => 0, 'text' => null])->save();

        // How far it has got and the words so far, written at most once a
        // second: pieces of words can come faster than that
        /** @var list<string> $lines added to by the closures below */
        $lines = [];
        $progress = 0;
        $savedAt = 0.0;
        $keep = function (bool $now = false) use ($transcript, &$lines, &$progress, &$savedAt): void {
            if (! $now && microtime(true) - $savedAt < self::SAVE_EVERY) {
                return;
            }

            $savedAt = microtime(true);
            $transcript->forceFill(['progress' => min(99, $progress), 'text' => $lines ? implode("\n", $lines) : null])->save();
        };

        try {
            $heard = Whisper::transcribe(
                $disk->path($file->path),
                $file->name,
                function (int $percent) use (&$progress, $keep) {
                    $progress = $percent;
                    $keep();
                },
                function (string $words, string $at) use (&$lines, $keep) {
                    if ($words !== '') {
                        $lines[] = ($at !== '' ? "[{$at}] " : '').$words;
                        $keep();
                    }
                },
            );
        } catch (RuntimeException $e) {
            self::fail($transcript, $e->getMessage().'.');

            return;
        }

        $transcript->forceFill([
            'state' => Transcript::DONE,
            'progress' => 100,
            'text' => self::lines($heard['segments'], $heard['text']),
            'language' => $heard['language'],
            'duration_ms' => $heard['duration_ms'],
            'finished_at' => now(),
        ])->save();
    }

    /** `$transcript` could not be done, and why. */
    public static function fail(Transcript $transcript, string $why): void
    {
        $transcript->forceFill(['state' => Transcript::FAILED, 'error' => mb_substr($why, 0, 2000), 'finished_at' => now()])->save();
    }

    /**
     * The words as lines, each after where it starts -- "[00:01:05] the
     * words" -- or as they came when there are no pieces (nothing was said).
     *
     * @param  list<array{from: int|null, to: int|null, text: string}>  $segments
     */
    public static function lines(array $segments, string $text): string
    {
        $lines = [];

        foreach ($segments as $segment) {
            if ($segment['text'] !== '') {
                $lines[] = '['.self::clock($segment['from'] ?? 0).'] '.$segment['text'];
            }
        }

        return $lines ? implode("\n", $lines) : $text;
    }

    /** Milliseconds as HH:MM:SS. */
    public static function clock(int $ms): string
    {
        $s = intdiv(max(0, $ms), 1000);

        return sprintf('%02d:%02d:%02d', intdiv($s, 3600), intdiv($s % 3600, 60), $s % 60);
    }

    /**
     * The words of `$file`'s finished transcript as a note in the same
     * space, by `$by`: a link to the recording, then a paragraph a piece,
     * each led by where it starts.
     */
    public static function note(DriveFile $file, Transcript $transcript, User $by): Note
    {
        $said = [];

        foreach (explode("\n", (string) $transcript->text) as $line) {
            $line = trim($line);

            if ($line !== '') {
                $said[] = preg_match('/^\[(\d\d:\d\d:\d\d)\]\s*(.*)$/u', $line, $m) === 1 ? "**{$m[1]}** {$m[2]}" : $line;
            }
        }

        $about = array_filter([
            $transcript->language !== null && $transcript->language !== 'auto' ? 'in '.strtoupper($transcript->language) : null,
            $transcript->duration_ms !== null ? self::clock($transcript->duration_ms).' long' : null,
        ]);
        $markdown = 'What ['.str_replace(['[', ']'], '', $file->name).']('.$file->url().') says'.($about ? ', '.implode(', ', $about) : '').".\n\n".implode("\n\n", $said);

        $note = (new Note(['title' => mb_substr('Transcript: '.$file->name, 0, 255), 'content' => TiptapMarkdown::toDoc($markdown)]))->ownedBy($file->owner(), $by);
        $note->save();

        return $note;
    }
}
