<?php

namespace App\Models\Concerns;

use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * Something anyone with its link may open -- a note to read, an exercise to
 * do: its link's secret made the first time it is shared and the same while
 * it stays so. Off, the link stops working, and on again it is a new one.
 * Its page and the MCP tool both switch it here (shareUrl() says where).
 *
 * @property string|null $share_token
 * @property Carbon|null $shared_at
 */
trait SharedByLink
{
    /** Shared or not; quietly, as it isn't a change to what it says. */
    public function share(bool $on): void
    {
        if (! $on) {
            $this->forceFill(['share_token' => null, 'shared_at' => null])->saveQuietly();
        } elseif ($this->share_token === null) {
            $this->forceFill(['share_token' => Str::random(40), 'shared_at' => now()])->saveQuietly();
        }
    }
}
