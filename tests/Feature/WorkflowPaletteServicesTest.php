<?php

namespace Tests\Feature;

use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Support\Workflow\NodeTypes;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** The services a person's step palette shows: theirs alone, and only services. */
class WorkflowPaletteServicesTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_services_chosen_are_kept_with_the_person_and_reach_the_editor()
    {
        $user = User::factory()->create();
        $workflow = Workflow::factory()->for($user)->create();

        // Nothing chosen yet: every service shows
        $this->actingAs($user)->get(route('workflows.show', $workflow))
            ->assertInertia(fn ($page) => $page->where('services', null));

        $this->actingAs($user)->putJson(route('workflows.services'), ['services' => ['stripe', 'telegram']])
            ->assertOk()
            ->assertJsonPath('services', ['stripe', 'telegram']);

        $this->actingAs($user)->get(route('workflows.show', $workflow))
            ->assertInertia(fn ($page) => $page->where('services', ['stripe', 'telegram']));

        // Not sent with every page, and nobody else's
        $this->assertArrayNotHasKey('workflow_services', $user->fresh()->toArray());
        $this->assertNull(User::factory()->create()->workflow_services);

        // None at all, and back to every one
        $this->actingAs($user)->putJson(route('workflows.services'), ['services' => []])->assertOk();
        $this->assertSame([], $user->fresh()->workflow_services);

        $this->actingAs($user)->putJson(route('workflows.services'), ['services' => null])->assertOk();
        $this->assertNull($user->fresh()->workflow_services);
    }

    public function test_only_services_may_be_chosen()
    {
        $user = User::factory()->create();

        // A group under a heading is always listed; an unknown one is nothing
        foreach ([['flow'], ['drive'], ['no-such-service'], ['stripe', 'stripe'], 'stripe'] as $services) {
            $this->actingAs($user)->putJson(route('workflows.services'), ['services' => $services])
                ->assertUnprocessable();
        }

        $this->actingAs($user)->putJson(route('workflows.services'), [])->assertUnprocessable();
        $this->assertNull($user->fresh()->workflow_services);
    }

    public function test_every_group_is_a_heading_or_a_service()
    {
        $services = NodeTypes::services();

        $this->assertContains('stripe', $services);
        $this->assertNotContains('flow', $services);
        // An app of ZyrenN's own, not a service
        $this->assertNotContains('designs', $services);
        $this->assertSame(
            array_keys(NodeTypes::groups()),
            array_values(array_filter(
                array_keys(NodeTypes::groups()),
                fn (string $key) => in_array($key, $services, true) || isset(NodeTypes::headings()[$key]),
            )),
        );
    }
}
