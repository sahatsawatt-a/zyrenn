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
Create an exercise: questions a student answers, checked by the app, with a score and a pass mark. It
is done on its own page, or in a note: a block "```exercise" with the line "ref: <ref_id>" shows it there.
TEXT."\n".ExerciseTool::QUESTION."\n".<<<'TEXT'
Example: {"title": "Ohm's law", "intro": "Use $V = IR$.", "questions": [{"kind": "number",
"prompt": "2 A through 5 Ω: how many volts?", "answer": 10, "unit": "V", "why": "2 × 5 = 10"}]}.
Fill in the blanks: {"kind": "blanks", "prompt": "Ohm's law says V = [[I | current]] × [[R]], so 2 A
through 5 Ω gives [[10]] V.", "blanks": [{"kind": "text"}, {"kind": "text"}, {"kind": "number",
"tolerance": 0.1, "unit": "V"}], "partial": true}.
A question written wrong is refused by its number, and nothing is kept.
TEXT)]
class CreateExercise extends ExerciseTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'title' => $schema->string()->max(255)->description('The exercise\'s title.')->required(),
            'intro' => $schema->string()->max(ExerciseController::MAX_INTRO)->description('Said before the questions, as Markdown.'),
            'questions' => $this->questionsArgument($schema, 'The questions, in order, each as above.'),
            'settings' => $this->settingsArgument($schema),
            'folder' => $this->folderArgument($schema, 'Folder to create the exercise in; folders that don\'t exist yet are created.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $owner = $this->targetOwner($request, changes: true);

        $validated = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'intro' => ['nullable', 'string', 'max:'.ExerciseController::MAX_INTRO],
            'questions' => ['nullable', 'array'],
            ...Settings::rules(),
            'folder' => ['nullable', 'string', 'max:1000'],
        ]);

        $questions = $this->cleaned($validated['questions'] ?? []);

        if ($questions instanceof Response) {
            return $questions;
        }

        $exercise = (new Exercise(['title' => $validated['title'], 'intro' => (string) ($validated['intro'] ?? '')]))->ownedBy($owner, $user);
        $exercise->questions = $questions;
        $exercise->settings = Settings::of($validated['settings'] ?? []);
        $exercise->folder_id = $this->ensureFolderAt($owner, $validated['folder'] ?? '', $user)?->id;
        $exercise->save();

        return Response::structured($this->answer($exercise->refresh(), [
            'question_ids' => array_column($exercise->questions, 'id'),
            'fence' => "```exercise\nref: {$exercise->ref_id}\ntitle: {$exercise->title}\n```",
        ]));
    }
}
