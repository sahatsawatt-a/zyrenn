<?php

namespace App\Jobs;

use App\Support\Maps\Metro;
use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Log;
use RuntimeException;

/**
 * The metro from OpenStreetMap, asked for by a map looking there: which
 * networks run through a cell (Metro::fetchCell), or -- given one of them --
 * that network whole (Metro::fetchNetwork). Each once, however many pages ask
 * while it runs.
 */
class FetchMetro implements ShouldBeUnique, ShouldQueue
{
    use Queueable;

    /** One Overpass question, up to 80 s a server, two servers at most. */
    public int $timeout = 190;

    public int $tries = 1;

    public int $uniqueFor = 300;

    /**
     * @param  array{id: string, key: string, by: string, value: string|list<int>, name: string}|null  $network
     */
    public function __construct(public string $cell, public ?array $network = null) {}

    public function uniqueId(): string
    {
        return $this->network['id'] ?? $this->cell;
    }

    public function handle(): void
    {
        try {
            $this->network === null
                ? Metro::fetchCell($this->cell)
                : Metro::fetchNetwork($this->network, $this->cell);
        } catch (RuntimeException $failed) {
            // OpenStreetMap's servers busy: the map says so, and asks again later
            Metro::failed($this->uniqueId(), $failed->getMessage());
            Log::warning('Metro fetch failed', ['what' => $this->uniqueId(), 'why' => $failed->getMessage()]);
        }
    }
}
