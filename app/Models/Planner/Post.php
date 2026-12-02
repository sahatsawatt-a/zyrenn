<?php

namespace App\Models\Planner;

use App\Models\Concerns\HasRefId;
use App\Models\Concerns\TellsLists;
use App\Models\Project;
use App\Models\User;
use App\Support\Planner\Platforms;
use Database\Factories\Planner\PostFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * A post a project plans to put out on social media (#198): what it says,
 * its pictures, a version for each platform -- each checked against what
 * that platform takes (Platforms) -- when it goes, and how far it has got:
 * a draft, approved by someone, scheduled, then published by the project's
 * workflows (Publishing): posted, or failed on a platform, to be tried again.
 *
 * @property int $id
 * @property string $ref_id
 * @property int $project_id
 * @property string $title
 * @property string $text
 * @property list<array{src: string, name: string}>|null $pictures
 * @property array<string, array{on: bool, text: string}>|null $versions
 * @property Carbon|null $at
 * @property string $status
 * @property array<string, array{state: string, url?: string|null, error?: string|null, at: string}>|null $results
 * @property int|null $created_by
 * @property int|null $updated_by
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['title', 'text', 'pictures', 'versions', 'at', 'status', 'results'])]
class Post extends Model
{
    /** @use HasFactory<PostFactory> */
    use HasFactory, HasRefId, TellsLists;

    public const DRAFT = 'draft';

    public const APPROVED = 'approved';

    public const SCHEDULED = 'scheduled';

    /** Handed to the project's workflows, each platform's outcome to come. */
    public const PUBLISHING = 'publishing';

    public const POSTED = 'posted';

    public const FAILED = 'failed';

    public const STATUSES = [self::DRAFT, self::APPROVED, self::SCHEDULED, self::PUBLISHING, self::POSTED, self::FAILED];

    /** How far it has got when what it says can no longer change. */
    public const OUT = [self::PUBLISHING, self::POSTED];

    /** What the Planner's list and calendar show of it: the rest is told only when opened. */
    public const LISTED_BY = ['title', 'text', 'pictures', 'versions', 'at', 'status', 'results'];

    /** @var array<string, mixed> */
    protected $attributes = ['title' => '', 'text' => '', 'status' => self::DRAFT];

    protected function casts(): array
    {
        return [
            'pictures' => 'array',
            'versions' => 'array',
            'results' => 'array',
            'at' => 'datetime',
        ];
    }

    /** @return BelongsTo<Project, $this> */
    public function project(): BelongsTo
    {
        return $this->belongsTo(Project::class);
    }

    /** @return BelongsTo<User, $this> */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /**
     * Each platform's version, every platform there.
     *
     * @return array<string, array{on: bool, text: string}>
     */
    public function versionsOf(): array
    {
        return Platforms::versions($this->versions);
    }

    /**
     * What stands in the way of it going out, by platform.
     *
     * @return array<string, list<string>>
     */
    public function problems(): array
    {
        return Platforms::problems($this->text, $this->pictures ?? [], $this->versionsOf());
    }

    /**
     * The platforms it goes to.
     *
     * @return list<string>
     */
    public function goingTo(): array
    {
        return array_keys(array_filter($this->versionsOf(), fn (array $version) => $version['on']));
    }

    /** It can be approved or published: it goes somewhere, and nothing stands in the way there. */
    public function ready(): bool
    {
        return $this->goingTo() !== [] && $this->problems() === [];
    }

    /**
     * What the Planner page shows of it.
     *
     * @return array<string, mixed>
     */
    public function card(): array
    {
        return [
            'ref_id' => $this->ref_id,
            'title' => $this->title,
            'text' => $this->text,
            'pictures' => $this->pictures ?? [],
            'versions' => $this->versionsOf(),
            'at' => $this->at?->toIso8601String(),
            'status' => $this->status,
            'results' => (object) ($this->results ?? []),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
