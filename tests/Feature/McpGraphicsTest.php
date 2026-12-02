<?php

namespace Tests\Feature;

use App\Jobs\PictureGraphic;
use App\Mcp\Scopes;
use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Graphics\CreateGraphic;
use App\Mcp\Tools\Graphics\DeleteGraphic;
use App\Mcp\Tools\Graphics\ExportGraphic;
use App\Mcp\Tools\Graphics\GetGraphic;
use App\Mcp\Tools\Graphics\ListGraphics;
use App\Mcp\Tools\Graphics\UpdateGraphic;
use App\Models\Drive\DriveFile;
use App\Models\Graphic\Graphic;
use App\Models\Owner;
use App\Models\Project;
use App\Models\User;
use App\Support\Graphic\GraphicRender;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\Fluent\AssertableJson;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * Graphics, the Media app's designs, over MCP: made at a size, read and
 * changed by page and layer, pictured and exported, under the rules the
 * design editor saves by. The browser that draws them is faked.
 */
class McpGraphicsTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake(DriveFile::DISK);
        Queue::fake([PictureGraphic::class]);
        $this->user = User::factory()->create();
    }

    private function picture(Owner $owner, int $width = 400, int $height = 200, string $name = 'mug.png'): DriveFile
    {
        $path = (string) tempnam(sys_get_temp_dir(), 'test-file-');
        imagepng(imagecreatetruecolor($width, $height), $path);

        return DriveFile::keep($path, $name, $owner, null, $owner instanceof User ? $owner : $this->user);
    }

    /** A design of one page: a box, words and, in front, a picture. */
    private function design(): Graphic
    {
        $mug = $this->picture($this->user);

        UserServer::actingAs($this->user)->tool(CreateGraphic::class, [
            'name' => 'Autumn mugs',
            'size' => 'ig-post',
            'pages' => [['background' => ['colour' => '#FDE68A', 'fade' => '#f472b6'], 'layers' => [
                ['kind' => 'shape', 'shape' => 'rect', 'x' => 540, 'y' => 300, 'width' => 900, 'height' => 200, 'fill' => '#ffffff', 'radius' => 24],
                ['kind' => 'text', 'text' => "แก้วใหม่\nมาแล้ว", 'y' => 300, 'size' => 80, 'bold' => true, 'font' => 'display'],
                ['kind' => 'picture', 'src' => $mug->ref_id, 'y' => 760, 'width' => 600],
            ]]],
        ])->assertOk();

        return $this->user->graphics()->sole();
    }

    public function test_a_design_is_made_at_a_size_with_its_layers()
    {
        $graphic = $this->design();

        $this->assertSame([1080, 1080, 'Autumn mugs'], [$graphic->width, $graphic->height, $graphic->name]);
        $this->assertSame(['colour' => '#fde68a', 'fade' => '#f472b6'], $graphic->pages[0]['background']);
        [$box, $words, $mug] = $graphic->pages[0]['layers']['items'];
        $this->assertSame('Box', $box['name']);
        $this->assertNull($box['stroke']);
        // In the middle unless placed, and called by its first line
        $this->assertEquals([540, 300, 'แก้วใหม่'], [$words['x'], $words['y'], $words['name']]);
        // 400 by 200, shown 600 across: its shape kept
        $this->assertEquals([1.5, 1.5], [$mug['scaleX'], $mug['scaleY']]);

        // Its list's picture is drawn behind the scenes
        Queue::assertPushed(PictureGraphic::class, fn (PictureGraphic $job) => $job->graphicId === $graphic->id && $job->viewerId === $this->user->id);
    }

    public function test_it_is_read_with_sizes_as_seen_and_the_usual_left_out()
    {
        $graphic = $this->design();
        // Its words made larger by a corner on the page
        $pages = $graphic->pages;
        $pages[0]['layers']['items'][1] = [...$pages[0]['layers']['items'][1], 'scaleX' => 1.5, 'scaleY' => 1.5];
        $graphic->forceFill(['pages' => $pages])->save();

        UserServer::actingAs($this->user)->tool(GetGraphic::class, ['ref_id' => $graphic->ref_id])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->has('pages', 1)
                ->where('pages.0.page', 1)
                ->where('pages.0.layers.0', ['id' => $pages[0]['layers']['items'][0]['id'], 'kind' => 'shape', 'shape' => 'rect', 'width' => 900, 'height' => 200, 'fill' => '#ffffff', 'radius' => 24, 'x' => 540, 'y' => 300])
                ->where('pages.0.layers.1.size', 120)
                ->missing('pages.0.layers.1.scaleX')
                ->missing('pages.0.layers.1.name')
                ->where('pages.0.layers.2.width', 600)
                ->where('pages.0.layers.2.height', 300)
                ->etc());
    }

    public function test_layers_are_changed_moved_added_and_deleted_by_id()
    {
        $graphic = $this->design();
        [$box, $words, $mug] = array_column($graphic->pages[0]['layers']['items'], 'id');

        UserServer::actingAs($this->user)->tool(UpdateGraphic::class, [
            'ref_id' => $graphic->ref_id,
            'update_layers' => [
                ['id' => $words, 'text' => 'New mugs', 'colour' => '#1d4ed8', 'style' => ['shadow' => ['colour' => '#000000', 'blur' => 8]]],
                ['id' => $mug, 'height' => 100, 'position' => 1],
            ],
            'add_layers' => [['page' => '1', 'kind' => 'shape', 'shape' => 'line', 'width' => 400, 'y' => 500]],
            'delete_layers' => [$box],
        ])->assertOk()->assertStructuredContent(fn (AssertableJson $json) => $json->has('new_layers', 1)->missing('new_pages')->etc());

        $graphic->refresh();
        $items = $graphic->pages[0]['layers']['items'];
        $this->assertSame([$mug, $words], array_column(array_slice($items, 0, 2), 'id'));
        $this->assertEquals([0.5, 0.5], [$items[0]['scaleX'], $items[0]['scaleY']]);
        $this->assertSame(['New mugs', 'New mugs', '#1d4ed8'], [$items[1]['text'], $items[1]['name'], $items[1]['colour']]);
        $this->assertTrue($items[1]['bold']);
        $this->assertEquals(8, $items[1]['style']['shadow']['blur']);
        // A line is its stroke: nothing inside it
        $this->assertSame([null, '#111827'], [$items[2]['fill'], $items[2]['stroke']]);
        // A page open on it hears of a newer one
        $this->assertSame(1, $graphic->revision);
    }

    public function test_pages_are_added_copied_moved_and_deleted()
    {
        $graphic = $this->design();
        $first = $graphic->pages[0];
        $change = fn (array $with) => UserServer::actingAs($this->user)->tool(UpdateGraphic::class, ['ref_id' => $graphic->ref_id, ...$with]);

        $change(['add_pages' => [
            ['copy_of' => 1, 'background' => ['fade' => 'none'], 'layers' => [['kind' => 'text', 'text' => 'Page two']]],
            ['background' => ['colour' => '#111827'], 'position' => 1],
        ]])->assertOk();

        $pages = $graphic->refresh()->pages;
        $this->assertCount(3, $pages);
        $this->assertSame('#111827', $pages[0]['background']['colour']);
        $this->assertSame($first['id'], $pages[1]['id']);
        $this->assertSame(['colour' => '#fde68a'], $pages[2]['background']);
        $this->assertCount(4, $pages[2]['layers']['items']);
        // Under ids of their own: a change to one page's layer is that page's alone
        $this->assertCount(7, array_unique(array_merge(...array_map(fn ($page) => array_column($page['layers']['items'], 'id'), $pages))));

        $change(['update_pages' => [['page' => 3, 'position' => 1]], 'delete_pages' => [1]])->assertOk();
        $this->assertSame([$pages[2]['id'], $pages[1]['id']], array_column($graphic->refresh()->pages, 'id'));

        $change(['delete_pages' => [1, 2]])->assertHasErrors(['at least one page']);
        $this->assertCount(2, $graphic->refresh()->pages);
    }

    public function test_what_is_wrong_is_said_and_nothing_is_changed()
    {
        $graphic = $this->design();
        $words = $graphic->pages[0]['layers']['items'][1]['id'];
        $theirs = $this->picture(User::factory()->create());
        $before = $graphic->pages;

        foreach ([
            'has no "fontsize"' => ['update_layers' => [['id' => $words, 'fontsize' => 20]]],
            'has no layer "nope"' => ['update_layers' => [['id' => $words, 'text' => 'Changed'], ['id' => 'nope', 'x' => 1]]],
            'has no page "9"' => ['add_layers' => [['page' => 9, 'kind' => 'text', 'text' => 'Hi']]],
            'text layer "Hi"' => ['add_layers' => [['kind' => 'text', 'text' => 'Hi', 'font' => 'comic']]],
            '"fill" is a colour' => ['add_layers' => [['kind' => 'shape', 'shape' => 'rect', 'fill' => 'red']]],
            'not a picture in this space' => ['add_layers' => [['kind' => 'picture', 'src' => $theirs->ref_id]]],
            'takes "colour", "fade" and "photo"' => ['update_pages' => [['page' => 1, 'background' => ['color' => '#ffffff']]]],
        ] as $said => $change) {
            UserServer::actingAs($this->user)->tool(UpdateGraphic::class, ['ref_id' => $graphic->ref_id, ...$change])->assertHasErrors([$said]);
        }

        $this->assertEquals($before, $graphic->refresh()->pages);
        UserServer::actingAs($this->user)->tool(CreateGraphic::class, ['name' => 'No size'])->assertHasErrors();
    }

    public function test_a_projects_designs_are_listed_with_its_brand_and_changed_only_by_its_editors()
    {
        $viewer = User::factory()->create();
        $project = Project::factory()->withMember($this->user)->withMember($viewer, Project::VIEWER)->create(['name' => 'Mug shop']);
        $project->brandKit()->create(['content' => ['colours' => ['#1d4ed8'], 'fonts' => [], 'logos' => []]]);

        UserServer::actingAs($this->user)->tool(CreateGraphic::class, ['project' => 'Mug shop', 'name' => 'Poster', 'width' => 600, 'height' => 900])->assertOk();
        $poster = $project->graphics()->sole();

        UserServer::actingAs($viewer)->tool(ListGraphics::class, ['project' => 'Mug shop'])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('graphics.0.name', 'Poster')->where('graphics.0.pages', 1)->where('brand.colours', ['#1d4ed8'])->etc());
        UserServer::actingAs($viewer)->tool(UpdateGraphic::class, ['project' => 'Mug shop', 'ref_id' => $poster->ref_id, 'name' => 'Mine'])->assertHasErrors();
        UserServer::actingAs($viewer)->tool(DeleteGraphic::class, ['project' => 'Mug shop', 'ref_id' => $poster->ref_id])->assertHasErrors();
        // Not among one's own
        UserServer::actingAs($this->user)->tool(GetGraphic::class, ['ref_id' => $poster->ref_id])->assertHasErrors(['was not found']);

        UserServer::actingAs($this->user)->tool(DeleteGraphic::class, ['project' => 'Mug shop', 'ref_id' => $poster->ref_id])->assertOk();
        $this->assertSame(0, Graphic::count());
    }

    public function test_it_is_pictured_and_exported_to_the_drive()
    {
        $graphic = $this->design();
        UserServer::actingAs($this->user)->tool(UpdateGraphic::class, ['ref_id' => $graphic->ref_id, 'add_pages' => [['copy_of' => 1]]])->assertOk();
        $asked = [];
        Http::fake(function (Request $request) use (&$asked) {
            parse_str((string) parse_url($request['url'], PHP_URL_QUERY), $query);
            $asked[] = $query;
            $bytes = ['png' => "\x89PNG\r\n", 'jpg' => "\xFF\xD8\xFF", 'pdf' => '%PDF-1.4'][$query['format']];

            return Http::response(['result' => json_encode(['file' => 'data:;base64,'.base64_encode($bytes)])]);
        });

        UserServer::actingAs($this->user)->tool(GetGraphic::class, ['ref_id' => $graphic->ref_id, 'page' => 2, 'image' => true])->assertOk()->assertSee('page 2');
        $this->assertSame([$graphic->refresh()->pages[1]['id'], '1200'], [$asked[0]['page'], $asked[0]['side']]);

        UserServer::actingAs($this->user)->tool(ExportGraphic::class, ['ref_id' => $graphic->ref_id])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json->has('files', 2)->where('files.1.name', 'Autumn mugs 2.png')->etc());
        UserServer::actingAs($this->user)->tool(ExportGraphic::class, ['ref_id' => $graphic->ref_id, 'format' => 'pdf'])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->has('files', 1)->where('files.0.name', 'Autumn mugs.pdf')->etc());

        (new PictureGraphic($graphic->id, $this->user->id))->handle();
        $this->assertSame("\xFF\xD8\xFF", Storage::disk(DriveFile::DISK)->get((string) $graphic->refresh()->preview));
    }

    public function test_a_picture_that_cant_be_drawn_is_said()
    {
        $graphic = $this->design();
        Http::fake(fn () => Http::response(['result' => json_encode(['error' => 'A picture in it couldn’t be loaded.'])]));

        UserServer::actingAs($this->user)->tool(ExportGraphic::class, ['ref_id' => $graphic->ref_id])->assertHasErrors(['couldn’t be loaded']);
        // Reading it still answers
        UserServer::actingAs($this->user)->tool(GetGraphic::class, ['ref_id' => $graphic->ref_id, 'image' => true])->assertOk()->assertSee('couldn’t be loaded');
        (new PictureGraphic($graphic->id))->handle();
        $this->assertNull($graphic->refresh()->preview);
    }

    public function test_the_page_the_browser_opens_takes_a_signed_link_and_lends_only_pictures_its_maker_may_see()
    {
        $graphic = $this->design();
        $theirs = $this->picture(User::factory()->create());
        $pages = $graphic->pages;
        // Someone else's file, by its address, as a save from a page could say
        $pages[0]['background']['photo'] = $theirs->url();
        $graphic->forceFill(['pages' => $pages])->save();

        $this->get(route('graphics.render', ['graphic' => $graphic, 'format' => 'png', 'side' => 100]))->assertForbidden();

        $signed = GraphicRender::signed($graphic, $graphic->pages, $this->user);
        $this->assertSame($theirs->url(), $signed[0]['background']['photo']);
        $this->assertStringContainsString('signature=', $signed[0]['layers']['items'][2]['src']);
        $this->get($signed[0]['layers']['items'][2]['src'])->assertOk();

        // The page needn't be in the last build
        $this->withoutVite();
        $url = '';
        Http::fake(function (Request $request) use (&$url) {
            $url = $request['url'];

            return Http::response(['result' => '{}']);
        });
        rescue(fn () => GraphicRender::file($graphic, 'pdf', null, viewer: $this->user), report: false);
        $this->get((string) preg_replace('#^https?://[^/]+#', '', $url))->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('media/GraphicRender')
            ->has('pages', 1)
            ->where('format', 'pdf')
            ->where('size', ['width' => 1080, 'height' => 1080]));
    }

    public function test_a_key_is_given_graphics_as_a_part_of_its_own()
    {
        $this->assertSame(['part' => 'graphics', 'changes' => false], Scopes::of(GetGraphic::class));
        $this->assertSame(['part' => 'graphics', 'changes' => true], Scopes::of(ExportGraphic::class));
    }
}
