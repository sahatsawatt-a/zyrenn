<?php

namespace App\Support\Exercise;

use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseAttempt;
use Illuminate\Support\Str;

/**
 * How everyone has done at an exercise, for its owners and editors: each
 * person's best and how many tries they handed in, and for each question
 * how many people had it right in their best try.
 */
final class Results
{
    /**
     * @return array{people: list<array<string, mixed>>, questions: list<array<string, mixed>>, attempts: int}
     */
    public static function of(Exercise $exercise): array
    {
        $done = $exercise->attempts()
            ->whereNotNull('finished_at')
            ->with('user:id,name,email')
            ->orderBy('id')
            ->get();

        $people = [];
        $bests = [];

        foreach ($done->groupBy('user_id') as $tries) {
            /** @var ExerciseAttempt $best */
            $best = $tries->sortByDesc(fn (ExerciseAttempt $attempt) => [$attempt->percent, $attempt->id])->first();
            /** @var ExerciseAttempt $last */
            $last = $tries->sortByDesc('finished_at')->first();
            $bests[] = $best;

            $people[] = [
                'name' => $best->user->name ?? 'Someone who has left',
                'email' => $best->user?->email,
                'attempts' => $tries->count(),
                'best' => $best->shown(),
                'last_at' => $last->finished_at?->toIso8601String(),
            ];
        }

        usort($people, fn (array $a, array $b) => [$b['best']['percent'], $a['name']] <=> [$a['best']['percent'], $b['name']]);

        $questions = array_map(function (array $question, int $at) use ($bests) {
            $answered = array_filter($bests, fn (ExerciseAttempt $attempt) => isset(($attempt->marks ?? [])[$question['id']]));

            return [
                'id' => $question['id'],
                'number' => $at + 1,
                'kind' => $question['kind'],
                'prompt' => Str::limit(trim((string) preg_replace('/\s+/', ' ', $question['prompt'])), 140),
                'right' => count(array_filter($answered, fn (ExerciseAttempt $attempt) => (bool) ($attempt->marks[$question['id']]['right'] ?? false))),
                'of' => count($answered),
            ];
        }, $exercise->live(), array_keys($exercise->live()));

        return ['people' => $people, 'questions' => $questions, 'attempts' => $done->count()];
    }
}
