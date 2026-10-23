<?php

namespace App\Models\Voice;

use App\Models\Concerns\HasRefId;
use App\Models\User;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * A voice of one's own (#87): the sentences its person recorded, checked,
 * and what text-to-speech learnt from them, a night at a time. Theirs alone.
 *
 * @property int $id
 * @property string $ref_id
 * @property int $user_id
 * @property string $name
 * @property string|null $tts_voice
 * @property string|null $train_from
 * @property string|null $train_to
 * @property bool $nightly
 * @property int|null $picked
 * @property string $clip match: copies a recording in the sentence's language; first: always the first one kept
 * @property array<string, int>|null $clips the recording chosen for a language, by its sentence's number: {mixed: 10}
 * @property array<string, mixed>|null $progress
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 * @property-read User $user
 */
#[Fillable(['name', 'tts_voice', 'train_from', 'train_to', 'nightly', 'picked', 'clip', 'clips', 'progress'])]
class Voice extends Model
{
    use HasRefId;

    /** How many kept recordings before it may learn: about two minutes of speech. */
    public const LEARNS_FROM = 20;

    /** It copies one of its recordings in the sentence's language: English for English, mixed for mixed. */
    public const CLIP_MATCH = 'match';

    /** It always copies the first recording kept. */
    public const CLIP_FIRST = 'first';

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'nightly' => 'boolean',
            'picked' => 'integer',
            'clips' => 'array',
            'progress' => 'array',
        ];
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /**
     * @return HasMany<VoiceTake, $this>
     */
    public function takes(): HasMany
    {
        return $this->hasMany(VoiceTake::class);
    }

    /** The voice as text-to-speech speaks it: its saved point if one was picked, else its copy. */
    public function speaks(): ?string
    {
        if ($this->tts_voice === null) {
            return null;
        }

        return $this->picked !== null ? "{$this->tts_voice}@{$this->picked}" : $this->tts_voice;
    }
}
