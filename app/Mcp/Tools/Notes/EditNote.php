<?php

namespace App\Mcp\Tools\Notes;

use App\Mcp\Tools\NoteTool;
use App\Models\Note\Note;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Change part of a note, sending only what changes. Read the ids first with get-note: the outline, or
"find" for a block holding some words. Changes are made in order, and if one can't be made, none are.
Cheapest first:

- a few words: {"op": "replace_text", "block": id, "find": "Friday", "with": "Monday"}. "find" must
  be in the block exactly once, and "with" is plain words
- a table's row or cell: by the table's id, a row by its first cell's words or its number (1 is the
  first row, the header if there is one), a column by its header's words or its number:
  {"op": "replace_row", "block": id, "row": "Tea", "markdown": "| Tea | 45 |"}
  {"op": "insert_row", "block": id, "after": "Tea", "markdown": "| Cake | 90 |"} (no after/before: at the end)
  {"op": "delete_row", "block": id, "row": 3}
  {"op": "replace_cell", "block": id, "row": "Tea", "column": "Price", "markdown": "45"}
- a block: {"op": "replace", "block": id, "markdown": "..."} (it keeps its id)
- new blocks: {"op": "insert_after" or "insert_before", "block": id, "markdown": "..."}, or
  {"op": "append" or "prepend", "markdown": "..."} at the end or start of the note
- {"op": "delete", "block": id}; {"op": "move", "block": id, "after" or "before": id}

"block" can be a list item's id too: insert_after an item adds items there ("- one\n- two"), and
replace changes just that item. If someone has the note open, the change reaches them live and
what they are typing elsewhere is kept. With "base" (the "version" get-note gave, best, or an
updated_at), nothing is written if the note changed since: the answer says what changed, and the
version to send to write anyway. Answers with the ids of the blocks made or changed.
TEXT)]
class EditNote extends NoteTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'changes' => $this->changesArgument($schema)->required(),
            'base' => $this->sinceArgument($schema, 'The note as you read it: if it changed since, nothing is written and what changed is answered instead.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $owner = $this->targetOwner($request, changes: true);

        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            ...$this->changesRules('changes'),
            'base' => ['nullable', 'string', 'max:40'],
        ]);

        /** @var Note|null $note */
        $note = $this->find($owner, $validated['ref_id']);

        if (! $note) {
            return $this->notFound($validated['ref_id']);
        }

        $plan = $this->planEdit($note, array_values($validated['changes']), $validated['base'] ?? null, $owner);

        return $plan instanceof Response ? $plan : Response::structured($this->writeEdit($note, $plan, $user));
    }
}
