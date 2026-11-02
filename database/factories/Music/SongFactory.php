<?php

namespace Database\Factories\Music;

use App\Models\Music\Song;
use App\Models\User;
use App\Support\Music\SongContent;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Song>
 */
class SongFactory extends Factory
{
    protected $model = Song::class;

    /**
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'user_id' => User::factory(),
            'title' => ucfirst($this->faker->word()).' '.$this->faker->word(),
            'content' => SongContent::starter(),
        ];
    }
}
