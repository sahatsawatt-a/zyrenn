<?php

namespace Database\Factories\Design;

use App\Models\Design\DesignFolder;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<DesignFolder>
 */
class DesignFolderFactory extends Factory
{
    protected $model = DesignFolder::class;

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
