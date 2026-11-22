<?php

namespace App\Models\Exercise;

use App\Events\ExerciseChanged;
use App\Models\Concerns\BelongsToOwner;
use App\Models\Concerns\HasRefId;
use App\Models\Concerns\KeepsRevisions;
use App\Models\Concerns\RecordsEditor;
use App\Models\Concerns\SharedByLink;
use App\Models\Concerns\TellsLists;
use App\Support\Exercise\Questions;
use App\Support\Exercise\Settings;
use App\Support\PublicLink;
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
    use BelongsToOwner, HasFactory, HasRefId, KeepsRevisions, RecordsEditor, SharedByLink, TellsLists;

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

    /** The link it is being done through, while it is. */
    private ?string $reachedBy = null;

    /** Done through this link: its own, or a shared folder's. */
    public function reachedThrough(string $token): static
    {
        $this->reachedBy = $token;

        return $this;
    }

    /**
     * What is sent to someone doing it by its link, its Drive pictures (in a
     * question, a why, a model answer) at the link's own address: they are not
     * signed in, so the Drive's would not show them (ExerciseShareController::file).
     *
     * @param  array<array-key, mixed>  $payload
     * @return array<array-key, mixed>
     */
    public function sharedPayload(array $payload): array
    {
        $token = $this->reachedBy ?? $this->share_token;

        if ($token === null) {
            return $payload;
        }

        $json = (string) json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $shared = (string) preg_replace('#(?<![\w/])/drive/files/([A-Za-z0-9]+)(?:/(?:original|raw))?#', '/shared/exercises/'.$token.'/files/$1', $json);

        return (array) json_decode($shared, true);
    }

    /** Whether a Drive file is one it shows, so those doing it by its link may have it. */
    public function shows(string $fileRef): bool
    {
        return str_contains((string) json_encode([$this->intro, $this->questions], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), '/drive/files/'.$fileRef);
    }

    /** Its public link, while it is shared. */
    public function shareUrl(): ?string
    {
        return $this->share_token !== null ? PublicLink::to('exercises.public', $this->share_token) : null;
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
     * @return array{pass: int, attempts: int|null, reveal: string, choose: bool, draw: int|null, draw_even: bool, shuffle: bool, shuffle_options: bool, minutes: int|null, opens_at: string|null, closes_at: string|null}
     */
    public function rules(): array
    {
        return Settings::of($this->settings ?? []);
    }

    /**
     * Its title, intro and settings as a save sends them -- its page's
     * autosave, update-exercise -- each only when it is sent, the settings
     * over those it has. Not saved yet.
     *
     * @param  array<string, mixed>  $given
     */
    public function applyEdits(array $given): void
    {
        if (array_key_exists('title', $given)) {
            $this->title = (string) $given['title'];
        }

        if (array_key_exists('intro', $given)) {
            $this->intro = (string) $given['intro'];
        }

        if (array_key_exists('settings', $given)) {
            $this->settings = Settings::of([...$this->rules(), ...$given['settings']]);
        }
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
