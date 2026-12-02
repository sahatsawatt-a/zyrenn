<?php

namespace Database\Factories\Graphic;

use App\Models\Graphic\Graphic;
use App\Models\User;
use App\Support\Graphic\GraphicPages;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Graphic>
 */
class GraphicFactory extends Factory
{
    protected $model = Graphic::class;

    /**
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'user_id' => User::factory(),
            'name' => ucfirst($this->faker->word()).' post',
            'width' => 1080,
            'height' => 1080,
            'pages' => GraphicPages::starter(1080, 1080),
        ];
    }
}
