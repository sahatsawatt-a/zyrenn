<?php

namespace App\Support\Maps;

use RuntimeException;

/** DPT's map service could not answer, in words for whoever looks. */
final class TownPlanFailed extends RuntimeException {}
