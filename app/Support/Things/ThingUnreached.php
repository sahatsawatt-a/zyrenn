<?php

namespace App\Support\Things;

use RuntimeException;

/** What was meant for a thing never got to the broker; the message says why, for a person. */
final class ThingUnreached extends RuntimeException {}
