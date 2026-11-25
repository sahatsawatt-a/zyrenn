<?php

namespace App\Support\Workflow\Steps;

use App\Models\Drive\DriveFile;
use App\Support\Code\Codebase;
use App\Support\Code\CodeFailed;
use App\Support\Code\Copies;
use App\Support\Code\Fingerprint;
use App\Support\Code\Pieces;
use App\Support\Code\Similar;
use Illuminate\Support\Facades\Storage;

/**
 * The Code steps: a codebase -- a zip in the Drive, as "GitHub: read a
 * repository" keeps one -- listed, cut into pieces, the pieces fingerprinted,
 * and the alike among them found. Each step is of use on its own: the files
 * counted by language, pieces of any text fingerprinted, any fingerprints
 * compared. Beside them, jscpd's own count of what is copied (Copies).
 *
 * What one hands the next is too large for a step to give out (a run keeps
 * at most Engine::MAX_OUTPUT_BYTES of each), so it is kept in the Drive as a
 * JSON file -- replaced on the next run, not piled up -- and the step gives
 * out that file and a few numbers. The next step is given the file.
 */
final class CodeSteps implements Step
{
    /** What each step's JSON file is, so the next can tell it was given the right one. */
    private const PIECES = 'zyrenn.code.pieces';

    private const FINGERPRINTS = 'zyrenn.code.fingerprints';

    private const SIMILAR = 'zyrenn.code.similar';

    private const COPIES = 'zyrenn.code.copies';

    /** Copies a step gives out at most; the file keeps every one. */
    private const MOST_COPIES = 100;

    /** Pieces cut from one codebase at most. */
    private const MOST_PIECES = 60000;

    /** Files a list gives out at most; the counts are of them all. */
    private const MOST_LISTED = 500;

    public function run(StepContext $step): StepResult
    {
        try {
            return new StepResult(match ($step->node['type']) {
                'code.files' => self::files($step),
                'code.pieces' => self::pieces($step),
                'code.fingerprint' => self::fingerprint($step),
                'code.similar' => self::similar($step),
                'code.copies' => self::copies($step),

                default => throw new StepFailed("This app doesn't know the Code step \"{$step->node['type']}\"."),
            });
        } catch (CodeFailed $e) {
            throw new StepFailed($e->getMessage());
        }
    }

    /**
     * A codebase's files, and how much there is of each language.
     *
     * @return array<string, mixed>
     */
    private static function files(StepContext $step): array
    {
        $zip = DriveSteps::file($step, 'file');
        $listed = [];
        $languages = [];
        $count = 0;

        foreach (Codebase::files(DriveSteps::path($zip), ...self::patterns($step)) as $file) {
            $lines = substr_count($file['text'], "\n") + 1;
            $languages[$file['language']]['files'] = ($languages[$file['language']]['files'] ?? 0) + 1;
            $languages[$file['language']]['lines'] = ($languages[$file['language']]['lines'] ?? 0) + $lines;
            $count++;

            if (count($listed) < self::MOST_LISTED) {
                $listed[] = ['path' => $file['path'], 'language' => $file['language'], 'lines' => $lines];
            }
        }

        uasort($languages, fn (array $a, array $b) => $b['lines'] <=> $a['lines']);

        return [
            'files' => $listed,
            'count' => $count,
            'lines' => array_sum(array_column($languages, 'lines')),
            'languages' => $languages,
            'cut' => $count > count($listed),
        ];
    }

    /**
     * A codebase cut into pieces: its functions and blocks, or windows of
     * lines. Kept in the Drive, with their text.
     *
     * @return array<string, mixed>
     */
    private static function pieces(StepContext $step): array
    {
        $zip = DriveSteps::file($step, 'file');
        $by = $step->setting('by') === 'windows' ? 'windows' : 'blocks';
        $least = max(3, (int) ($step->setting('least') ?: 6));
        $window = max(4, (int) ($step->setting('window') ?: 30));
        $pieces = [];
        $files = 0;

        foreach (Codebase::files(DriveSteps::path($zip), ...self::patterns($step)) as $file) {
            $files++;

            foreach (Pieces::of($file['path'], $file['language'], $file['text'], $by, $least, $window) as $piece) {
                $pieces[] = ['id' => count($pieces) + 1, ...$piece];

                if (count($pieces) >= self::MOST_PIECES) {
                    break 2;
                }
            }
        }

        $kept = self::keep($step, self::named($step, $zip, 'pieces'), ['kind' => self::PIECES, 'from' => $zip->ref_id, 'by' => $by, 'pieces' => $pieces]);

        return [
            'file' => DriveSteps::summary($kept),
            'count' => count($pieces),
            'files' => $files,
            'lines' => array_sum(array_column($pieces, 'lines')),
            'cut' => count($pieces) >= self::MOST_PIECES,
        ];
    }

    /**
     * Each piece's fingerprint: from a pieces file, or from a list of texts
     * an earlier step gave out (notes, messages) -- anything with text.
     *
     * @return array<string, mixed>
     */
    private static function fingerprint(StepContext $step): array
    {
        $names = $step->setting('names') !== 'ignore';
        $run = max(2, min(12, (int) ($step->setting('run') ?: Fingerprint::RUN)));
        // Lists of values are told apart in code; a list of texts is words
        $data = $step->setting('data') !== 'keep' && filled($step->setting('file'));
        $given = DriveSteps::fileIfAny($step, 'file');
        $pieces = $given !== null ? self::read($given, self::PIECES)['pieces'] : self::listed($step);
        $prints = [];

        foreach ($pieces as $at => $piece) {
            $tokens = Fingerprint::tokens((string) ($piece['text'] ?? ''), $names);

            // Too few tokens to say anything by; or a list of values, not code
            if (count($tokens) < $run * 2 || ($data && Fingerprint::isData($tokens))) {
                continue;
            }

            $prints[] = [
                'id' => (int) ($piece['id'] ?? $at + 1),
                'path' => (string) ($piece['path'] ?? ''),
                'start' => (int) ($piece['start'] ?? 1),
                'end' => (int) ($piece['end'] ?? 1),
                'lines' => (int) ($piece['lines'] ?? 1),
                'tokens' => count($tokens),
                'signature' => Fingerprint::signature($tokens, $run),
            ];
        }

        $kept = self::keep($step, self::named($step, $given, 'fingerprints'), ['kind' => self::FINGERPRINTS, 'names' => $names, 'run' => $run, 'pieces' => $prints]);

        return ['file' => DriveSteps::summary($kept), 'count' => count($prints), 'left_out' => count($pieces) - count($prints)];
    }

    /**
     * Groups of alike pieces, the largest repeat first: a few given out,
     * all of them kept in the Drive, and a report to read.
     *
     * @return array<string, mixed>
     */
    private static function similar(StepContext $step): array
    {
        $given = DriveSteps::file($step, 'file');
        $prints = self::read($given, self::FINGERPRINTS)['pieces'];
        $least = max(0.3, min(1.0, ((float) ($step->setting('least') ?: 80)) / 100));
        $longest = max(1, (int) ($step->setting('lines') ?: 1));
        $prints = array_values(array_filter($prints, fn (array $print) => $print['lines'] >= $longest));
        $groups = Similar::groups($prints, $least, $step->setting('same_file') !== 'no');
        $most = max(1, min(50, (int) ($step->setting('most') ?: 20)));
        $kept = self::keep($step, self::named($step, $given, 'similar'), ['kind' => self::SIMILAR, 'least' => $least, 'groups' => $groups]);
        $report = Similar::report($groups, $most);

        return [
            'groups' => array_slice($groups, 0, $most),
            'count' => count($groups),
            'repeated' => array_sum(array_column($groups, 'repeated')),
            'compared' => count($prints),
            'text' => $report,
            'file' => DriveSteps::summary($kept),
        ];
    }

    /**
     * The copies jscpd finds in a codebase: how much is copied, by language,
     * the longest copies given out, every one kept in the Drive, a report to
     * read, and whether it is over the share the step allows.
     *
     * @return array<string, mixed>
     */
    private static function copies(StepContext $step): array
    {
        $zip = DriveSteps::file($step, 'file');
        $how = [
            'lines' => max(2, min(1000, (int) ($step->setting('lines') ?: 5))),
            'tokens' => max(10, min(10000, (int) ($step->setting('tokens') ?: 50))),
            'mode' => in_array($step->setting('mode'), Copies::MODES, true) ? (string) $step->setting('mode') : 'mild',
        ];
        $found = Copies::find(Codebase::files(DriveSteps::path($zip), ...self::patterns($step)), $how);
        $most = max(1, min(self::MOST_COPIES, (int) ($step->setting('most') ?: 20)));
        $total = $found['total'];
        $allowed = $step->setting('over');
        $copy = fn (array $clone) => [
            'language' => $clone['format'],
            'lines' => $clone['lines'],
            'tokens' => $clone['tokens'],
            'a' => $clone['a'],
            'b' => $clone['b'],
            'code' => $clone['fragment'],
        ];
        $kept = self::keep($step, self::named($step, $zip, 'copies'), [
            'kind' => self::COPIES,
            'from' => $zip->ref_id,
            ...$how,
            'files' => $found['files'],
            'total' => $total,
            'formats' => $found['formats'],
            'copies' => array_map($copy, $found['clones']),
            'cut' => $found['cut'],
        ]);

        return [
            'percent' => $total['percentage'],
            'copied_lines' => $total['duplicatedLines'],
            'lines' => $total['lines'],
            'files' => $found['files'],
            'count' => $total['clones'],
            'languages' => array_map(fn (array $each) => [
                'percent' => $each['percentage'],
                'copied_lines' => $each['duplicatedLines'],
                'lines' => $each['lines'],
                'count' => $each['clones'],
            ], $found['formats']),
            'copies' => array_map($copy, array_slice($found['clones'], 0, $most)),
            // Only when a share is set: over it, a later step can say so
            'over' => $allowed !== null && $allowed !== '' && (float) $total['percentage'] > (float) $allowed,
            'text' => Copies::report($found, $most),
            'file' => DriveSteps::summary($kept),
        ];
    }

    /**
     * What a pieces or fingerprints file holds, made sure it is that.
     *
     * @return array<string, mixed>
     */
    private static function read(DriveFile $file, string $kind): array
    {
        $data = json_decode((string) file_get_contents(DriveSteps::path($file)), true);

        if (! is_array($data) || ($data['kind'] ?? null) !== $kind || ! is_array($data['pieces'] ?? null)) {
            $what = $kind === self::PIECES ? '"Code: split into pieces"' : '"Code: fingerprint"';

            throw new StepFailed("\"{$file->name}\" is not what {$what} keeps: give it that step's file.");
        }

        return $data;
    }

    /**
     * Pieces from a list an earlier step gave out: each a text, or a record
     * with one.
     *
     * @return list<array<string, mixed>>
     */
    private static function listed(StepContext $step): array
    {
        $given = $step->template('items');

        if (! is_array($given) || $given === []) {
            throw new StepFailed('There is nothing to fingerprint: a pieces file, or a list of texts.');
        }

        return array_map(fn ($one, $at) => is_array($one)
            ? ['id' => $one['id'] ?? $at + 1, 'path' => (string) ($one['path'] ?? $one['title'] ?? $one['name'] ?? ''), 'text' => (string) ($one['text'] ?? $one['content'] ?? $one['body'] ?? ''), 'lines' => substr_count((string) ($one['text'] ?? ''), "\n") + 1]
            : ['id' => $at + 1, 'path' => '', 'text' => (string) $one, 'lines' => substr_count((string) $one, "\n") + 1], $given, array_keys($given));
    }

    /**
     * The patterns a step keeps to, and leaves out.
     *
     * @return array{list<string>, list<string>}
     */
    private static function patterns(StepContext $step): array
    {
        return [Codebase::patterns($step->text('only')), Codebase::patterns($step->text('not'))];
    }

    /** A file's name for what a step keeps: the step's own, else from what it was made from. */
    private static function named(StepContext $step, ?DriveFile $from, string $what): string
    {
        $name = DriveFile::nameOnly($step->text('name'));

        if ($name !== '') {
            return str_ends_with(strtolower($name), '.json') ? $name : "{$name}.json";
        }

        $stem = $from ? (string) preg_replace('/-(pieces|fingerprints|similar|copies)$/', '', pathinfo($from->name, PATHINFO_FILENAME)) : 'texts';

        return "{$stem}-{$what}.json";
    }

    /**
     * Data kept as a JSON file in the step's folder: the file of that name
     * there written over, so a run each night keeps one, not hundreds.
     *
     * @param  array<string, mixed>  $data
     */
    private static function keep(StepContext $step, string $name, array $data): DriveFile
    {
        $json = (string) json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
        $folder = DriveSteps::folder($step);
        $there = $step->owner()->driveFiles()->where('name', $name)->where('folder_id', $folder?->id)->latest('id')->first();

        if ($there !== null) {
            Storage::disk(DriveFile::DISK)->put($there->path, $json);
            $there->forceFill(['size' => strlen($json), 'updated_by' => $step->run->actor()->id])->save();
            $there->touch();

            return $there;
        }

        $temp = (string) tempnam(sys_get_temp_dir(), 'code-');
        file_put_contents($temp, $json);

        try {
            return DriveFile::keep($temp, $name, $step->owner(), $folder, $step->run->actor());
        } finally {
            @unlink($temp);
        }
    }
}
