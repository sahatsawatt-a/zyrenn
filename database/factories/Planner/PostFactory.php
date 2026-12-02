<?php

namespace Database\Factories\Planner;

use App\Models\Planner\Post;
use App\Models\Project;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Post>
 */
class PostFactory extends Factory
{
    protected $model = Post::class;

    /**
     * A draft going to Facebook, a week from now.
     *
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'project_id' => Project::factory(),
            'title' => fake()->sentence(3),
            'text' => fake()->sentence(),
            'pictures' => [],
            'versions' => ['facebook' => ['on' => true, 'text' => '']],
            'at' => now()->addWeek()->startOfHour(),
            'status' => Post::DRAFT,
        ];
    }
}
