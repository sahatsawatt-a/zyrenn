<?php

namespace Tests\Feature;

use App\Models\Connection;
use App\Models\User;
use App\Support\Connections\TelegramHook;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * How a Telegram bot's webhook stands (#160), as Telegram says it: where it
 * sends (any secret hidden), whether that is this app, what waits, and the
 * last error and when. Telegram is faked, never reached.
 */
class ConnectionTelegramWebhookTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config(['services.workflows.public_url' => 'https://zyrenn.example']);
    }

    private function bot(User $user, string $receive = 'webhook'): Connection
    {
        return Connection::factory()->telegram()->create(['user_id' => $user->id, 'settings' => ['receive' => $receive]]);
    }

    private function telegramSays(array $result): void
    {
        Http::fake(['api.telegram.org/*' => Http::response(['ok' => true, 'result' => $result])]);
    }

    public function test_it_says_where_the_bot_sends_what_waits_and_the_last_error()
    {
        $user = User::factory()->create();
        $bot = $this->bot($user);
        $this->telegramSays([
            'url' => "https://zyrenn.example/hooks/telegram/{$bot->ref_id}",
            'pending_update_count' => 3,
            'last_error_date' => 1762480000,
            'last_error_message' => 'Wrong response from the webhook: 502 Bad Gateway',
            'max_connections' => 40,
        ]);

        $answer = $this->actingAs($user)->getJson(route('connections.webhook', $bot))
            ->assertOk()
            ->assertExactJson([
                'receive' => 'webhook',
                'url' => "https://zyrenn.example/hooks/telegram/{$bot->ref_id}",
                'ours' => true,
                'expected' => "https://zyrenn.example/hooks/telegram/{$bot->ref_id}",
                'pending' => 3,
                'last_error' => ['message' => 'Wrong response from the webhook: 502 Bad Gateway', 'at' => '2025-11-07T01:46:40+00:00'],
                'max_connections' => 40,
            ]);

        // Asked of Telegram with the bot's own token, which never comes back
        Http::assertSent(fn (Request $request) => str_contains($request->url(), '/bot123456:telegram-secret/getWebhookInfo'));
        $this->assertStringNotContainsString('telegram-secret', $answer->getContent());
    }

    public function test_an_address_set_elsewhere_is_said_not_ours_with_its_secrets_hidden()
    {
        $user = User::factory()->create();
        $bot = $this->bot($user);
        $this->telegramSays([
            'url' => 'https://other.example/bot/123456:AAEhBP0av28Q3xyzABCDEFGHIJKLmnopq/in?key=s3cret&x=1',
            'pending_update_count' => 0,
        ]);

        $this->actingAs($user)->getJson(route('connections.webhook', $bot))
            ->assertOk()
            ->assertJsonPath('ours', false)
            ->assertJsonPath('url', 'https://other.example/bot/•••nopq/in?key=•••&x=•••')
            ->assertJsonPath('last_error', null);
    }

    public function test_a_bot_that_asks_for_its_messages_has_no_webhook()
    {
        $user = User::factory()->create();
        $bot = $this->bot($user, 'poll');
        $this->telegramSays(['url' => '', 'pending_update_count' => 7]);

        $this->actingAs($user)->getJson(route('connections.webhook', $bot))
            ->assertOk()
            ->assertJsonPath('receive', 'poll')
            ->assertJsonPath('url', null)
            ->assertJsonPath('pending', 7);
    }

    public function test_it_says_so_when_telegram_cant_be_asked_or_it_isnt_a_bot_or_it_isnt_yours()
    {
        $user = User::factory()->create();
        $bot = $this->bot($user);
        Http::fake(fn () => throw new ConnectionException('down'));

        $this->actingAs($user)->getJson(route('connections.webhook', $bot))
            ->assertStatus(502)
            ->assertJsonPath('message', "Telegram couldn't be asked just now. Try again in a moment.");

        $ai = Connection::factory()->create(['user_id' => $user->id]);
        $this->actingAs($user)->getJson(route('connections.webhook', $ai))->assertStatus(422);

        $this->actingAs(User::factory()->create())->getJson(route('connections.webhook', $bot))->assertForbidden();
    }

    public function test_a_token_telegram_doesnt_know_is_said_so_not_try_again()
    {
        $user = User::factory()->create();
        $bot = $this->bot($user);
        Http::fake(['api.telegram.org/*' => Http::response(['ok' => false, 'error_code' => 401, 'description' => 'Unauthorized'], 401)]);

        $this->actingAs($user)->getJson(route('connections.webhook', $bot))
            ->assertStatus(422)
            ->assertJsonPath('message', 'Telegram turned the bot down (Unauthorized): check its token under Edit.');
    }

    public function test_long_tokens_in_an_address_are_hidden_and_plain_words_kept()
    {
        $this->assertSame('https://a.example/hooks/telegram/abcde12345', TelegramHook::hidden('https://a.example/hooks/telegram/abcde12345'));
        $this->assertSame('https://a.example/hooks/•••Xy9z', TelegramHook::hidden('https://a.example/hooks/aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vWXy9z'));
        $this->assertSame('•••', TelegramHook::hidden('not an address'));
    }
}
