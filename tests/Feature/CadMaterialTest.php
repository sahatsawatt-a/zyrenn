<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** A person's own laser materials: theirs alone, and only what a material can be. */
class CadMaterialTest extends TestCase
{
    use RefreshDatabase;

    private function acrylic(array $more = []): array
    {
        return ['key' => 'mine-cast-acrylic-3mm', 'label' => 'Cast acrylic 3mm', 'thickness' => 2.9, 'kerf' => 0.12,
            'colour' => '#A9D6F5', 'joints' => true, 'speed' => 12, 'passes' => 2, ...$more];
    }

    public function test_they_are_kept_with_the_person_and_come_back()
    {
        $user = User::factory()->create();

        $this->actingAs($user)->getJson(route('cad.materials.index'))->assertOk()->assertJsonPath('materials', []);
        $this->actingAs($user)->putJson(route('cad.materials.update'), ['materials' => [$this->acrylic()]])
            ->assertOk()
            ->assertJsonPath('materials.0.colour', '#a9d6f5')
            ->assertJsonPath('materials.0.passes', 2);

        $this->actingAs($user)->getJson(route('cad.materials.index'))
            ->assertJsonPath('materials.0.label', 'Cast acrylic 3mm')
            ->assertJsonPath('materials.0.thickness', 2.9);

        // Nobody else's to see, and not sent with every page
        $this->actingAs(User::factory()->create())->getJson(route('cad.materials.index'))->assertJsonPath('materials', []);
        $this->assertArrayNotHasKey('cad_materials', $user->fresh()->toArray());

        // Taken away by sending the list without it
        $this->actingAs($user)->putJson(route('cad.materials.update'), ['materials' => []])->assertOk();
        $this->assertSame([], $user->fresh()->cad_materials);
    }

    public function test_only_what_a_material_can_be_is_kept()
    {
        $user = User::factory()->create();

        foreach ([
            ['kerf' => 9],
            ['colour' => 'red'],
            ['key' => 'plywood'],
            ['passes' => 0],
        ] as $wrong) {
            $this->actingAs($user)->putJson(route('cad.materials.update'), ['materials' => [$this->acrylic($wrong)]])
                ->assertUnprocessable();
        }

        $this->actingAs($user)
            ->putJson(route('cad.materials.update'), ['materials' => array_fill(0, 41, $this->acrylic())])
            ->assertUnprocessable();
        $this->assertNull($user->fresh()->cad_materials);
        $this->app['auth']->forgetGuards();
        $this->putJson(route('cad.materials.update'), ['materials' => []])->assertUnauthorized();
    }
}
