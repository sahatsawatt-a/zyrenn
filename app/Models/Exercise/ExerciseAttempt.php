<?php

namespace App\Models\Exercise;

use App\Models\User;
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
 * @property array<string, array{right: bool, points: int}> $marks
 * @property array<string, array<string, mixed>>|null $drawn the values its changing questions came out with, by question id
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
     * The try as its maker's list shows it.
     *
     * @return array{id: int, score: int, total: int, percent: int, passed: bool, started_at: string|null, finished_at: string|null}
     */
    public function shown(): array
    {
        return [
            'id' => $this->id,
            'score' => $this->score,
            'total' => $this->total,
            'percent' => $this->percent,
            'passed' => $this->passed,
            'started_at' => $this->started_at->toIso8601String(),
            'finished_at' => $this->finished_at?->toIso8601String(),
        ];
    }
}
