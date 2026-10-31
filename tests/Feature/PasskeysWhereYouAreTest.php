<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * A passkey is made for the address you are at, when it is one of the app's
 * own -- APP_URL's or the public one (the tunnel) -- and for APP_URL's anywhere else.
 */
class PasskeysWhereYouAreTest extends TestCase
{
    use RefreshDatabase;

    private function relyingPartyAt(string $origin): ?string
    {
        $user = User::factory()->create();

        return $this->actingAs($user)
            ->withSession(['auth.password_confirmed_at' => time()])
            ->getJson("{$origin}/user/passkeys/options")
            ->assertOk()
            ->json('options.rp.id');
    }

    public function test_a_passkey_is_made_for_the_app_address_you_are_at()
    {
        config(['app.url' => 'https://zyrenn.example.test', 'services.workflows.public_url' => 'https://tunnel.example.com']);

        $this->assertSame('tunnel.example.com', $this->relyingPartyAt('https://tunnel.example.com'));
        $this->assertSame('zyrenn.example.test', $this->relyingPartyAt('https://zyrenn.example.test'));
        $this->assertSame('zyrenn.example.test', $this->relyingPartyAt('https://somewhere-else.example.org'));
    }
}
