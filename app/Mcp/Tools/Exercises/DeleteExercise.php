<?php

namespace App\Mcp\Tools\Exercises;

use App\Mcp\Tools\Concerns\DeletesThing;
use App\Mcp\Tools\ExerciseTool;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;

#[IsDestructive]
#[Description('Permanently delete an exercise, with everyone\'s tries at it. A note that shows it then says it is gone.')]
class DeleteExercise extends ExerciseTool
{
    use DeletesThing;
}
