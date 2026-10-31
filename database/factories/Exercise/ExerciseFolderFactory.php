<?php

namespace Database\Factories\Exercise;

use App\Models\Exercise\ExerciseFolder;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<ExerciseFolder>
 */
class ExerciseFolderFactory extends Factory
{
    protected $model = ExerciseFolder::class;

    /**
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'user_id' => User::factory(),
            'name' => $this->faker->words(2, true),
        ];
    }
}
