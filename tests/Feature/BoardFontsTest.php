<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Boards\GetBoard;
use App\Mcp\Tools\Boards\UpdateBoard;
use App\Models\Board\Board;
use App\Models\Drive\DriveFile;
use App\Models\User;
use App\Support\Board\BoardFonts;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Testing\Fluent\AssertableJson;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * Fonts of one's own on a board (#211): the font files in the space's Drive,
 * offered on its boards, followed by the renderer through signed links, and
 * written on items as "font:<ref_id>" -- from the canvas or over MCP.
 */
class BoardFontsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake(DriveFile::DISK);
    }

    private function font(User $user, string $name): DriveFile
    {
        return DriveFile::store(UploadedFile::fake()->createWithContent($name, "\x00\x01\x00\x00font"), $user);
    }

    public function test_a_spaces_font_files_are_its_boards_fonts_by_name()
    {
        $user = User::factory()->create();
        $bold = $this->font($user, 'Montserrat-Bold.ttf');
        $this->font($user, 'brand_face.woff2');
        DriveFile::store(UploadedFile::fake()->createWithContent('notes.txt', 'not a font'), $user);
        // Someone else's are not this space's
        $this->font(User::factory()->create(), 'Theirs.otf');

        $fonts = BoardFonts::of($user);

        $this->assertSame(['brand face', 'Montserrat Bold'], array_column($fonts, 'name'));
        $this->assertSame($bold->url(), collect($fonts)->firstWhere('ref_id', $bold->ref_id)['url']);
    }

    public function test_the_board_offers_them_and_the_renderer_follows_signed_links()
    {
        $user = User::factory()->create();
        $font = $this->font($user, 'Brand.otf');
        $board = Board::factory()->for($user)->create(['content' => ['items' => []]]);

        $this->actingAs($user)
            ->get(route('boards.show', $board))
            ->assertInertia(fn (Assert $page) => $page
                ->where('fonts.0.ref_id', $font->ref_id)
                ->where('fonts.0.name', 'Brand'));

        auth()->logout();

        $signed = null;
        $this->get(URL::temporarySignedRoute('boards.render', now()->addMinutes(5), ['board' => $board, 'mode' => 'picture'], absolute: false))
            ->assertOk()
            ->assertInertia(function (Assert $page) use (&$signed, $font) {
                $page->where('fonts.0.url', function (string $url) use (&$signed, $font) {
                    $signed = $url;

                    return str_starts_with($url, "/drive/files/{$font->ref_id}/signed?");
                });
            });

        // Signed in as nobody, the font comes by its link
        $this->get($signed)->assertOk();
    }

    public function test_mcp_writes_in_a_font_of_the_spaces_own_and_get_board_lists_them()
    {
        $user = User::factory()->create();
        $font = $this->font($user, 'Brand.ttf');
        $board = Board::factory()->for($user)->create(['content' => ['items' => []]]);

        UserServer::actingAs($user)
            ->tool(UpdateBoard::class, ['ref_id' => $board->ref_id, 'add_items' => [
                ['id' => 'w', 'kind' => 'text', 'text' => 'GPM', 'fontFamily' => "font:{$font->ref_id}"],
            ]])
            ->assertOk();

        $this->assertSame("font:{$font->ref_id}", $board->fresh()->content['items'][0]['fontFamily']);

        UserServer::actingAs($user)
            ->tool(GetBoard::class, ['ref_id' => $board->ref_id])
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('fonts.0.fontFamily', "font:{$font->ref_id}")
                ->where('fonts.0.name', 'Brand')
                ->etc());

        UserServer::actingAs($user)
            ->tool(UpdateBoard::class, ['ref_id' => $board->ref_id, 'add_items' => [
                ['kind' => 'text', 'text' => 'x', 'fontFamily' => 'Comic Sans'],
            ]])
            ->assertHasErrors();
    }
}
