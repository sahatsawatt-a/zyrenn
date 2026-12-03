<?php

namespace App\Support\Cutout;

use RuntimeException;

/** The cut-out model can't take a photo just now -- its graphics card is taken -- and may be asked again. */
final class CutoutBusy extends RuntimeException {}
