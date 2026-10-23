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
 * How each person looks at a table in the Tables app (#82): the grid, or a
 * gallery, board, calendar, chart or map, and what it is drawn by -- kept for
 * them alone, a viewer's as much as an owner's.
 */
class TableLookTest extends TestCase
{
    use RefreshDatabase;

    private function plots(Project $project, User $by): Table
    {
        UserServer::actingAs($by)->tool(CreateTable::class, [
            'title' => 'Plots',
            'project' => $project->ref_id,
            'columns' => [
                ['label' => 'Plot'],
                ['label' => 'Status', 'type' => 'select', 'choices' => ['Planted', 'Growing']],
                ['label' => 'Height', 'type' => 'numeric'],
            ],
            'rows' => [['Plot' => 'Mint', 'Status' => 'Growing', 'Height' => 24]],
        ])->assertOk();

        return $project->tables()->where('title', 'Plots')->firstOrFail();
    }

    public function test_each_person_keeps_their_own_view_of_a_table()
    {
        $owner = User::factory()->create();
        $viewer = User::factory()->create();
        $project = Project::factory()->withMember($owner, Project::OWNER)->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $table = $this->plots($project, $owner);
        $name = fn (string $label) => $table->columns->firstWhere('label', $label)->name;

        // Nothing chosen yet: the grid
        $this->actingAs($owner)->get(route('tables.show', $table))
            ->assertInertia(fn (AssertableInertia $page) => $page->where('look.view', 'grid'));

        $this->actingAs($owner)->putJson(route('tables.look', $table), [
            'view' => 'chart',
            'options' => ['x' => $name('Plot'), 'y' => [$name('Height')], 'chart' => 'line', 'title' => ''],
        ])->assertOk()->assertJsonPath('view', 'chart');

        // A viewer may look at it their own way, which is not the owner's
        $this->actingAs($viewer)->putJson(route('tables.look', $table), [
            'view' => 'board',
            'options' => ['group' => $name('Status')],
        ])->assertOk();

        $this->actingAs($owner)->get(route('tables.show', $table))
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('look.view', 'chart')
                ->where('look.options', ['x' => $name('Plot'), 'y' => [$name('Height')], 'chart' => 'line']));
        $this->actingAs($viewer)->get(route('tables.show', $table))
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('look.view', 'board')
                ->where('look.options', ['group' => $name('Status')]));

        // A column taken away is no longer what it is drawn by
        $this->actingAs($owner)->deleteJson(route('tables.columns.destroy', [$table, $name('Height')]))->assertSuccessful();

        $this->actingAs($owner)->get(route('tables.show', $table))
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('look.options', ['x' => $name('Plot'), 'y' => [], 'chart' => 'line']));
    }

    public function test_only_someone_who_may_see_the_table_can_keep_a_view_and_only_a_real_one()
    {
        $owner = User::factory()->create();
        $stranger = User::factory()->create();
        $project = Project::factory()->withMember($owner, Project::OWNER)->create();
        $table = $this->plots($project, $owner);

        $this->actingAs($stranger)->putJson(route('tables.look', $table), ['view' => 'gallery', 'options' => []])
            ->assertForbidden();
        $this->assertDatabaseCount('table_looks', 0);

        $this->actingAs($owner)->putJson(route('tables.look', $table), ['view' => 'spreadsheet', 'options' => []])
            ->assertUnprocessable();
        $this->actingAs($owner)->putJson(route('tables.look', $table), ['view' => 'chart', 'options' => ['chart' => 'radar']])
            ->assertUnprocessable();
        $this->actingAs($owner)->putJson(route('tables.look', $table), ['view' => 'chart', 'options' => ['colour' => 'red']])
            ->assertUnprocessable();
    }
}
