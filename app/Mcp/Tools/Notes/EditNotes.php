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
One change across several notes, such as a renamed topic, a section moved from one note to another,
or a note split in two. Use it when the notes must change together; for unrelated edits, edit-note
calls side by side are as cheap.

{"notes": [{"ref_id": "k3x9m2p7qa", "base": "<version>", "changes": [{"op": "replace_text",
"block": "ab12cd34", "find": "Old name", "with": "New name"}]}, ...]}

Each note's "changes" are those edit-note takes, and "base" works as there. Every note is checked
first: if any change can't be made, or any note changed since its base, nothing is written in any
of them, and the answer says which and why. Answers each note as edit-note does.
TEXT)]
class EditNotes extends NoteTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'notes' => $schema->array()->max(20)->items($schema->object([
                'ref_id' => $schema->string()->max(16)->description('The note\'s ref_id.')->required(),
                'base' => $this->sinceArgument($schema, 'The note as you read it.'),
                'changes' => $this->changesArgument($schema)->required(),
            ]))->description('The notes and the changes in each.')->required(),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $owner = $this->targetOwner($request, changes: true);

        $validated = $request->validate([
            'notes' => ['required', 'array', 'min:1', 'max:20'],
            'notes.*.ref_id' => ['required', 'string', 'max:16', 'distinct'],
            'notes.*.base' => ['nullable', 'string', 'max:40'],
            ...$this->changesRules('notes.*.changes'),
        ]);

        // Every one worked out before any is written
        $plans = [];

        foreach ($validated['notes'] as $one) {
            /** @var Note|null $note */
            $note = $this->find($owner, $one['ref_id']);

            if (! $note) {
                return Response::error("Nothing was written: there is no note \"{$one['ref_id']}\" here.");
            }

            $plan = $this->planEdit($note, array_values($one['changes']), $one['base'] ?? null, $owner);

            if ($plan instanceof Response) {
                return Response::error("Nothing was written: in note {$note->ref_id} (\"{$note->title}\"), ".lcfirst($this->errorText($plan)));
            }

            $plans[] = [$note, $plan];
        }

        return Response::structured([
            'notes' => array_map(fn (array $planned) => $this->writeEdit($planned[0], $planned[1], $user), $plans),
        ]);
    }

    /** What an error answer says. */
    private function errorText(Response $response): string
    {
        return (string) $response->content();
    }
}
