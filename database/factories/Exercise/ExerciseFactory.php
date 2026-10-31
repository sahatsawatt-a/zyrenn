<?php

namespace Database\Factories\Exercise;

use App\Models\Exercise\Exercise;
use App\Models\User;
use App\Support\Exercise\Questions;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Exercise>
 */
class ExerciseFactory extends Factory
{
    protected $model = Exercise::class;

    /**
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'user_id' => User::factory(),
            'title' => 'Ohm\'s law',
            'intro' => 'Answer each one.',
            'questions' => Questions::clean([
                ['kind' => 'choice', 'prompt' => 'What does V = I × R give?', 'options' => [
                    ['text' => 'The voltage across a resistor', 'right' => true],
                    ['text' => 'The power it gives off', 'right' => false],
                ], 'why' => 'V is the voltage.'],
                ['kind' => 'number', 'prompt' => '2 A through 5 Ω: how many volts?', 'answer' => 10, 'unit' => 'V', 'why' => '2 × 5 = 10.'],
            ]),
            'settings' => [],
        ];
    }
}
