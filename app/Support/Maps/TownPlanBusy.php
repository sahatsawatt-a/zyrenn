<?php

namespace App\Support\Maps;

use RuntimeException;

/**
 * DPT was asked about another point a moment ago: this one waits its turn,
 * $seconds or so.
 */
final class TownPlanBusy extends RuntimeException
{
    public function __construct(public readonly int $seconds)
    {
        parent::__construct("DPT is asked about one point every {$seconds} seconds.");
    }
}
