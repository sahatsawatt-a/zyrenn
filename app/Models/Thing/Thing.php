<?php

namespace App\Models\Thing;

use App\Models\Concerns\BelongsToOwner;
use App\Models\Concerns\HasRefId;
use App\Models\Concerns\TellsLists;
use App\Models\Project;
use App\Models\User;
use App\Support\Things\ThingParts;
use App\Support\Things\ThingProblem;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;

/**
 * A thing: a real board -- an ESP32 on a robot, a sensor by the door --
 * that talks to the app over its MQTT broker (docker/mqtt). It logs in with
 * its ref_id and its secret, hears what it is told on things/<ref>/in and
 * says what it has to on things/<ref>/out. One's own, or a project's: seen
 * by its members, told what to do by its owners and editors.
 *
 * @property int $id
 * @property string $ref_id
 * @property string $name
 * @property string $secret
 * @property bool $online
 * @property Carbon|null $last_seen_at
 * @property array<string, mixed>|null $last_message
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['name'])]
#[Hidden(['secret'])]
class Thing extends Model
{
    use BelongsToOwner, HasRefId, TellsLists;

    /**
     * What its lists show of it: they follow it as these change, not as each
     * message it says is kept (last_message, last_seen_at).
     */
    public const LISTED_BY = ['name', 'online', 'settings', 'parts'];

    /** What a thing is told on: things/<ref>/in. */
    public const IN = 'in';

    /** What a thing says on: things/<ref>/out. */
    public const OUT = 'out';

    protected static function booted(): void
    {
        // Every thing has a secret to log in with from the start
        static::creating(function (self $thing) {
            if (blank($thing->secret ?? null)) {
                $thing->secret = self::newSecret();
            }
        });
    }

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'secret' => 'encrypted',
            'online' => 'boolean',
            'last_seen_at' => 'datetime',
            'last_message' => 'array',
            // What is wired to it, and its own settings (Support\Things\ThingParts)
            'parts' => 'array',
            'settings' => 'array',
        ];
    }

    /**
     * Its own settings, checked as kept: its board, and how long any output
     * may stay on.
     *
     * @return array{board: string, most_on_cap: int|float}
     */
    public function settingsOf(): array
    {
        $settings = $this->getAttribute('settings');

        return ThingParts::settings(is_array($settings) ? $settings : [], fn (string $problem) => throw new ThingProblem($problem));
    }

    /**
     * What is wired to it, as kept.
     *
     * @return list<array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}>
     */
    public function partsOf(): array
    {
        $parts = $this->getAttribute('parts');

        /** @var list<array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}> */
        return is_array($parts) ? array_values(array_filter($parts, 'is_array')) : [];
    }

    /** A secret a board can keep in its sketch: letters and digits only. */
    public static function newSecret(): string
    {
        return Str::random(24);
    }

    /** One of its two topics: what it is told (in) or what it says (out). */
    public function topic(string $way): string
    {
        return "things/{$this->ref_id}/{$way}";
    }

    /** Whether someone may see it, and what it says. */
    public function seenBy(User $user): bool
    {
        $owner = $this->owner();

        return $owner instanceof Project ? Gate::forUser($user)->allows('view', $owner) : $this->user_id === $user->id;
    }

    /** Whether someone may tell it what to do, rename it or take it away. */
    public function toldBy(User $user): bool
    {
        $owner = $this->owner();

        return $owner instanceof Project ? Gate::forUser($user)->allows('contribute', $owner) : $this->user_id === $user->id;
    }
}
