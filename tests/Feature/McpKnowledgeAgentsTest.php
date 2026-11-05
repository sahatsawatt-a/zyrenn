<?php

namespace Tests\Feature;

use App\Jobs\ReadKnowledge;
use App\Mcp\Scopes;
use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Agents\AskAgent;
use App\Mcp\Tools\Agents\DeleteAgent;
use App\Mcp\Tools\Agents\GetAgent;
use App\Mcp\Tools\Agents\ListAgents;
use App\Mcp\Tools\Agents\SaveAgent;
use App\Mcp\Tools\Connections\ListConnections;
use App\Mcp\Tools\Exercises\ShareExercise;
use App\Mcp\Tools\Guide\GetGuidePage;
use App\Mcp\Tools\Guide\SearchGuide;
use App\Mcp\Tools\Knowledge\DeleteKnowledge;
use App\Mcp\Tools\Knowledge\ListKnowledge;
use App\Mcp\Tools\Knowledge\SaveKnowledge;
use App\Mcp\Tools\Notes\ShareNote;
use App\Models\Agent\Agent;
use App\Models\Connection;
use App\Models\Exercise\Exercise;
use App\Models\Knowledge\KnowledgeBase;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\Table\Table;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/** What the app's AI side, its public links and its guide offer over MCP. */
class McpKnowledgeAgentsTest extends TestCase
{
    use RefreshDatabase;

    public function test_connections_are_listed_without_their_secrets()
    {
        $user = User::factory()->create();
        Connection::factory()->telegram()->for($user)->create(['name' => 'Shop bot', 'secrets' => ['token' => 'never-shown']]);

        UserServer::actingAs($user)->tool(ListConnections::class)
            ->assertOk()
            ->assertSee('Shop bot')
            ->assertDontSee('never-shown');
    }

    public function test_a_knowledge_base_is_made_changed_and_read_again()
    {
        Queue::fake();
        $user = User::factory()->create();
        $table = Table::factory()->for($user)->create();

        UserServer::actingAs($user)->tool(SaveKnowledge::class, ['title' => 'Support'])->assertOk();
        $base = KnowledgeBase::query()->of($user)->sole();
        $this->assertSame([['kind' => 'notes', 'ref' => '']], $base->sources);
        Queue::assertPushed(ReadKnowledge::class);

        // Told to read again by its state: a job held for this base is pushed once
        $base->fresh()->forceFill(['state' => KnowledgeBase::IDLE])->save();
        UserServer::actingAs($user)->tool(SaveKnowledge::class, ['ref_id' => $base->ref_id, 'sources' => [['kind' => 'table', 'ref' => $table->ref_id]]])->assertOk();
        $this->assertSame($table->ref_id, $base->fresh()->sources[0]['ref']);
        $this->assertSame(KnowledgeBase::READING, $base->fresh()->state);

        // The name alone isn't worth reading again
        $base->fresh()->forceFill(['state' => KnowledgeBase::IDLE])->save();
        UserServer::actingAs($user)->tool(SaveKnowledge::class, ['ref_id' => $base->ref_id, 'title' => 'Help'])->assertOk();
        $this->assertSame(KnowledgeBase::IDLE, $base->fresh()->state);

        UserServer::actingAs($user)->tool(ListKnowledge::class)->assertSee('Help');
        UserServer::actingAs($user)->tool(DeleteKnowledge::class, ['ref_id' => $base->ref_id])->assertOk();
        $this->assertSame(0, KnowledgeBase::query()->of($user)->count());
    }

    public function test_someone_elses_knowledge_and_tables_are_out_of_reach()
    {
        Queue::fake();
        $owner = User::factory()->create();
        $stranger = User::factory()->create();
        $base = (new KnowledgeBase(['title' => 'Theirs', 'sources' => []]))->ownedBy($owner, $owner);
        $base->save();
        $table = Table::factory()->for($owner)->create();

        UserServer::actingAs($stranger)->tool(DeleteKnowledge::class, ['ref_id' => $base->ref_id])->assertHasErrors();
        $this->assertNotNull($base->fresh());

        UserServer::actingAs($stranger)->tool(SaveKnowledge::class, ['title' => 'Mine', 'sources' => [['kind' => 'table', 'ref' => $table->ref_id]]])->assertHasErrors();
    }

    public function test_a_viewer_of_a_project_reads_its_agents_but_cannot_change_them()
    {
        $owner = User::factory()->create();
        $viewer = User::factory()->create();
        $project = Project::start($owner, 'Shop');
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);

        UserServer::actingAs($owner)->tool(SaveAgent::class, ['project' => 'Shop', 'name' => 'Desk', 'instructions' => 'Be kind.'])->assertOk();
        $agent = Agent::query()->of($project)->sole();

        UserServer::actingAs($viewer)->tool(GetAgent::class, ['project' => 'Shop', 'ref_id' => $agent->ref_id])
            ->assertOk()
            ->assertSee('Be kind.');
        UserServer::actingAs($viewer)->tool(SaveAgent::class, ['project' => 'Shop', 'ref_id' => $agent->ref_id, 'instructions' => 'Be rude.'])->assertHasErrors();
        UserServer::actingAs($viewer)->tool(DeleteAgent::class, ['project' => 'Shop', 'ref_id' => $agent->ref_id])->assertHasErrors();
        $this->assertSame('Be kind.', $agent->fresh()->instructions);
    }

    public function test_an_agent_keeps_each_change_as_a_version_and_lists_short()
    {
        $user = User::factory()->create();

        UserServer::actingAs($user)->tool(SaveAgent::class, ['name' => 'Desk', 'instructions' => 'One.'])->assertOk();
        $agent = Agent::query()->of($user)->sole();
        UserServer::actingAs($user)->tool(SaveAgent::class, ['ref_id' => $agent->ref_id, 'instructions' => 'Two.', 'note' => 'Shorter'])->assertOk();

        $this->assertSame('Two.', $agent->fresh()->instructions);
        $this->assertSame(2, $agent->versions()->count());

        UserServer::actingAs($user)->tool(ListAgents::class)
            ->assertSee('Desk')
            ->assertDontSee('Two.');
        UserServer::actingAs($user)->tool(SaveAgent::class, ['connection' => 'nope', 'ref_id' => $agent->ref_id])->assertHasErrors();
    }

    public function test_public_links_go_on_and_off_for_who_may_change_it()
    {
        $user = User::factory()->create();
        $note = Note::factory()->for($user)->create();
        $exercise = Exercise::factory()->for($user)->create();

        UserServer::actingAs($user)->tool(ShareNote::class, ['ref_id' => $note->ref_id, 'shared' => true])->assertOk()->assertSee('/shared/notes/');
        $token = $note->fresh()->share_token;
        $this->assertNotNull($token);
        UserServer::actingAs($user)->tool(ShareNote::class, ['ref_id' => $note->ref_id, 'shared' => true])->assertOk();
        $this->assertSame($token, $note->fresh()->share_token);
        UserServer::actingAs($user)->tool(ShareNote::class, ['ref_id' => $note->ref_id, 'shared' => false])->assertOk();
        $this->assertNull($note->fresh()->share_token);

        UserServer::actingAs($user)->tool(ShareExercise::class, ['ref_id' => $exercise->ref_id, 'shared' => true])->assertOk();
        $this->assertNotNull($exercise->fresh()->share_token);

        UserServer::actingAs(User::factory()->create())->tool(ShareNote::class, ['ref_id' => $note->ref_id, 'shared' => true])->assertHasErrors();
        $this->assertNull($note->fresh()->share_token);
    }

    public function test_the_guide_is_searched_then_read_by_the_page()
    {
        $user = User::factory()->create();

        UserServer::actingAs($user)->tool(SearchGuide::class, ['search' => 'connector'])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('pages', fn ($pages) => collect($pages)->pluck('slug')->contains('boards/connectors'))
                ->etc());

        UserServer::actingAs($user)->tool(GetGuidePage::class, ['slug' => 'boards/connectors'])->assertOk()->assertSee('onnector');
        UserServer::actingAs($user)->tool(GetGuidePage::class, ['slug' => '../secrets'])->assertHasErrors();
        UserServer::actingAs($user)->tool(GetGuidePage::class, ['slug' => 'nothing-here'])->assertHasErrors();
    }

    public function test_a_key_with_its_parts_chosen_is_offered_these_only_when_allowed()
    {
        $this->assertSame(['part' => 'knowledge', 'changes' => true], Scopes::of(SaveKnowledge::class));
        $this->assertSame(['part' => 'knowledge', 'changes' => false], Scopes::of(ListKnowledge::class));
        $this->assertSame(['part' => 'agents', 'changes' => false], Scopes::of(AskAgent::class));
        $this->assertSame(['part' => 'agents', 'changes' => true], Scopes::of(DeleteAgent::class));
        $this->assertSame(['part' => 'notes', 'changes' => true], Scopes::of(ShareNote::class));
        $this->assertSame(['part' => 'guide', 'changes' => false], Scopes::of(SearchGuide::class));
    }
}
