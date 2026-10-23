<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Tables\CreateTable;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;
use ZipArchive;

/**
 * A table shown in a note (#82): a ```table fence names one of the note's
 * owner's Tables and how to show it; its rows are read for whoever opens the
 * note, sorted and cut to length, with the columns the view is drawn by.
 */
class NoteTableViewTest extends TestCase
{
    use RefreshDatabase;

    private function models(User|Project $owner, User $by): void
    {
        UserServer::actingAs($by)->tool(CreateTable::class, [
            'title' => 'Speech models',
            ...($owner instanceof Project ? ['project' => $owner->ref_id] : []),
            'columns' => [
                ['label' => 'Model'],
                ['label' => 'Kind', 'type' => 'select', 'choices' => ['Whisper', 'Typhoon']],
                ['label' => 'Errors', 'type' => 'numeric'],
                ['label' => 'Speed', 'type' => 'numeric'],
            ],
            'rows' => [
                ['Model' => 'turbo', 'Kind' => 'Whisper', 'Errors' => 14.6, 'Speed' => 12.7],
                ['Model' => 'Pathumma', 'Kind' => 'Whisper', 'Errors' => 9.5, 'Speed' => 3.9],
                ['Model' => 'realtime', 'Kind' => 'Typhoon', 'Errors' => 15.2, 'Speed' => 225],
            ],
        ])->assertOk();
    }

    private function note(User|Project $owner, User $by): Note
    {
        $note = (new Note(['title' => 'Report']))->ownedBy($owner, $by);
        $note->save();

        return $note;
    }

    private function read(User $user, Note $note, string $source)
    {
        return $this->actingAs($user)->getJson(route('notes.table-view', ['note' => $note, 'source' => $source]));
    }

    public function test_a_table_is_shown_sorted_cut_and_with_the_columns_asked_for()
    {
        $user = User::factory()->create();
        $this->models($user, $user);
        $note = $this->note($user, $user);

        $this->read($user, $note, "table: speech models\ncolumns: Model, Errors\nsort: Errors\nrows: 2")
            ->assertOk()
            ->assertJsonPath('title', 'Speech models')
            ->assertJsonPath('view', 'table')
            ->assertJsonPath('shown', 2)
            ->assertJsonPath('columns.*.label', ['Model', 'Errors'])
            ->assertJsonPath('rows.*.model', ['Pathumma', 'turbo'])
            ->assertJsonPath('total', 3)
            ->assertJsonPath('all.*.label', ['Model', 'Kind', 'Errors', 'Speed']);

        // Largest first, every column when none are named
        $this->read($user, $note, "table: Speech models\nsort: -Speed")
            ->assertJsonPath('rows.*.model', ['realtime', 'turbo', 'Pathumma'])
            ->assertJsonPath('shown', 4);
    }

    public function test_a_view_reads_the_columns_it_is_drawn_by()
    {
        $user = User::factory()->create();
        $this->models($user, $user);
        $note = $this->note($user, $user);

        $this->read($user, $note, "table: Speech models\nview: chart\ncolumns: Model\nx: Model\ny: Errors, Speed\nchart: line\nsum: avg")
            ->assertOk()
            ->assertJsonPath('view', 'chart')
            ->assertJsonPath('shown', 1)
            ->assertJsonPath('columns.*.label', ['Model', 'Errors', 'Speed'])
            ->assertJsonPath('uses', ['x' => 'model'])
            ->assertJsonPath('y', ['errors', 'speed'])
            ->assertJsonPath('chart', 'line')
            ->assertJsonPath('sum', 'avg');

        // A board's group gives its choices, in order
        $this->read($user, $note, "table: Speech models\nview: board\ngroup: Kind")
            ->assertJsonPath('uses', ['group' => 'kind'])
            ->assertJsonPath('columns.1.options.*.value', ['Whisper', 'Typhoon']);
    }

    public function test_what_cannot_be_shown_is_said_and_no_one_elses_table_is()
    {
        $user = User::factory()->create();
        $this->models($user, $user);
        $note = $this->note($user, $user);

        $this->read($user, $note, 'table: Nothing')->assertOk()->assertJsonPath('problem', 'There is no table called "Nothing" here.');
        $this->read($user, $note, "table: Speech models\ncolumns: Model, Power")
            ->assertJsonPath('problem', '"Speech models" has no column called "Power": it has Model, Kind, Errors, Speed.');
        $this->read($user, $note, "table: Speech models\nsort: Power")->assertJsonPath('problem', '"Speech models" has no column called "Power" to sort by.');
        $this->read($user, $note, 'view: chart')->assertJsonPath('problem', 'Choose a table to show it here.');

        // Another person's note names a table only they would have
        $other = User::factory()->create();
        $this->read($other, $this->note($other, $other), 'table: Speech models')->assertJsonPath('problem', 'There is no table called "Speech models" here.');
        // ...and their own note isn't theirs to read
        $this->read($other, $note, 'table: Speech models')->assertForbidden();

        // In a project, a viewer sees the project's table through its note
        $viewer = User::factory()->create();
        $project = Project::factory()->withMember($user, Project::OWNER)->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $this->models($project, $user);
        $this->read($viewer, $this->note($project, $user), "table: Speech models\nrows: 1")->assertJsonPath('rows.0.model', 'turbo');
    }

    public function test_the_markdown_export_writes_it_as_a_table()
    {
        Storage::fake('local');
        $user = User::factory()->create();
        $this->models($user, $user);
        Note::factory()->for($user)->create(['title' => 'Report', 'content' => ['type' => 'doc', 'content' => [
            ['type' => 'codeBlock', 'attrs' => ['id' => 'tab00001', 'language' => 'table'], 'content' => [['type' => 'text', 'text' => "table: Speech models\ncolumns: Model, Errors\nsort: Errors\nrows: 2"]]],
        ]]]);

        $zip = new ZipArchive;
        $this->assertTrue($zip->open($this->actingAs($user)->get(route('notes.export'))->assertOk()->baseResponse->getFile()->getPathname()));
        $markdown = (string) $zip->getFromName('Notes/Report.md');

        $this->assertStringContainsString('Speech models (the first 2 of 3 rows)', $markdown);
        $this->assertMatchesRegularExpression('/\| Model\s*\| Errors\s*\|/', $markdown);
        $this->assertMatchesRegularExpression('/\| Pathumma\s*\| 9\.5\s*\|/', $markdown);
        $this->assertStringNotContainsString('realtime', $markdown);
    }
}
