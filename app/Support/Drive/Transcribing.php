<?php

namespace App\Support\Drive;

use App\Jobs\MeasureTranscriptRuns;
use App\Jobs\TranscribeDriveFile;
use App\Models\Drive\DriveFile;
use App\Models\Drive\Transcript;
use App\Models\Note\Note;
use App\Models\User;
use App\Support\Markdown\TiptapMarkdown;
use App\Support\Whisper\Whisper;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/**
 * The Drive's recordings made into words (#76): asked for from a file's
 * menu, done by speech-to-text (Whisper) on the slow-work queue one at a
 * time, kept as the file's Transcript -- how far it has got and the words so
 * far while it works, so the page can show both. What each run heard is kept
 * as it was (TranscriptRun), to measure against the ground truth someone
 * puts right by hand (TranscriptMeasure).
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
     * Whether `$file`'s words are kept from `$user` for now: someone who can
     * only look at it does not see them until they are checked to the end,
     * so mistakes are put right before anyone else reads them.
     */
    public static function heldFrom(DriveFile $file, ?User $user): bool
    {
        $transcript = $file->transcript;

        return $transcript !== null && ! $transcript->checked() && ! Gate::forUser($user)->allows('update', $file);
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
            // The ground truth is kept: what is heard afresh is measured against it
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

        $text = self::lines($heard['segments'], $heard['text']);

        $transcript->forceFill([
            'state' => Transcript::DONE,
            'progress' => 100,
            'text' => $text,
            'language' => $heard['language'],
            'duration_ms' => $heard['duration_ms'],
            'finished_at' => now(),
        ])->save();

        // What this run heard, kept as it is, and measured against the truth
        $file->transcriptRuns()->create([
            'model' => $heard['model'],
            'language' => $heard['language'],
            'backend' => $heard['backend'],
            'duration_ms' => $heard['duration_ms'],
            'text' => $text,
            'requested_by' => $transcript->requested_by,
            'finished_at' => now(),
        ]);

        if ($transcript->truth !== null) {
            MeasureTranscriptRuns::dispatch($file->id);
        }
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

    /**
     * Words put right by hand, kept the way transcribing writes them: a
     * piece a line, its words on one line with single spaces, and a piece
     * left empty -- its words taken out -- gone along with where it started.
     */
    public static function tidy(string $text): ?string
    {
        $lines = [];

        foreach (preg_split('/\R/u', $text) ?: [] as $line) {
            preg_match('/^\s*(\[\d{2}:\d{2}:\d{2}\])?\s*(.*)$/su', $line, $found);
            $words = trim((string) preg_replace('/\s+/u', ' ', $found[2] ?? ''));

            if ($words !== '') {
                $lines[] = ($found[1] ?? '') !== '' ? "{$found[1]} {$words}" : $words;
            }
        }

        return $lines ? implode("\n", $lines) : null;
    }

    /** Milliseconds as HH:MM:SS. */
    public static function clock(int $ms): string
    {
        $s = intdiv(max(0, $ms), 1000);

        return sprintf('%02d:%02d:%02d', intdiv($s, 3600), intdiv($s % 3600, 60), $s % 60);
    }

    /** About how long a paragraph of a note without times runs, in characters. */
    private const PARAGRAPH = 600;

    /**
     * A transcript's words to read: with `$time` a paragraph a piece, each
     * led by where it starts as `$time` writes it, else the pieces run
     * together into paragraphs of a readable length.
     *
     * @param  (callable(string, string): string)|null  $time
     * @return list<string>
     */
    public static function paragraphs(Transcript $transcript, ?callable $time = null): array
    {
        $said = [];
        $paragraph = '';

        foreach (explode("\n", (string) $transcript->words()) as $line) {
            $line = trim($line);

            if ($line === '') {
                continue;
            }

            $timed = preg_match('/^\[(\d\d:\d\d:\d\d)\]\s*(.*)$/u', $line, $m) === 1;

            if ($time !== null) {
                $said[] = $timed ? $time($m[1], $m[2]) : $line;

                continue;
            }

            $paragraph = trim($paragraph.' '.($timed ? $m[2] : $line));

            if (mb_strlen($paragraph) >= self::PARAGRAPH) {
                $said[] = $paragraph;
                $paragraph = '';
            }
        }

        if ($paragraph !== '') {
            $said[] = $paragraph;
        }

        return $said;
    }

    /**
     * The words of `$file`'s finished transcript as a note in the same
     * space, by `$by`: a link to the recording, then its words, with or
     * without `$times` (paragraphs).
     */
    public static function note(DriveFile $file, Transcript $transcript, User $by, bool $times = true): Note
    {
        $said = self::paragraphs($transcript, $times ? fn (string $at, string $words) => "**{$at}** {$words}" : null);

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
