<?php

namespace Database\Factories\Music;

use App\Models\Music\SongFolder;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<SongFolder>
 */
class SongFolderFactory extends Factory
{
    protected $model = SongFolder::class;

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
