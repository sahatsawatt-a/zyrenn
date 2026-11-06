<?php

namespace App\Mcp\Tools\Exercises;

use App\Http\Controllers\Exercise\ExerciseController;
use App\Mcp\Tools\ExerciseTool;
use App\Models\Exercise\Exercise;
use App\Support\Exercise\Settings;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Change an exercise, sending only what changes. Questions are changed by their "id" (get-exercise):
"add" puts new ones at the end, or after the question "after" names; "replace" writes questions
whole, each by its "id"; "delete" takes ids away; "move" puts a question after another ("after": null
for the top). Also "title", "intro", "settings" and "folder". Questions are written as create-exercise
says. Tries already handed in keep their scores. A blanks question's answer is fixed by replacing it with
its prompt rewritten: {"replace": [{"id": "q2", "kind": "blanks", "prompt": "V = [[I]] × [[R]] gives [[12]] V."}]}.
Example: {"ref_id": "k3x9m2p7qa", "add": [{"kind": "truefalse", "prompt": "An LED has a forward voltage.",
"answer": true}], "delete": ["q8xk2p1m"], "settings": {"pass": 80}}.
TEXT)]
class UpdateExercise extends ExerciseTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'title' => $schema->string()->max(255)->description('New title.'),
            'intro' => $schema->string()->max(ExerciseController::MAX_INTRO)->description('New intro, as Markdown.'),
            'add' => $this->questionsArgument($schema, 'Questions to add, at the end or after "after".'),
            'after' => $schema->string()->max(24)->description('With "add": the id of the question they go after.'),
            'replace' => $this->questionsArgument($schema, 'Questions written whole, each by its "id".'),
            'delete' => $schema->array()->max(200)->items($schema->string()->max(24))->description('Ids of questions to take away.'),
            'move' => $schema->array()->max(200)->items($schema->object([
                'id' => $schema->string()->max(24)->required(),
                'after' => $schema->string()->max(24)->description('The id it goes after; null for the top.'),
            ]))->description('Questions to move, in turn.'),
            'settings' => $this->settingsArgument($schema),
            'folder' => $this->folderArgument($schema, 'Move the exercise to this folder; folders that don\'t exist yet are created.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $owner = $this->targetOwner($request, changes: true);

        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'title' => ['sometimes', 'string', 'max:255'],
            'intro' => ['sometimes', 'nullable', 'string', 'max:'.ExerciseController::MAX_INTRO],
            'add' => ['sometimes', 'array'],
            'after' => ['sometimes', 'nullable', 'string', 'max:24'],
            'replace' => ['sometimes', 'array'],
            'replace.*.id' => ['required', 'string', 'max:24'],
            'delete' => ['sometimes', 'array'],
            'delete.*' => ['string', 'max:24'],
            'move' => ['sometimes', 'array'],
            'move.*.id' => ['required', 'string', 'max:24'],
            'move.*.after' => ['nullable', 'string', 'max:24'],
            ...Settings::rules(),
            'folder' => ['sometimes', 'nullable', 'string', 'max:1000'],
        ]);

        /** @var Exercise|null $exercise */
        $exercise = $this->find($owner, $validated['ref_id']);

        if (! $exercise) {
            return $this->notFound($validated['ref_id']);
        }

        $questions = $exercise->questions ?? [];
        // Where a question is now: asked again after each change moves them
        $at = function (string $id) use (&$questions): int|false {
            // One just added has no id yet, and still takes its place
            $found = array_search($id, array_map(fn (array $question) => $question['id'] ?? null, $questions), true);

            return $found === false ? false : (int) $found;
        };

        // Each whole, as sent: what is validated of them is their ids alone
        foreach ((array) $request->get('replace', []) as $whole) {
            $index = $at($whole['id']);

            if ($index === false) {
                return Response::error("Nothing was kept. There is no question {$whole['id']} to replace; add it instead.");
            }

            $questions[$index] = (array) $whole;
        }

        foreach ($validated['delete'] ?? [] as $id) {
            $index = $at($id);

            if ($index === false) {
                return Response::error("Nothing was kept. There is no question {$id} to delete.");
            }

            array_splice($questions, $index, 1);
        }

        if (isset($validated['add'])) {
            $after = $validated['after'] ?? null;
            $index = $after === null ? count($questions) : $at($after);

            if ($index === false) {
                return Response::error("Nothing was kept. There is no question {$after} to add after.");
            }

            array_splice($questions, $after === null ? $index : $index + 1, 0, array_map(fn (mixed $question) => (array) $question, array_values($validated['add'])));
        }

        foreach ($validated['move'] ?? [] as $move) {
            $from = $at($move['id']);

            if ($from === false) {
                return Response::error("Nothing was kept. There is no question {$move['id']} to move.");
            }

            [$moving] = array_splice($questions, $from, 1);
            $after = $move['after'] ?? null;
            $before = $after === null ? -1 : $at($after);

            if ($before === false) {
                return Response::error("Nothing was kept. There is no question {$after} to move after.");
            }

            array_splice($questions, $before + 1, 0, [$moving]);
        }

        $cleaned = $this->cleaned($questions);

        if ($cleaned instanceof Response) {
            return $cleaned;
        }

        $exercise->questions = $cleaned;

        if (array_key_exists('title', $validated)) {
            $exercise->title = $validated['title'];
        }

        if (array_key_exists('intro', $validated)) {
            $exercise->intro = (string) $validated['intro'];
        }

        if (array_key_exists('settings', $validated)) {
            $exercise->settings = Settings::of([...$exercise->rules(), ...$validated['settings']]);
        }

        if (array_key_exists('folder', $validated)) {
            $exercise->folder_id = $this->ensureFolderAt($owner, $validated['folder'] ?? '', $user)?->id;
        }

        $exercise->save();

        return Response::structured($this->answer($exercise->refresh(), ['question_ids' => array_column($exercise->questions, 'id')]));
    }
}
