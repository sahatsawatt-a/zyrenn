<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Tables\CreateTable;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\Table\Table;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * A table's colour rules (#138): kept with the table in the order they are
 * tried, shown to everyone who may see it, changed only by those who may change
 * it, and sent along to a table shown in a note.
 */
class TableFormatsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutVite();
    }

    private function jobs(User|Project $owner, User $by): Table
    {
        UserServer::actingAs($by)->tool(CreateTable::class, [
            'title' => 'Jobs',
            ...($owner instanceof Project ? ['project' => $owner->ref_id] : []),
            'columns' => [
                ['label' => 'Job'],
                ['label' => 'Cost', 'type' => 'numeric'],
                ['label' => 'Due', 'type' => 'date'],
            ],
            'rows' => [
                ['Job' => 'Roof', 'Cost' => 900, 'Due' => '2026-01-10'],
                ['Job' => 'Door', 'Cost' => 40, 'Due' => '2026-03-10'],
            ],
        ])->assertOk();

        return Table::where('title', 'Jobs')->firstOrFail();
    }

    /**
     * @param  array<string, string>  $over
     * @return array<string, string>
     */
    private function rule(array $over = []): array
    {
        return ['id' => 'one', 'column' => 'cost', 'condition' => 'gt', 'value' => '100', 'upTo' => '', 'tone' => 'rose', 'scope' => 'row', ...$over];
    }

    public function test_rules_are_kept_in_order_and_come_back_with_the_table()
    {
        $user = User::factory()->create();
        $table = $this->jobs($user, $user);

        $this->actingAs($user)->get(route('tables.show', $table))
            ->assertInertia(fn (AssertableInertia $page) => $page->where('formats', []));

        $rules = [
            $this->rule(['id' => 'two', 'column' => 'due', 'condition' => 'between', 'value' => '2026-01-01', 'upTo' => '2026-02-01', 'tone' => 'sky', 'scope' => 'cell']),
            $this->rule(),
        ];

        $this->actingAs($user)->patchJson(route('tables.update', $table), ['format_rules' => $rules])->assertOk();

        $this->actingAs($user)->get(route('tables.show', $table))
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('formats.0.id', 'two')
                ->where('formats.0.upTo', '2026-02-01')
                ->where('formats.1.id', 'one')
                ->where('formats.1.scope', 'row'));
    }

    public function test_a_rule_without_a_value_is_kept_and_saving_nothing_takes_them_all_away()
    {
        $user = User::factory()->create();
        $table = $this->jobs($user, $user);

        $this->actingAs($user)->patchJson(route('tables.update', $table), [
            'format_rules' => [$this->rule(['condition' => 'is_empty', 'value' => ''])],
        ])->assertOk();
        $this->assertSame('', $table->fresh()->format_rules[0]['value']);

        $this->actingAs($user)->patchJson(route('tables.update', $table), ['format_rules' => []])->assertOk();
        $this->assertSame([], $table->fresh()->format_rules);
    }

    public function test_what_a_rule_cannot_be_is_refused()
    {
        $user = User::factory()->create();
        $table = $this->jobs($user, $user);

        foreach ([['tone' => 'red; background: url(x)'], ['condition' => 'matches'], ['scope' => 'page']] as $wrong) {
            $this->actingAs($user)->patchJson(route('tables.update', $table), ['format_rules' => [$this->rule($wrong)]])
                ->assertUnprocessable();
        }

        $this->assertNull($table->fresh()->format_rules);
    }

    public function test_a_rule_goes_when_its_column_does()
    {
        $user = User::factory()->create();
        $table = $this->jobs($user, $user);

        $this->actingAs($user)->patchJson(route('tables.update', $table), [
            'format_rules' => [$this->rule(), $this->rule(['id' => 'two', 'column' => 'nothing_here'])],
        ])->assertOk();

        // One naming no column isn't kept at all, nor the table's id
        $this->assertCount(1, $table->fresh()->format_rules);

        $this->actingAs($user)->deleteJson(route('tables.columns.destroy', [$table, 'cost']))->assertSuccessful();

        $this->actingAs($user)->get(route('tables.show', $table))
            ->assertInertia(fn (AssertableInertia $page) => $page->where('formats', []));
    }

    public function test_a_viewer_sees_the_rules_and_cannot_change_them()
    {
        $owner = User::factory()->create();
        $viewer = User::factory()->create();
        $project = Project::factory()->withMember($owner, Project::OWNER)->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $table = $this->jobs($project, $owner);

        $this->actingAs($owner)->patchJson(route('tables.update', $table), ['format_rules' => [$this->rule()]])->assertOk();

        $this->actingAs($viewer)->get(route('tables.show', $table))
            ->assertInertia(fn (AssertableInertia $page) => $page->where('formats.0.tone', 'rose'));

        $this->actingAs($viewer)->patchJson(route('tables.update', $table), ['format_rules' => []])->assertForbidden();
        $this->assertCount(1, $table->fresh()->format_rules);
    }

    public function test_a_note_gets_the_rules_and_the_values_they_read_without_drawing_that_column()
    {
        $user = User::factory()->create();
        $table = $this->jobs($user, $user);
        $note = (new Note(['title' => 'Report']))->ownedBy($user, $user);
        $note->save();

        $this->actingAs($user)->patchJson(route('tables.update', $table), ['format_rules' => [$this->rule()]])->assertOk();

        $this->actingAs($user)
            ->getJson(route('notes.table-view', ['note' => $note, 'source' => "table: Jobs\ncolumns: Job"]))
            ->assertOk()
            ->assertJsonPath('formats.0.column', 'cost')
            ->assertJsonPath('columns.*.label', ['Job'])
            ->assertJsonPath('shown', 1)
            ->assertJsonPath('rows.0.cost', 900);
    }
}
