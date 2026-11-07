<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Drive\ListDrive;
use App\Models\Drive\DriveFile;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * list-drive in any order the Drive page offers -- by name either way, by
 * size either way, oldest or newest -- and 3D models found by their kind.
 */
class McpDriveOrderTest extends TestCase
{
    use RefreshDatabase;

    public function test_files_come_in_the_order_asked_and_models_are_found()
    {
        $user = User::factory()->create();
        DriveFile::factory()->for($user)->create(['name' => 'b.png', 'size' => 10]);
        DriveFile::factory()->for($user)->create(['name' => 'a.png', 'size' => 999]);
        DriveFile::factory()->for($user)->create(['name' => 'c.glb', 'mime' => 'model/gltf-binary', 'kind' => 'model', 'size' => 50]);

        $names = function (array $arguments) use ($user): array {
            $got = [];
            UserServer::actingAs($user)->tool(ListDrive::class, $arguments)
                ->assertOk()
                ->assertStructuredContent(function (AssertableJson $json) use (&$got) {
                    $got = array_column($json->toArray()['files'], 'name');
                    $json->etc();
                });

            return $got;
        };

        $this->assertSame(['c.glb', 'a.png', 'b.png'], $names([]));
        $this->assertSame(['b.png', 'a.png', 'c.glb'], $names(['order' => 'oldest']));
        $this->assertSame(['a.png', 'b.png', 'c.glb'], $names(['order' => 'name']));
        $this->assertSame(['c.glb', 'b.png', 'a.png'], $names(['order' => 'name_desc']));
        $this->assertSame(['a.png', 'c.glb', 'b.png'], $names(['order' => 'largest']));
        $this->assertSame(['b.png', 'c.glb', 'a.png'], $names(['order' => 'smallest']));
        // The biggest file alone
        $this->assertSame(['a.png'], $names(['order' => 'largest', 'limit' => 1]));
        // 3D models, as the argument has always offered
        $this->assertSame(['c.glb'], $names(['kind' => 'model']));

        UserServer::actingAs($user)->tool(ListDrive::class, ['order' => 'sideways'])->assertHasErrors();
    }
}
