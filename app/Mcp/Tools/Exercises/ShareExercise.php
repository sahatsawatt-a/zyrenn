<?php

namespace App\Mcp\Tools\Exercises;

use App\Mcp\Tools\Concerns\SharesThing;
use App\Mcp\Tools\ExerciseTool;
use Laravel\Mcp\Server\Attributes\Description;

#[Description('Turn an exercise\'s public link on or off. On, anyone with the link can do it, with no account. Off, the link stops working, and tries made through it stay. Only do this when the user asked for it.')]
class ShareExercise extends ExerciseTool
{
    use SharesThing;
}
