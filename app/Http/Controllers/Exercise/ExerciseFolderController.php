<?php

namespace App\Http\Controllers\Exercise;

use App\Http\Controllers\FolderController;
use App\Models\Exercise\ExerciseFolder;

/**
 * The folders exercises are kept in.
 */
class ExerciseFolderController extends FolderController
{
    protected function folderModel(): string
    {
        return ExerciseFolder::class;
    }
}
