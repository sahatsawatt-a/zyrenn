<?php

namespace App\Models\Exercise;

use App\Models\Folder;
use Database\Factories\Exercise\ExerciseFolderFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ExerciseFolder extends Folder
{
    /** @use HasFactory<ExerciseFolderFactory> */
    use HasFactory;

    /**
     * @return HasMany<Exercise, $this>
     */
    public function exercises(): HasMany
    {
        return $this->hasMany(Exercise::class, 'folder_id');
    }

    protected function itemModel(): string
    {
        return Exercise::class;
    }
}
