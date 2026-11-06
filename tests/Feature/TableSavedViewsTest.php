<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Tables\CreateTable;
use App\Models\Project;
use App\Models\Table\Table;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * A table's saved views (#138): named filters, sort, hidden columns and how it
 * is drawn, shared with everyone who may see the table, changed only by those
 * who may change it, and at most one the table opens on.
 */
class TableSavedViewsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutVite();
    }

    private function jobs(User|Project $owner, User $by, string $title = 'Jobs'): Table
    {
        UserServer::actingAs($by)->tool(CreateTable::class, [
            'title' => $title,
            ...($owner instanceof Project ? ['project' => $owner->ref_id] : []),
            'columns' => [['label' => 'Job'], ['label' => 'Cost', 'type' => 'numeric']],
            'rows' => [['Job' => 'Roof', 'Cost' => 900]],
        ])->assertOk();

        return Table::where('title', $title)->firstOrFail();
    }

    /**
     * @param  array<string, mixed>  $over
     * @return array<string, mixed>
     */
    private function settings(array $over = []): array
    {
        return [
            'filters' => [['id' => 'a', 'column' => 'cost', 'operator' => 'gt', 'value' => '100']],
            'match' => 'or',
            'groups' => [[
                'id' => 'g',
                'match' => 'and',
                'filters' => [['id' => 'b', 'column' => 'job', 'operator' => 'contains', 'value' => 'oo']],
            ]],
            'sort' => ['column' => 'cost', 'direction' => 'desc'],
            'hidden' => ['cost'],
            'view' => 'chart',
            'options' => ['x' => 'job', 'y' => ['cost'], 'chart' => 'line'],
            ...$over,
        ];
    }

    private function make(User $user, Table $table, string $name = 'Big jobs'): string
    {
        return $this->actingAs($user)
            ->postJson(route('tables.views.store', $table), ['name' => $name, 'settings' => $this->settings()])
            ->assertCreated()
            ->json('views')[$table->views()->count() - 1]['ref_id'];
    }

    public function test_a_view_keeps_everything_it_was_given_and_comes_with_the_page()
    {
        $user = User::factory()->create();
        $table = $this->jobs($user, $user);

        $this->actingAs($user)->get(route('tables.show', $table))
            ->assertInertia(fn (AssertableInertia $page) => $page->where('views', []));

        $this->make($user, $table);

        $this->actingAs($user)->get(route('tables.show', $table))
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('views.0.name', 'Big jobs')
                ->where('views.0.is_default', false)
                ->where('views.0.settings.match', 'or')
                ->where('views.0.settings.filters.0.value', '100')
                ->where('views.0.settings.groups.0.filters.0.operator', 'contains')
                ->where('views.0.settings.sort.direction', 'desc')
                ->where('views.0.settings.hidden', ['cost'])
                ->where('views.0.settings.view', 'chart')
                ->where('views.0.settings.options.chart', 'line'));
    }

    public function test_a_view_with_no_sort_or_filters_can_be_kept()
    {
        $user = User::factory()->create();
        $table = $this->jobs($user, $user);

        $this->actingAs($user)->postJson(route('tables.views.store', $table), [
            'name' => 'Plain',
            'settings' => $this->settings(['filters' => [], 'match' => 'and', 'groups' => [], 'sort' => null, 'hidden' => [], 'view' => 'grid', 'options' => []]),
        ])->assertCreated()->assertJsonPath('views.0.settings.sort', null);
    }

    public function test_a_view_is_renamed_updated_and_deleted()
    {
        $user = User::factory()->create();
        $table = $this->jobs($user, $user);
        $ref = $this->make($user, $table);
        $at = ['table' => $table, 'view' => $ref];

        $this->actingAs($user)->patchJson(route('tables.views.update', $at), ['name' => '  Largest  '])
            ->assertOk()
            ->assertJsonPath('views.0.name', 'Largest')
            ->assertJsonPath('views.0.settings.view', 'chart');

        $this->actingAs($user)->patchJson(route('tables.views.update', $at), ['settings' => $this->settings(['view' => 'gallery', 'hidden' => []])])
            ->assertOk()
            ->assertJsonPath('views.0.name', 'Largest')
            ->assertJsonPath('views.0.settings.view', 'gallery');

        $this->actingAs($user)->deleteJson(route('tables.views.destroy', $at))
            ->assertOk()
            ->assertJsonPath('views', []);
    }

    public function test_two_views_of_a_table_cannot_share_a_name_whatever_the_case()
    {
        $user = User::factory()->create();
        $table = $this->jobs($user, $user);
        $first = $this->make($user, $table);
        $second = $this->make($user, $table, 'Small jobs');

        $this->actingAs($user)->postJson(route('tables.views.store', $table), ['name' => 'big JOBS', 'settings' => $this->settings()])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('name');

        $this->actingAs($user)->patchJson(route('tables.views.update', ['table' => $table, 'view' => $second]), ['name' => 'Big Jobs'])
            ->assertUnprocessable();

        // Its own name, in another case, is fine
        $this->actingAs($user)->patchJson(route('tables.views.update', ['table' => $table, 'view' => $first]), ['name' => 'BIG JOBS'])
            ->assertOk();

        // And another table's are no bother
        $other = $this->jobs($user, $user, 'Other');
        $this->make($user, $other);
    }

    public function test_one_view_at_most_is_what_the_table_opens_on()
    {
        $user = User::factory()->create();
        $table = $this->jobs($user, $user);
        $first = $this->make($user, $table);
        $second = $this->make($user, $table, 'Small jobs');

        $this->actingAs($user)->patchJson(route('tables.views.update', ['table' => $table, 'view' => $first]), ['is_default' => true])
            ->assertJsonPath('views.0.is_default', true);

        $this->actingAs($user)->patchJson(route('tables.views.update', ['table' => $table, 'view' => $second]), ['is_default' => true])
            ->assertJsonPath('views.0.is_default', false)
            ->assertJsonPath('views.1.is_default', true);

        $this->actingAs($user)->patchJson(route('tables.views.update', ['table' => $table, 'view' => $second]), ['is_default' => false])
            ->assertJsonPath('views.1.is_default', false);
    }

    public function test_what_a_view_cannot_hold_is_refused()
    {
        $user = User::factory()->create();
        $table = $this->jobs($user, $user);

        foreach ([
            ['view' => 'spreadsheet'],
            ['match' => 'xor'],
            ['sort' => ['column' => 'cost', 'direction' => 'sideways']],
            ['filters' => [['id' => 'a', 'column' => 'cost', 'operator' => 'drop table', 'value' => '1']]],
            ['options' => ['nothing' => 'here']],
        ] as $wrong) {
            $this->actingAs($user)->postJson(route('tables.views.store', $table), ['name' => 'Wrong', 'settings' => $this->settings($wrong)])
                ->assertUnprocessable();
        }

        $this->actingAs($user)->postJson(route('tables.views.store', $table), ['name' => '', 'settings' => $this->settings()])
            ->assertUnprocessable();
        $this->assertSame(0, $table->views()->count());
    }

    public function test_a_viewer_can_read_the_views_and_not_change_them()
    {
        $owner = User::factory()->create();
        $viewer = User::factory()->create();
        $project = Project::factory()->withMember($owner, Project::OWNER)->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $table = $this->jobs($project, $owner);
        $ref = $this->make($owner, $table);
        $at = ['table' => $table, 'view' => $ref];

        $this->actingAs($viewer)->get(route('tables.show', $table))
            ->assertInertia(fn (AssertableInertia $page) => $page->where('views.0.name', 'Big jobs'));

        $this->actingAs($viewer)->postJson(route('tables.views.store', $table), ['name' => 'Mine', 'settings' => $this->settings()])->assertForbidden();
        $this->actingAs($viewer)->patchJson(route('tables.views.update', $at), ['name' => 'Mine'])->assertForbidden();
        $this->actingAs($viewer)->patchJson(route('tables.views.update', $at), ['is_default' => true])->assertForbidden();
        $this->actingAs($viewer)->deleteJson(route('tables.views.destroy', $at))->assertForbidden();

        $this->assertSame('Big jobs', $table->views()->first()->name);
        $this->assertFalse($table->views()->first()->is_default);
    }

    public function test_someone_else_cannot_reach_a_view_and_a_view_is_only_found_in_its_own_table()
    {
        $user = User::factory()->create();
        $table = $this->jobs($user, $user);
        $other = $this->jobs($user, $user, 'Other');
        $ref = $this->make($user, $table);

        $this->actingAs(User::factory()->create())
            ->deleteJson(route('tables.views.destroy', ['table' => $table, 'view' => $ref]))
            ->assertForbidden();

        $this->actingAs($user)
            ->deleteJson(route('tables.views.destroy', ['table' => $other, 'view' => $ref]))
            ->assertNotFound();

        $this->assertSame(1, $table->views()->count());
    }

    public function test_a_table_takes_its_views_with_it()
    {
        $user = User::factory()->create();
        $table = $this->jobs($user, $user);
        $this->make($user, $table);
        $id = $table->id;

        $table->delete();

        $this->assertDatabaseMissing('table_saved_views', ['table_id' => $id]);
    }
}
