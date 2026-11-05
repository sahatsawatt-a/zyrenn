<?php

namespace App\Models\Exercise;

use App\Models\Folder;
use App\Support\PublicLink;
use Database\Factories\Exercise\ExerciseFolderFactory;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * @property string|null $share_token the secret in its public link, while anyone with it may do what it holds
 * @property Carbon|null $shared_at
 * @property bool $share_later whether its link takes in exercises added after it was shared
 * @property list<int>|null $share_exercises what its link holds, when it doesn't follow it
 */
class ExerciseFolder extends Folder
{
    /** @use HasFactory<ExerciseFolderFactory> */
    use HasFactory;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'shared_at' => 'datetime',
            'share_later' => 'boolean',
            'share_exercises' => 'array',
        ];
    }

    /**
     * @return HasMany<Exercise, $this>
     */
    public function exercises(): HasMany
    {
        return $this->hasMany(Exercise::class, 'folder_id');
    }

    public function shareUrl(): ?string
    {
        return $this->share_token !== null ? PublicLink::to('exercise-folders.public', $this->share_token) : null;
    }

    /**
     * What anyone with its link may do: what is in it or a folder under it,
     * and if it was told not to follow it, only what was there then.
     * An exercise moved out is out of the link, either way.
     *
     * @return Builder<Exercise>
     */
    public function sharedExercises(): Builder
    {
        return Exercise::query()
            ->whereIn('folder_id', $this->subtreeIds())
            ->when(! $this->share_later, fn (Builder $query) => $query->whereKey($this->share_exercises ?? []));
    }

    /** What its link holds right now, written down: what it stays to, once it no longer follows. */
    public function holdWhatItHas(): void
    {
        $this->share_exercises = array_values(array_map(intval(...), Exercise::query()->whereIn('folder_id', $this->subtreeIds())->pluck('id')->all()));
    }

    /** The exercise's own address under this folder's link. */
    public function tokenFor(Exercise $exercise): string
    {
        return $this->share_token.'-'.$exercise->ref_id;
    }

    protected function itemModel(): string
    {
        return Exercise::class;
    }
}
