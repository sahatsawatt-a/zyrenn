<?php

namespace Tests\Feature;

use App\Http\Controllers\Board\PresentationController;
use App\Models\Board\Board;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * A presentation is a kind of board of its own: its own list and address, opened
 * on its first slide, and apart from the whiteboards.
 */
class PresentationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        // Its page is drawn by a build this test doesn't depend on
        $this->withoutVite();
    }

    public function test_a_new_one_opens_on_its_first_slide()
    {
        $user = User::factory()->create();

        $response = $this->actingAs($user)->post(route('presentations.store'), ['title' => 'Plan']);

        $board = Board::sole();
        $response->assertRedirect(route('presentations.show', $board));
        $this->assertSame(Board::PRESENTATION, $board->kind);
        $this->assertSame('Plan', $board->title);
        $this->assertSame(['frame'], array_column($board->content['items'], 'kind'));

        $this->actingAs($user)->get(route('presentations.show', $board))->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('boards/Show')->where('kind', Board::PRESENTATION));
    }

    public function test_it_has_its_own_list_apart_from_whiteboards()
    {
        $user = User::factory()->create();
        $slides = (new Board(['title' => 'Slides']))->ownedBy($user, $user);
        $slides->kind = Board::PRESENTATION;
        $slides->save();
        $plain = (new Board(['title' => 'Plain']))->ownedBy($user, $user);
        $plain->save();

        $this->actingAs($user)->get(route('presentations.index'))->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('presentations/Index')
                ->has('presentations', 1)
                ->where('presentations.0.ref_id', $slides->ref_id));
        $this->actingAs($user)->get(route('boards.index'))->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('boards', 1)->where('boards.0.ref_id', $plain->ref_id));
    }

    public function test_addresses_lead_where_they_should()
    {
        $user = User::factory()->create();
        $slides = (new Board(['title' => 'Slides']))->ownedBy($user, $user);
        $slides->kind = Board::PRESENTATION;
        $slides->save();
        $plain = (new Board(['title' => 'Plain']))->ownedBy($user, $user);
        $plain->save();

        $this->actingAs($user)->get(route('boards.show', $slides))->assertRedirect(route('presentations.show', $slides));
        $this->actingAs($user)->get(route('presentations.show', $plain))->assertNotFound();
        $this->actingAs(User::factory()->create())->get(route('presentations.show', $slides))->assertForbidden();
    }

    public function test_deleting_one_goes_back_to_its_list()
    {
        $user = User::factory()->create();
        $slides = (new Board(['title' => 'Slides']))->ownedBy($user, $user);
        $slides->kind = Board::PRESENTATION;
        $slides->save();

        $this->actingAs($user)->delete(route('boards.destroy', $slides))->assertRedirect(route('presentations.index'));
    }

    public function test_a_project_has_them_too_and_a_viewer_cant_make_one()
    {
        $owner = User::factory()->create();
        $project = Project::factory()->create();
        $project->members()->attach($owner, ['role' => 'owner']);

        $this->actingAs($owner)->post(route('projects.presentations.store', $project))->assertRedirect();
        $this->assertSame($project->id, Board::sole()->project_id);
        $this->actingAs($owner)->get(route('projects.presentations.index', $project))->assertOk();

        $this->actingAs(User::factory()->create())
            ->post(route('projects.presentations.store', $project))
            ->assertForbidden();
    }

    public function test_a_whiteboard_can_become_a_presentation_and_back_keeping_what_is_on_it()
    {
        $user = User::factory()->create();
        $items = [PresentationController::firstSlide()];
        $board = (new Board(['title' => 'Plain', 'content' => ['items' => $items]]))->ownedBy($user, $user);
        $board->save();

        $this->actingAs($user)->patch(route('boards.kind', $board), ['kind' => 'presentation'])
            ->assertRedirect(route('presentations.show', $board));
        $this->assertTrue($board->fresh()->isPresentation());
        $this->assertSame('slide1', $board->fresh()->content['items'][0]['id']);

        $this->actingAs($user)->patch(route('boards.kind', $board), ['kind' => 'board'])
            ->assertRedirect(route('boards.show', $board));

        // Nothing else can be asked of it
        $this->actingAs($user)->patchJson(route('boards.kind', $board), ['kind' => 'circuit'])->assertUnprocessable();
        $this->actingAs(User::factory()->create())->patch(route('boards.kind', $board), ['kind' => 'presentation'])->assertForbidden();

        // A circuit is drawn to its own measure: it stays what it is
        $circuit = (new Board(['title' => 'Wired']))->ownedBy($user, $user);
        $circuit->kind = Board::CIRCUIT;
        $circuit->save();
        $this->actingAs($user)->patch(route('boards.kind', $circuit), ['kind' => 'presentation'])->assertNotFound();
    }
}
