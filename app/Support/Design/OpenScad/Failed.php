<?php

namespace App\Support\Design\OpenScad;

use RuntimeException;

/** A problem in an OpenSCAD file, by its line. */
final class Failed extends RuntimeException
{
    public function __construct(string $message, public readonly int $at)
    {
        parent::__construct($message);
    }
}
