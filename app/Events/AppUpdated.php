<?php

namespace App\Events;

use Illuminate\Broadcasting\Channel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;

/**
 * Zyrenn was built again (`php artisan app:updated`, which bin/deploy runs):
 * told to every open page, signed in or not, so a page of an older build
 * reloads itself at a quiet moment (resources/js/lib/appUpdates.ts) rather
 * than be refused the next time it edits. Only the build goes out.
 */
class AppUpdated implements ShouldBroadcastNow
{
    /**
     * @param  int|null  $only  Told to this user's pages alone (a test, a film); everyone's when null
     */
    public function __construct(public string $build, public ?int $only = null) {}

    public function broadcastOn(): Channel
    {
        return new Channel('app');
    }

    public function broadcastAs(): string
    {
        return 'app.updated';
    }

    /**
     * @return array{build: string, only: int|null}
     */
    public function broadcastWith(): array
    {
        return ['build' => $this->build, 'only' => $this->only];
    }
}
