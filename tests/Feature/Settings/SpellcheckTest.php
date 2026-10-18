<?php

namespace Tests\Feature\Settings;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class SpellcheckTest extends TestCase
{
    use RefreshDatabase;

    public function test_spelling_is_checked_until_the_person_turns_it_off()
    {
        $user = User::factory()->create();

        // Every page knows, so the editors can follow it
        $this->actingAs($user)->get(route('appearance.edit'))
            ->assertInertia(fn (Assert $page) => $page->where('auth.user.spellcheck', true));

        $this->actingAs($user)
            ->from(route('appearance.edit'))
            ->patch(route('appearance.update'), ['spellcheck' => false])
            ->assertRedirect(route('appearance.edit'));

        $this->assertFalse($user->fresh()->spellcheck);
        $this->actingAs($user->fresh())->get(route('appearance.edit'))
            ->assertInertia(fn (Assert $page) => $page->where('auth.user.spellcheck', false));

        $this->actingAs($user)->patch(route('appearance.update'), ['spellcheck' => true]);
        $this->assertTrue($user->fresh()->spellcheck);
    }

    public function test_it_takes_only_on_or_off()
    {
        $user = User::factory()->create();

        $this->actingAs($user)
            ->patch(route('appearance.update'), ['spellcheck' => 'sometimes'])
            ->assertSessionHasErrors('spellcheck');
        $this->assertTrue($user->fresh()->spellcheck);
    }
}
