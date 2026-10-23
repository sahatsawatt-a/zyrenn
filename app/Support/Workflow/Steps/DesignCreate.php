<?php

namespace App\Support\Workflow\Steps;

use App\Models\Design\Design;
use App\Support\Design\DesignText;
use App\Support\Design\OpenScad;
use App\Support\Folders;

/**
 * Create a 3D or Laser CAD design: text written in Zyrenn's design language,
 * saved as a design of the workflow's owner, in a folder by its path.
 * Checks CAD syntax with DesignText before saving to catch errors early.
 *
 * The text may be OpenSCAD instead ("written": openscad, or either to tell
 * by looking): read into a design first, what it can't make a problem by
 * its OpenSCAD line, what it reads only near enough given out as notes.
 */
final class DesignCreate implements Step
{
    public const EMPTY = [
        'ref_id' => null,
        'title' => null,
        'url' => null,
        'valid' => false,
        'problems' => [],
        'error_summary' => '',
        'source' => '',
        'notes' => [],
    ];

    public function run(StepContext $step): StepResult
    {
        $owner = $step->owner();
        $actor = $step->actor();
        $title = trim((string) $step->template('title'));

        if ($title === '') {
            $title = 'AI Generated Design';
        }

        $source = trim((string) $step->template('source'));

        if ($source === '') {
            throw new StepFailed('The design source came out empty.');
        }

        $written = (string) ($step->setting('written') ?: 'either');
        $notes = [];

        if ($written === 'openscad' || ($written === 'either' && OpenScad::looksLike($source))) {
            $scad = OpenScad::translate($source);

            if ($scad['problems'] !== []) {
                return new StepResult([
                    ...self::EMPTY,
                    'title' => $title,
                    'problems' => $scad['problems'],
                    'error_summary' => implode("\n", array_map(fn ($p) => "OpenSCAD line {$p['line']}: {$p['message']}", $scad['problems'])),
                ]);
            }

            $source = $scad['source'];
            $notes = $scad['notes'];
        }

        $read = DesignText::read($source);
        $problems = $read['problems'];
        $isValid = count($problems) === 0;
        $errorLines = array_map(fn ($p) => "Line {$p['line']}: {$p['message']}", $problems);
        $errorSummary = implode("\n", $errorLines);

        $strict = (bool) ($step->setting('strict') ?? false);

        if (! $isValid && $strict) {
            throw new StepFailed("CAD syntax error(s):\n{$errorSummary}");
        }

        if (! $isValid) {
            return new StepResult([
                'ref_id' => null,
                'title' => $title,
                'url' => null,
                'valid' => false,
                'problems' => $problems,
                'error_summary' => $errorSummary,
                'source' => $source,
                'notes' => $notes,
            ]);
        }

        $design = (new Design([
            'title' => mb_substr($title, 0, 255),
            'source' => $source,
        ]))->ownedBy($owner, $actor);

        $folder = trim((string) $step->template('folder'));
        if ($folder !== '') {
            $design->folder_id = Folders::ensure($owner->designFolders(), $folder, $actor)?->id;
        }

        $design->save();
        $design->refresh();

        return new StepResult([
            'ref_id' => $design->ref_id,
            'title' => $design->title,
            'url' => route('designs.show', $design),
            'valid' => true,
            'problems' => [],
            'error_summary' => '',
            'source' => $source,
            'notes' => $notes,
        ]);
    }
}
