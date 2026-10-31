<?php

namespace App\Mcp\Tools\Exercises;

use App\Mcp\Tools\Concerns\ListsFolders;
use App\Mcp\Tools\ExerciseTool;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('List every exercise folder as a path (e.g. "Course/Lesson 3"), with how many exercises sit directly in it. Exercise folders are their own tree. Pass a path as "folder" to list-exercises, create-exercise or update-exercise.')]
class ListExerciseFolders extends ExerciseTool
{
    use ListsFolders;
}
