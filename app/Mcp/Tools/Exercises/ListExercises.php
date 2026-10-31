<?php

namespace App\Mcp\Tools\Exercises;

use App\Mcp\Tools\Concerns\ListsThings;
use App\Mcp\Tools\ExerciseTool;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('List exercises -- questions to answer, checked by the app -- most recently edited first, with how many questions each has. Optionally narrow to one folder, or search titles and intros. Example: {"folder": "Course"}.')]
class ListExercises extends ExerciseTool
{
    use ListsThings;
}
