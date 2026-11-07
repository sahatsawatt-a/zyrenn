<?php

namespace Tests\Feature;

use App\Models\Map\Trip;
use App\Models\Note\Note;
use App\Models\Table\Table;
use App\Models\User;
use App\Support\Table\TableStorage;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * What a note's live values can name: its owner's tables with their columns
 * and trips with their days, and the functions -- only for someone who may
 * read the note, and only the owner's own.
 */
class NoteValueNamesTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_owners_tables_and_trips_are_named()
    {
        $user = User::factory()->create();
        $note = Note::factory()->for($user)->create();
        $table = Table::factory()->for($user)->create(['title' => 'Budget'])->fresh();
        TableStorage::newColumn($table, ['label' => 'THB', 'type' => 'numeric']);
        Trip::factory()->for($user)->create(['title' => 'Shanghai', 'content' => ['days' => [['stops' => []], ['stops' => []]]]]);
        Table::factory()->for(User::factory()->create())->create(['title' => 'Someone else\'s']);
        // Untitled, so a formula can't name them
        Table::factory()->for($user)->create(['title' => '']);
        Trip::factory()->for($user)->create(['title' => ' ']);

        $answer = $this->actingAs($user)->getJson(route('notes.value-names', $note))->assertOk()->json();

        $this->assertSame(['Budget'], array_column($answer['tables'], 'title'));
        $this->assertContains('THB', array_column($answer['tables'][0]['columns'], 'label'));
        // The row's own id is marked, so a value built from the table doesn't start on it
        $this->assertSame(['THB' => false], array_column(array_filter($answer['tables'][0]['columns'], fn ($column) => $column['label'] === 'THB'), 'primary', 'label'));
        $this->assertContains(true, array_column($answer['tables'][0]['columns'], 'primary'));
        $this->assertSame([['title' => 'Shanghai', 'days' => 2]], $answer['trips']);
        $this->assertSame('sum(values…)', $answer['functions']['sum']);
    }

    public function test_someone_who_may_not_read_the_note_gets_nothing()
    {
        $note = Note::factory()->for(User::factory()->create())->create();

        $this->actingAs(User::factory()->create())->getJson(route('notes.value-names', $note))->assertForbidden();
    }
}
