<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Boards\GetBoard;
use App\Mcp\Tools\Boards\UpdateBoard;
use App\Models\Board\Board;
use App\Models\User;
use App\Support\Board\BoardSlides;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\Fluent\AssertableJson;
use Laravel\Mcp\Server\Testing\TestResponse;
use Tests\TestCase;

/**
 * Slides laid out in the order presented, and notes that belong to a slide
 * -- as the canvas has them (model/slides.ts), over MCP.
 */
class BoardSlidesTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    private Board $board;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();

        $frame = fn (string $id, float $x, float $y, string $title) => [
            'id' => $id, 'kind' => 'frame', 'x' => $x, 'y' => $y, 'width' => 960, 'height' => 540, 'text' => $title,
        ];
        $box = fn (string $id, string $kind, float $x, float $y, array $more = []) => [
            'id' => $id, 'kind' => $kind, 'x' => $x, 'y' => $y, 'width' => 200, 'height' => 200, 'text' => $id, ...$more,
        ];

        // Out of place, and presented B, A, C
        $this->board = Board::factory()->for($this->user)->create(['content' => ['items' => [
            $frame('B', 500, 900, 'Second'),
            $box('onB', 'text', 600, 1000),
            $box('noteB', 'sticky', 1500, 900, ['slide' => 'B']),
            $frame('A', -300, 4000, 'First'),
            $frame('C', 7000, -2000, 'Third'),
            $box('pinned', 'rect', 7100, -1900, ['locked' => true]),
        ]]]);
    }

    /**
     * @return array<string, array<string, mixed>>
     */
    private function byId(): array
    {
        return array_column($this->board->fresh()->content['items'], null, 'id');
    }

    private function update(array $arguments): TestResponse
    {
        return UserServer::actingAs($this->user)->tool(UpdateBoard::class, ['ref_id' => $this->board->ref_id, ...$arguments]);
    }

    public function test_frames_are_laid_out_in_the_order_presented_each_with_what_it_carries()
    {
        $this->update(['arrange_frames' => '2'])->assertOk();

        $items = $this->byId();
        // B's room is B and the note beside it
        $room = 1500 + 200 - 500;

        $this->assertEquals([500.0, 900.0], [$items['B']['x'], $items['B']['y']]);
        $this->assertEquals([500.0 + $room + BoardSlides::GAP_ACROSS, 900.0], [$items['A']['x'], $items['A']['y']]);
        // Two to a row: C starts the second, with what is locked on it
        $this->assertEquals([500.0, 900.0 + 540 + BoardSlides::GAP_DOWN], [$items['C']['x'], $items['C']['y']]);
        $this->assertEquals([600.0, 900.0 + 540 + BoardSlides::GAP_DOWN + 100], [$items['pinned']['x'], $items['pinned']['y']]);
        // The note kept beside its slide; the order kept as it was
        $this->assertEquals([1500.0, 900.0], [$items['noteB']['x'], $items['noteB']['y']]);
        $this->assertSame(['B', 'onB', 'noteB', 'A', 'C', 'pinned'], array_keys($items));
    }

    public function test_a_row_and_a_second_time_changes_nothing()
    {
        $this->update(['arrange_frames' => 'row'])->assertOk();
        $once = $this->byId();

        $this->assertSame($once['B']['y'], $once['C']['y']);

        $this->update(['arrange_frames' => 'row'])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json->missing('changed')->etc());
        $this->assertEquals($once, $this->byId());
    }

    public function test_an_item_is_made_a_note_of_a_slide_and_of_none()
    {
        $this->update(['update_items' => [['id' => 'onB', 'slide' => 'A']]])->assertOk();
        $this->assertSame('A', $this->byId()['onB']['slide']);

        UserServer::actingAs($this->user)
            ->tool(GetBoard::class, ['ref_id' => $this->board->ref_id])
            ->assertSee('"slide":"A"', false);

        $this->update(['update_items' => [['id' => 'onB', 'slide' => null]]])->assertOk();
        $this->assertArrayNotHasKey('slide', $this->byId()['onB']);
    }

    public function test_a_slide_must_be_a_frame()
    {
        $this->update(['update_items' => [['id' => 'onB', 'slide' => 'pinned']]])
            ->assertHasErrors(['"slide" of "onB" names "pinned", which is not a frame on this board.']);

        $this->assertSame('B', $this->byId()['noteB']['slide']);
    }

    public function test_a_frame_deleted_alone_leaves_its_notes_belonging_to_none()
    {
        $this->update(['delete_items' => ['B']])->assertOk();

        $items = $this->byId();
        $this->assertArrayHasKey('noteB', $items);
        $this->assertArrayNotHasKey('slide', $items['noteB']);
    }

    public function test_a_frame_deleted_with_what_is_on_it_takes_its_notes()
    {
        $this->update(['delete_frames' => ['Second']])->assertOk();

        $this->assertSame(['A', 'C', 'pinned'], array_keys($this->byId()));
    }

    public function test_the_deck_keeps_how_the_slides_are_kept_laid_out()
    {
        $this->update(['deck' => ['arranged' => '3']])->assertOk();
        $this->assertSame(['arranged' => 3], $this->board->fresh()->content['deck']);

        $this->update(['deck' => ['arranged' => null]])->assertOk();
        $this->assertArrayNotHasKey('deck', $this->board->fresh()->content);
    }
}
