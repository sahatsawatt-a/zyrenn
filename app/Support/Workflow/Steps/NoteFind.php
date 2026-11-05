<?php

namespace App\Support\Workflow\Steps;

use App\Models\Note\Note;

/**
 * Find notes whose title has these words, the latest changed first: enough of
 * each to read one or link to it, not their words.
 */
final class NoteFind implements Step
{
    public function run(StepContext $step): StepResult
    {
        $limit = max(1, min(200, (int) $step->setting('limit')));
        $search = trim((string) $step->template('search'));
        $words = addcslashes(mb_strtolower($search), '%_\\');

        $notes = $step->owner()->notes()
            ->when($search !== '', fn ($query) => $query->whereRaw('lower(title) like ?', ["%{$words}%"]))
            ->latest('updated_at')
            ->limit($limit)
            ->get(['id', 'ref_id', 'title', 'updated_at'])
            ->map(fn (Note $note) => [
                'ref_id' => $note->ref_id,
                'title' => $note->title,
                'updated_at' => $note->updated_at?->toIso8601String(),
            ])->values()->all();

        return new StepResult(['notes' => $notes, 'count' => count($notes)]);
    }
}
