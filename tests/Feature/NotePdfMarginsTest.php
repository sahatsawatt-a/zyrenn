<?php

namespace Tests\Feature;

use App\Models\Note\Note;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * A note's own header and footer on its PDF, and its page numbers, kept on
 * the note by whoever may change it, for everyone who opens it -- without
 * counting as an edit of its words.
 */
class NotePdfMarginsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutVite();
    }

    public function test_kept_on_the_note_for_everyone_who_opens_it_and_not_as_an_edit()
    {
        $owner = User::factory()->create();
        $viewer = User::factory()->create();
        $project = Project::start($owner, 'Course');
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $note = (new Note)->ownedBy($project, $owner);
        $note->title = 'Lesson 1';
        $note->save();
        $edited = $note->fresh()->updated_at->toIso8601String();

        $this->travel(5)->minutes();
        $this->actingAs($owner)->putJson(route('notes.pdf-margins', $note), ['header' => '  Lab notes ', 'footer' => '{title}: {page} of {pages}', 'numbers' => false])
            ->assertOk()
            ->assertJsonPath('pdf_margins.header', 'Lab notes');

        $kept = $note->fresh();
        $this->assertEquals(['header' => 'Lab notes', 'footer' => '{title}: {page} of {pages}', 'numbers' => false], $kept->pdf_margins);
        // Not an edit of its words: the page saving its draft sees no change from elsewhere
        $this->assertSame($edited, $kept->updated_at->toIso8601String());

        // Everyone who opens it gets them
        $this->actingAs($viewer)->get(route('notes.show', $note))->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('note.pdf_margins.footer', '{title}: {page} of {pages}'));

        // Only who may change it keeps them
        $this->actingAs($viewer)->putJson(route('notes.pdf-margins', $note), ['header' => 'Mine', 'footer' => '', 'numbers' => true])->assertForbidden();
        $this->actingAs($owner)->putJson(route('notes.pdf-margins', $note), ['header' => str_repeat('a', 201), 'footer' => '', 'numbers' => true])->assertUnprocessable();

        // Back as usual, nothing is kept
        $this->actingAs($owner)->putJson(route('notes.pdf-margins', $note), ['header' => '', 'footer' => null, 'numbers' => true])->assertOk();
        $this->assertNull($note->fresh()->pdf_margins);
        $this->actingAs($owner)->get(route('notes.show', $note))->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('note.pdf_margins', null));
    }
}
