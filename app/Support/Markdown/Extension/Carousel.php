<?php

namespace App\Support\Markdown\Extension;

use League\CommonMark\Node\Block\AbstractBlock;

/**
 * Several pictures (and videos) shown one at a time, slid across:
 * `:::carousel`, a line each -- ![caption](url) or <video src="…" title="…"></video> -- and `:::`.
 */
final class Carousel extends AbstractBlock {}
