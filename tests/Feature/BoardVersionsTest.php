<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Boards\ListBoardVersions;
use App\Mcp\Tools\Boards\RestoreBoardVersion;
use App\Models\Board\Board;
use App\Models\Project;
use App\Models\User;
use App\Support\Board\BoardVersions;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

/**
 * A board's history and its safety net (#66): versions as it is edited, and
 * the board as it was kept before a save that takes a lot away at once.
 */
class BoardVersionsTest extends TestCase
{
    use RefreshDatabase;

    /** A deck: two slides, the first animated, and twelve stickies on them. */
    private function deck(): array
    {
        $items = [
            ['id' => 'f1', 'kind' => 'frame', 'text' => 'Intro', 'x' => 0, 'y' => 0, 'width' => 960, 'height' => 540,
                'build' => [['item' => 's1', 'kind' => 'fade']]],
            ['id' => 'f2', 'kind' => 'frame', 'text' => 'Pricing', 'x' => 1100, 'y' => 0, 'width' => 960, 'height' => 540],
        ];

        for ($at = 1; $at <= 12; $at++) {
            $items[] = ['id' => "s{$at}", 'kind' => 'sticky', 'text' => "Point {$at}", 'x' => $at * 60, 'y' => 100, 'width' => 50, 'height' => 50];
        }

        return ['items' => $items];
    }

    /** The deck without the items given, and with what else is changed. */
    private function without(array $ids, ?callable $change = null): array
    {
        $items = array_values(array_filter($this->deck()['items'], fn (array $item) => ! in_array($item['id'], $ids, true)));

        return ['items' => $change ? array_map($change, $items) : $items];
    }

    public function test_what_a_save_takes_away_is_said_in_words()
    {
        $deck = $this->deck();

        $this->assertNull(BoardVersions::losses($deck, $this->without(['s1', 's2'])));
        $this->assertSame('10 of 14 items went', BoardVersions::losses($deck, $this->without(['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10'])));
        $this->assertSame('The frame "Pricing"', BoardVersions::losses($deck, $this->without(['f2'])));
        $this->assertSame('Every animation', BoardVersions::losses($deck, $this->without([], fn (array $item) => array_diff_key($item, ['build' => 1]))));
        // Half of a small board is a lot too
        $this->assertSame('2 of 4 items went', BoardVersions::losses(
            ['items' => [['id' => 'a'], ['id' => 'b'], ['id' => 'c'], ['id' => 'd']]],
            ['items' => [['id' => 'a'], ['id' => 'b']]],
        ));
    }

    public function test_a_save_that_takes_a_lot_away_keeps_the_board_as_it_was_and_logs_it()
    {
        Log::spy();
        $board = Board::factory()->create(['title' => 'Q3 deck', 'content' => $this->deck()]);

        // A little at a time is only history
        $board->update(['content' => $this->without(['s12'])]);
        $this->assertSame(0, $board->versions()->whereNotNull('reason')->count());

        // The second slide and its builds, gone in one save -- by an editor
        // storing through the collaboration server, here
        $board->forceFill(['ydoc' => base64_encode('state'), 'content' => $this->without(['f2', 's12'], fn (array $item) => array_diff_key($item, ['build' => 1]))])->save();

        $kept = $board->versions()->whereNotNull('reason')->sole();
        $this->assertSame('The frame "Pricing", and every animation', $kept->reason);
        $this->assertSame('Q3 deck', $kept->title);
        $this->assertCount(13, $kept->content['items']);
        $this->assertNotEmpty(collect($kept->content['items'])->firstWhere('id', 'f1')['build']);
        Log::shouldHaveReceived('warning')->withArgs(fn (string $message, array $context) => str_contains($message, 'lost a lot')
            && $context === ['board' => $board->ref_id, 'lost' => 'The frame "Pricing", and every animation']);
    }

    public function test_its_history_is_listed_pinned_and_restored_in_a_click()
    {
        $user = User::factory()->create();
        $board = Board::factory()->for($user)->create(['content' => $this->deck()]);
        $board->update(['content' => $this->without(['s1'])]);

        $this->actingAs($user)->getJson(route('boards.versions.index', $board))
            ->assertOk()
            ->assertJsonCount(1, 'versions')
            ->assertJsonPath('versions.0.items', 13);

        $pinned = $this->actingAs($user)->postJson(route('boards.versions.store', $board), ['label' => 'Before the review'])
            ->assertCreated()
            ->assertJsonPath('pinned', true)
            ->json('ref_id');

        // Everything but the frames taken away, then put back
        $board->update(['content' => $this->without(array_map(fn (int $at) => "s{$at}", range(1, 12)))]);
        $this->assertCount(2, $board->fresh()->content['items']);

        $this->actingAs($user)->postJson(route('boards.versions.restore', [$board, $pinned]))->assertOk();

        $this->assertCount(13, $board->fresh()->content['items']);
        // What it was just before is a version too, so the restore can be undone
        $this->assertCount(2, $board->versions()->first()->content['items']);
    }

    public function test_a_viewer_reads_the_history_but_cannot_restore_it()
    {
        $owner = User::factory()->create();
        $project = Project::start($owner, 'Deck');
        $viewer = User::factory()->create();
        $project->members()->attach($viewer, ['role' => 'viewer']);
        $board = Board::factory()->create(['user_id' => null, 'project_id' => $project->id, 'content' => $this->deck()]);
        $version = $board->snapshot();

        $this->actingAs($viewer)->getJson(route('boards.versions.index', $board))->assertOk();
        $this->actingAs($viewer)->postJson(route('boards.versions.restore', [$board, $version]))->assertForbidden();
        $this->actingAs(User::factory()->create())->getJson(route('boards.versions.index', $board))->assertForbidden();
    }

    public function test_over_mcp_its_versions_are_listed_and_one_restored()
    {
        $user = User::factory()->create();
        $board = Board::factory()->for($user)->create(['content' => $this->deck()]);
        $board->update(['content' => $this->without(['f2', 's1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10'])]);
        $kept = $board->versions()->whereNotNull('reason')->sole();

        UserServer::actingAs($user)
            ->tool(ListBoardVersions::class, ['ref_id' => $board->ref_id])
            ->assertOk()
            ->assertSee($kept->ref_id)
            ->assertSee('11 of 14 items went, and the frame');

        UserServer::actingAs($user)
            ->tool(RestoreBoardVersion::class, ['ref_id' => $board->ref_id, 'version' => $kept->ref_id])
            ->assertOk()
            ->assertSee('"restored"');

        $this->assertCount(14, $board->fresh()->content['items']);

        UserServer::actingAs($user)
            ->tool(RestoreBoardVersion::class, ['ref_id' => $board->ref_id, 'version' => 'nope'])
            ->assertHasErrors(['no version nope']);
    }
}
