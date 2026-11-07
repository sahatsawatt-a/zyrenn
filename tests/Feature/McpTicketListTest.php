<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Tickets\ListTickets;
use App\Models\Project;
use App\Models\Ticket\Ticket;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * list-tickets narrowed and ordered as the tickets page does: who has them
 * ("me", a member's email, or nobody), their priority, and the order they
 * come in.
 */
class McpTicketListTest extends TestCase
{
    use RefreshDatabase;

    public function test_tickets_are_narrowed_by_who_has_them_and_priority_and_put_in_order()
    {
        $owner = User::factory()->create(['email' => 'ada@example.com']);
        $editor = User::factory()->create(['email' => 'bo@example.com']);
        $project = Project::factory()->withMember($owner)->create(['name' => 'Lakeshore']);
        $project->members()->attach($editor, ['role' => Project::EDITOR]);

        $make = fn (int $number, string $priority, ?User $who, int $changedDaysAgo) => Ticket::factory()->create([
            'project_id' => $project->id,
            'number' => $number,
            'title' => "Ticket {$number}",
            'status' => Ticket::OPEN,
            'priority' => $priority,
            'assigned_to' => $who?->id,
            'updated_at' => now()->subDays($changedDaysAgo),
        ]);
        $make(1, 'high', $owner, 5);
        $make(2, 'low', $editor, 1);
        $make(3, 'normal', null, 3);
        $make(4, 'high', null, 2);

        $numbers = function (array $arguments) use ($owner): array {
            $got = [];
            UserServer::actingAs($owner)->tool(ListTickets::class, ['project' => 'Lakeshore', ...$arguments])
                ->assertOk()
                ->assertStructuredContent(function (AssertableJson $json) use (&$got) {
                    $got = array_column($json->toArray()['tickets'], 'number');
                    $json->etc();
                });

            return $got;
        };

        $this->assertSame([4, 3, 2, 1], $numbers([]));
        $this->assertSame([1], $numbers(['assignee' => 'me']));
        $this->assertSame([2], $numbers(['assignee' => 'bo@example.com']));
        $this->assertSame([4, 3], $numbers(['assignee' => '']));
        $this->assertSame([4, 1], $numbers(['priority' => 'high']));
        $this->assertSame([4], $numbers(['priority' => 'high', 'assignee' => '']));
        $this->assertSame([1, 2, 3, 4], $numbers(['order' => 'oldest']));
        $this->assertSame([4, 1, 3, 2], $numbers(['order' => 'priority']));
        $this->assertSame([2, 4, 3, 1], $numbers(['order' => 'changed']));

        UserServer::actingAs($owner)->tool(ListTickets::class, ['project' => 'Lakeshore', 'assignee' => 'nobody@example.com'])
            ->assertHasErrors(['Nobody in "Lakeshore" has the email nobody@example.com.']);
        UserServer::actingAs($owner)->tool(ListTickets::class, ['project' => 'Lakeshore', 'order' => 'sideways'])->assertHasErrors();
    }
}
