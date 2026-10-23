<?php

namespace App\Models;

use App\Models\Concerns\HasRefId;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * Someone asked into a project who has no account yet (#72): their email,
 * the role they will have, and a link -- kept here only as its hash -- that
 * joins them once and runs out after a week.
 *
 * @property int $id
 * @property string $ref_id
 * @property int $project_id
 * @property string $email
 * @property string $role
 * @property int|null $invited_by
 * @property string $token sha-256 of the link's secret
 * @property Carbon $expires_at
 * @property Carbon|null $sent_at
 * @property string|null $sent_run the ref_id of the workflow run that sent it
 * @property Carbon|null $accepted_at
 * @property int|null $accepted_by
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['email', 'role', 'invited_by', 'token', 'expires_at', 'sent_at', 'sent_run', 'accepted_at', 'accepted_by'])]
class ProjectInvitation extends Model
{
    use HasRefId;

    /** How long a link may be used for. */
    public const DAYS = 7;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'expires_at' => 'datetime',
            'sent_at' => 'datetime',
            'accepted_at' => 'datetime',
        ];
    }

    /**
     * @return BelongsTo<Project, $this>
     */
    public function project(): BelongsTo
    {
        return $this->belongsTo(Project::class);
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function inviter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'invited_by');
    }

    /**
     * Not yet used, and not run out.
     *
     * @param  Builder<ProjectInvitation>  $query
     */
    public function scopeOpen(Builder $query): void
    {
        $query->whereNull('accepted_at')->where('expires_at', '>', now());
    }

    public function isOpen(): bool
    {
        return $this->accepted_at === null && $this->expires_at->isFuture();
    }
}
