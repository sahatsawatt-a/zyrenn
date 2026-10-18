<?php

namespace App\Models\Note;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * Someone's best at one quiz in a note: how many right of how many, and
 * whether they passed it.
 *
 * @property int $id
 * @property int $note_id
 * @property int $user_id
 * @property string $quiz
 * @property int $best
 * @property int $total
 * @property bool $passed
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['note_id', 'user_id', 'quiz', 'best', 'total', 'passed'])]
class QuizScore extends Model
{
    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'best' => 'integer',
            'total' => 'integer',
            'passed' => 'boolean',
        ];
    }

    /**
     * A score as the page is given it.
     *
     * @return array{best: int, total: int, passed: bool}
     */
    public function shown(): array
    {
        return ['best' => $this->best, 'total' => $this->total, 'passed' => $this->passed];
    }
}
