<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * The system's 3D store, for its admins. What it shows is kept with the
 * code and drawn in the page (tests/e2e/model-store.mjs).
 */
class ModelStoreTest extends TestCase
{
    use RefreshDatabase;

    public function test_only_admins_see_it()
    {
        $this->actingAs(User::factory()->create())
            ->get(route('admin.models.page'))
            ->assertForbidden();
    }

    public function test_an_admin_sees_the_page()
    {
        $this->withoutVite();

        $this->actingAs(User::factory()->create(['is_admin' => true]))
            ->get(route('admin.models.page'))
            ->assertInertia(fn (Assert $page) => $page->component('admin/Models'));
    }
}
