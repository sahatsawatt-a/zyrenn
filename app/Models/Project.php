<?php

namespace App\Models;

use App\Models\Apps\ProjectType;
use App\Models\Chat\ChatRoom;
use App\Models\Concerns\HasRefId;
use App\Models\Concerns\OwnsContent;
use App\Models\Drive\DriveFile;
use App\Models\Planner\Post;
use App\Models\Product\ProductElement;
use App\Models\Product\ProductRequest;
use App\Models\Product\Requirement;
use App\Models\Table\Table;
use App\Models\Ticket\Ticket;
use App\Models\Workflow\Workflow;
use Database\Factories\ProjectFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/**
 * A shared space with the same notes, boards, tables and Drive a user has of
 * their own. What is in it belongs to the project, not to whoever made it, so
 * it stays when they leave and goes only when the project is deleted.
 *
 * @property int $id
 * @property string $ref_id
 * @property string $name
 * @property string $type its project type's key: what apps it shows, grouped how (App\Support\Apps)
 * @property array<string, bool>|null $apps its own switches, an app's key => on, over its type's
 * @property int|null $created_by
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['name'])]
class Project extends Model implements Owner
{
    /** @use HasFactory<ProjectFactory> */
    use HasFactory, HasRefId, OwnsContent;

    protected function casts(): array
    {
        return ['apps' => 'array'];
    }

    /** Runs the project: its members, its name, deleting it. */
    public const OWNER = 'owner';

    /** Makes and changes what is in it. */
    public const EDITOR = 'editor';

    /** Only looks. */
    public const VIEWER = 'viewer';

    public const ROLES = [self::OWNER, self::EDITOR, self::VIEWER];

    protected static function booted(): void
    {
        // Rows go with the database cascade, which skips model events -- but a
        // table's rows live in a database table of their own, dropped as it is deleted
        static::deleting(function (Project $project) {
            $project->tables()->each(fn (Table $table) => $table->delete());
        });

        static::deleted(function (Project $project) {
            Storage::disk(DriveFile::DISK)->deleteDirectory($project->driveDirectory());
        });
    }

    public function driveDirectory(): string
    {
        return 'drive/projects/'.$this->id;
    }

    /**
     * Everyone in the project, with their role.
     *
     * @return BelongsToMany<User, $this, Membership>
     */
    public function members(): BelongsToMany
    {
        return $this->belongsToMany(User::class)
            ->using(Membership::class)
            ->withPivot('id', 'ref_id', 'role')
            ->withTimestamps();
    }

    /**
     * Those asked in who have no account yet (#72), newest first.
     *
     * @return HasMany<ProjectInvitation, $this>
     */
    public function invitations(): HasMany
    {
        return $this->hasMany(ProjectInvitation::class)->latest('id');
    }

    /**
     * The workflow of the project's that sends its invitations, when one is chosen.
     *
     * @return BelongsTo<Workflow, $this>
     */
    public function inviteWorkflow(): BelongsTo
    {
        return $this->belongsTo(Workflow::class, 'invite_workflow_id');
    }

    /**
     * Each member's place in the project, to change or end.
     *
     * @return HasMany<Membership, $this>
     */
    public function memberships(): HasMany
    {
        return $this->hasMany(Membership::class);
    }

    /**
     * The project's chat groups.
     *
     * @return HasMany<ChatRoom, $this>
     */
    public function chatRooms(): HasMany
    {
        return $this->hasMany(ChatRoom::class);
    }

    /**
     * The parts of its product, in a tree of any depth.
     *
     * @return HasMany<ProductElement, $this>
     */
    public function productElements(): HasMany
    {
        return $this->hasMany(ProductElement::class);
    }

    /**
     * What people asked of its product, word for word.
     *
     * @return HasMany<ProductRequest, $this>
     */
    public function productRequests(): HasMany
    {
        return $this->hasMany(ProductRequest::class);
    }

    /**
     * What its product must do.
     *
     * @return HasMany<Requirement, $this>
     */
    public function requirements(): HasMany
    {
        return $this->hasMany(Requirement::class);
    }

    /**
     * What the project has been asked to fix or to add.
     *
     * @return HasMany<Ticket, $this>
     */
    public function tickets(): HasMany
    {
        return $this->hasMany(Ticket::class);
    }

    /**
     * What the project plans to put out on social media (#198).
     *
     * @return HasMany<Post, $this>
     */
    public function posts(): HasMany
    {
        return $this->hasMany(Post::class);
    }

    /**
     * Who made the project.
     *
     * @return BelongsTo<User, $this>
     */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /**
     * A new project, with whoever started it as its owner.
     */
    public static function start(User $by, string $name, string $type = ProjectType::GENERAL): self
    {
        return DB::transaction(function () use ($by, $name, $type) {
            $project = new self(['name' => $name]);
            $project->type = $type;
            $project->created_by = $by->id;
            $project->save();

            $project->members()->attach($by, ['role' => self::OWNER]);

            return $project;
        });
    }

    /**
     * The user's role here, or null when they are not a member.
     */
    public function roleOf(User $user): ?string
    {
        return $this->memberships()->where('user_id', $user->id)->value('role');
    }

    /**
     * Whether the membership is the last owner's: the project must keep one.
     */
    public function isLastOwner(Membership $membership): bool
    {
        return $membership->role === self::OWNER
            && $this->memberships()->where('role', self::OWNER)->count() === 1;
    }
}
