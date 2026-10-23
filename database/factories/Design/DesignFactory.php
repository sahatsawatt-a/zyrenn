<?php

namespace Database\Factories\Design;

use App\Models\Design\Design;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Design>
 */
class DesignFactory extends Factory
{
    protected $model = Design::class;

    /**
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'user_id' => User::factory(),
            'title' => ucfirst($this->faker->word()).' '.$this->faker->word(),
            'source' => "let w = 40\ncase: box w, 30, 20\n",
        ];
    }
}
