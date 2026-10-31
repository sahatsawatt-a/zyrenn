<?php

namespace App\Models\Exercise;

use App\Events\ExerciseChanged;
use App\Models\Concerns\BelongsToOwner;
use App\Models\Concerns\HasRefId;
use App\Models\Concerns\KeepsRevisions;
use App\Models\Concerns\RecordsEditor;
use App\Models\Concerns\TellsLists;
use App\Support\Exercise\Questions;
use App\Support\Exercise\Settings;
use Database\Factories\Exercise\ExerciseFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * Questions to answer, each checked on the server (Support\Exercise\Marking)
 * -- a choice, several, true or false, a number within a tolerance, words,
 * an order, pairs -- with an intro before them and settings for passing,
 * trying again and when answers are shown. Kept apart from notes, filed in
 * folders, and shown in a note by a ```exercise block naming its ref_id.
 *
 * @property int $id
 * @property string $ref_id
 * @property int|null $folder_id
 * @property string $title
 * @property string $intro
 * @property list<array<string, mixed>> $questions as Support\Exercise\Questions keeps them, right answers and all
 * @property array<string, mixed> $settings read through Settings::of()
 * @property int $revision
 * @property string|null $share_token the secret in its public link, while anyone with it may do it
 * @property Carbon|null $shared_at
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['title', 'intro'])]
class Exercise extends Model
{
    /** What its lists show of it: a question changed isn't news to them. */
    public const LISTED_BY = ['title', 'folder_id'];

    /** @use HasFactory<ExerciseFactory> */
    use BelongsToOwner, HasFactory, HasRefId, KeepsRevisions, RecordsEditor, TellsLists;

    /**
     * Mirror the column defaults so new instances match what the database stores.
     *
     * @var array<string, mixed>
     */
    protected $attributes = [
        'title' => '',
        'intro' => '',
        'questions' => '[]',
        'settings' => '{}',
        'revision' => 0,
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'questions' => 'array',
            'settings' => 'array',
            'revision' => 'integer',
            'shared_at' => 'datetime',
        ];
    }

    /** Its public link, while it is shared. */
    public function shareUrl(): ?string
    {
        return $this->share_token !== null ? route('exercises.public', $this->share_token) : null;
    }

    protected function revisedBy(): array
    {
        return ['title', 'intro', 'questions', 'settings', 'folder_id'];
    }

    protected function changed(string $what): ExerciseChanged
    {
        return new ExerciseChanged($this, $what);
    }

    /**
     * Its settings, each filled in with its default.
     *
     * @return array{pass: int, attempts: int|null, reveal: string, shuffle: bool, shuffle_options: bool}
     */
    public function rules(): array
    {
        return Settings::of($this->settings ?? []);
    }

    /** The most points it can give. */
    public function total(): int
    {
        return array_sum(array_map(fn (array $question) => (int) ($question['points'] ?? 1), $this->live()));
    }

    /**
     * Its questions whole enough to be done, drafts left out.
     *
     * @return list<array<string, mixed>>
     */
    public function live(): array
    {
        return Questions::live($this->questions);
    }

    /**
     * Get the folder the exercise is filed in, if any.
     *
     * @return BelongsTo<ExerciseFolder, $this>
     */
    public function folder(): BelongsTo
    {
        return $this->belongsTo(ExerciseFolder::class, 'folder_id');
    }

    /**
     * Everyone's tries at it.
     *
     * @return HasMany<ExerciseAttempt, $this>
     */
    public function attempts(): HasMany
    {
        return $this->hasMany(ExerciseAttempt::class);
    }
}
