<?php

namespace App\Support\Workflow\Steps;

use App\Support\Live\Collab;
use App\Support\Markdown\TiptapMarkdown;

/**
 * Read a note, found by its ref_id or title, as everyone has it now: its title
 * and its words as Markdown, for the steps after it.
 */
final class NoteRead implements Step
{
    public function run(StepContext $step): StepResult
    {
        $note = NoteSteps::note($step);
        Collab::flush($note);
        $note->refresh();

        return new StepResult([
            'ref_id' => $note->ref_id,
            'title' => $note->title,
            'markdown' => TiptapMarkdown::toMarkdown($note->openedContent()),
            'updated_at' => $note->updated_at?->toIso8601String(),
        ]);
    }
}
