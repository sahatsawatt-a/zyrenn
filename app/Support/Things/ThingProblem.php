<?php

namespace App\Support\Things;

use RuntimeException;

/** A thing's parts or settings that can't be kept as given: said to whoever gave them. */
final class ThingProblem extends RuntimeException {}
