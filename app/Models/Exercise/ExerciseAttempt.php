<?php

namespace App\Models\Exercise;

use App\Models\User;
use App\Support\Exercise\PartialMarks;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * One person's try at an exercise: their answers by question id, what each
 * came to once checked, and, once they hand it in, their score. Kept for
 * them -- they see their own tries and their best -- and for the
 * exercise's owners and editors, who see everyone's. Someone doing it
 * through its shared link without signing in is a guest: the name they
 * gave, and the secret their browser keeps (Support\Exercise\Guest).
 *
 * @property int $id
 * @property int $exercise_id
 * @property int|null $user_id
 * @property string|null $guest_name
 * @property string|null $guest_key
 * @property array<string, mixed> $answers
 * @property array<string, mixed> $marks by question id {right, points}: "right" is wholly right, "points" may be part of its points (Support\Exercise\PartialMarks); and under REGRADES, what it was before each regrade (questionMarks() for the marks alone)
 * @property array<string, array<string, mixed>>|null $drawn the values its changing questions came out with, by question id
 * @property array{reveal?: string, picked?: list<string>, focus?: true}|null $choices made when it started (Attempts::start): when its answers show, the questions it asks when only some, and whether it is practice of those missed
 * @property int $seed
 * @property int $score
 * @property int $total
 * @property int $percent
 * @property bool $passed
 * @property Carbon $started_at
 * @property Carbon|null $finished_at
 */
class ExerciseAttempt extends Model
{
    /**
     * Where its marks keep what it was before each regrade (Support\Exercise\Regrade),
     * oldest first: a key no question id can be, as an id has no "#".
     */
    public const REGRADES = '#regrades';

    /**
     * A guest's secret goes nowhere it is sent.
     *
     * @var list<string>
     */
    protected $hidden = ['guest_key'];

    /**
     * @var array<string, mixed>
     */
    protected $attributes = [
        'answers' => '{}',
        'marks' => '{}',
        'score' => 0,
        'total' => 0,
        'percent' => 0,
        'passed' => false,
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'answers' => 'array',
            'marks' => 'array',
            'drawn' => 'array',
            'choices' => 'array',
            'seed' => 'integer',
            'score' => 'integer',
            'total' => 'integer',
            'percent' => 'integer',
            'passed' => 'boolean',
            'started_at' => 'datetime',
            'finished_at' => 'datetime',
        ];
    }

    /**
     * @return BelongsTo<Exercise, $this>
     */
    public function exercise(): BelongsTo
    {
        return $this->belongsTo(Exercise::class);
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function finished(): bool
    {
        return $this->finished_at !== null;
    }

    /**
     * What it scored. The score column holds whole points; a try with part of
     * a point in it (Support\Exercise\PartialMarks) is its marks added up.
     */
    public function earned(): int|float
    {
        $marks = $this->questionMarks();

        return PartialMarks::hasFraction($marks) ? PartialMarks::sum($marks) : $this->score;
    }

    /**
     * What each question came to, by its id, without what it was before any regrade.
     *
     * @return array<string, array<string, mixed>> each {right, points}, as kept
     */
    public function questionMarks(): array
    {
        return array_diff_key($this->marks ?? [], [self::REGRADES => true]);
    }

    /**
     * Each regrade of it, oldest first: who, when, and what it was before.
     *
     * @return list<array<string, mixed>>
     */
    public function regrades(): array
    {
        $kept = ($this->marks ?? [])[self::REGRADES] ?? [];

        return is_array($kept) ? array_values(array_filter($kept, is_array(...))) : [];
    }

    /**
     * The regrade it stands at now, not undone, if any.
     *
     * @return array<string, mixed>|null
     */
    public function regraded(): ?array
    {
        $standing = array_filter($this->regrades(), fn (array $one) => ! isset($one['undone_at']));

        return $standing === [] ? null : end($standing);
    }

    /**
     * The try as its maker's list shows it: and when it was last regraded, if
     * it stands regraded.
     *
     * @return array{id: int, score: int|float, total: int, percent: int, passed: bool, started_at: string|null, finished_at: string|null, regraded_at?: string}
     */
    public function shown(): array
    {
        return [
            'id' => $this->id,
            'score' => $this->earned(),
            'total' => $this->total,
            'percent' => $this->percent,
            'passed' => $this->passed,
            'started_at' => $this->started_at->toIso8601String(),
            'finished_at' => $this->finished_at?->toIso8601String(),
            ...(($regraded = $this->regraded()) !== null ? ['regraded_at' => (string) $regraded['at']] : []),
            ...($this->practising() ? ['practice' => true] : []),
        ];
    }

    /** Practice of the questions missed in a try (Attempts::start), not a try at it. */
    public function practising(): bool
    {
        return (bool) (($this->choices ?? [])['focus'] ?? false);
    }
}
