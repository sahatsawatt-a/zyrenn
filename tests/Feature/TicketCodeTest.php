<?php

namespace Tests\Feature;

use App\Models\Connection;
use App\Models\Project;
use App\Models\Ticket\Ticket;
use App\Models\User;
use App\Support\Tickets\CodeRefs;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The code a ticket is about: the commits, pull requests, branches or tags
 * it was found in and fixed in, written as one has them to hand.
 */
class TicketCodeTest extends TestCase
{
    use RefreshDatabase;

    private const SHA = '3f9c2a7b1d4e5f60718293a4b5c6d7e8f9012345';

    private Project $project;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::factory()->create();
        $this->project = Project::factory()->withMember($this->owner)->create();
    }

    public function test_code_is_read_however_it_is_written()
    {
        $this->assertSame(['kind' => 'commit', 'repo' => 'zyrenn/app', 'value' => self::SHA], CodeRefs::read('https://github.com/zyrenn/app/commit/'.strtoupper(self::SHA), null));
        // A commit of a pull request is that commit
        $this->assertSame(['kind' => 'commit', 'repo' => 'zyrenn/app', 'value' => 'abc1234'], CodeRefs::read('github.com/zyrenn/app/pull/12/commits/abc1234', null));
        $this->assertSame(['kind' => 'pull', 'repo' => 'zyrenn/app', 'value' => '12'], CodeRefs::read('https://github.com/zyrenn/app/pull/12/files', null));
        $this->assertSame(['kind' => 'tag', 'repo' => 'zyrenn/app', 'value' => 'v1.2.0'], CodeRefs::read('https://github.com/zyrenn/app/releases/tag/v1.2.0', null));
        $this->assertSame(['kind' => 'branch', 'repo' => 'zyrenn/app', 'value' => 'feat/floor-plan'], CodeRefs::read('https://github.com/zyrenn/app/tree/feat/floor-plan', null));
        $this->assertSame(['kind' => 'commit', 'repo' => 'zyrenn/app', 'value' => 'abc1234'], CodeRefs::read('zyrenn/app@ABC1234', null));
        $this->assertSame(['kind' => 'pull', 'repo' => 'zyrenn/app', 'value' => '7'], CodeRefs::read('zyrenn/app#7', null));
        // A commit's id alone is the repository's given
        $this->assertSame(['kind' => 'commit', 'repo' => 'mine/shop', 'value' => 'abc1234'], CodeRefs::read('abc1234', 'mine/shop'));
        $this->assertNull(CodeRefs::read('abc12', null));
        $this->assertNull(CodeRefs::read('the login fix', null));
    }

    public function test_a_ticket_says_what_found_it_and_what_fixed_it_and_links_them()
    {
        // The project's repository: its GitHub connection's
        Connection::factory()->github()->for($this->project)->create(['user_id' => null, 'settings' => ['repo' => 'https://github.com/zyrenn/shop.git']]);
        $ticket = Ticket::factory()->for($this->project)->create(['type' => Ticket::BUG]);
        $change = fn (array $changes) => $this->actingAs($this->owner)->patch(route('projects.tickets.update', [$this->project, $ticket]), $changes);

        $change(['found_in' => [self::SHA], 'fixed_in' => ['https://github.com/other/lib/pull/4', 'zyrenn/shop@abcdef1', ' ']])->assertSessionHasNoErrors();

        $this->assertSame([
            ['role' => 'found', 'kind' => 'commit', 'repo' => 'zyrenn/shop', 'value' => self::SHA],
            ['role' => 'fixed', 'kind' => 'pull', 'repo' => 'other/lib', 'value' => '4'],
            ['role' => 'fixed', 'kind' => 'commit', 'repo' => 'zyrenn/shop', 'value' => 'abcdef1'],
        ], $ticket->fresh()->code);

        $this->actingAs($this->owner)
            ->get(route('projects.tickets.index', $this->project))
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('tickets.0.code.0.short', '3f9c2a7')
                ->where('tickets.0.code.0.url', 'https://github.com/zyrenn/shop/commit/'.self::SHA)
                ->where('tickets.0.code.1.short', '#4')
                ->where('tickets.0.code.1.url', 'https://github.com/other/lib/pull/4'));

        // One role said alone keeps the other; [] clears it
        $change(['fixed_in' => []])->assertSessionHasNoErrors();
        $this->assertSame(['found'], array_column($ticket->fresh()->code, 'role'));
        $change(['found_in' => null])->assertSessionHasNoErrors();
        $this->assertNull($ticket->fresh()->code);

        // What is no code at all is turned away, by its field
        $change(['fixed_in' => ['the login fix']])->assertSessionHasErrors('fixed_in');
        $this->assertNull($ticket->fresh()->code);
    }

    public function test_a_commits_id_alone_with_no_repository_known_is_kept_as_it_is()
    {
        $ticket = Ticket::factory()->for($this->project)->create();

        $this->actingAs($this->owner)
            ->patch(route('projects.tickets.update', [$this->project, $ticket]), ['found_in' => ['abc1234']])
            ->assertSessionHasNoErrors();

        $this->assertSame([['role' => 'found', 'kind' => 'commit', 'repo' => null, 'value' => 'abc1234', 'short' => 'abc1234', 'url' => null]], CodeRefs::of($ticket->fresh()));
        $this->assertTrue(CodeRefs::hasCommit($ticket->fresh(), 'abc1234ffff'));
        $this->assertFalse(CodeRefs::hasCommit($ticket->fresh(), 'abc'));
    }
}
