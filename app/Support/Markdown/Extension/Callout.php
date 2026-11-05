<?php

namespace App\Support\Markdown\Extension;

use League\CommonMark\Node\Block\AbstractBlock;

final class Callout extends AbstractBlock
{
    /** What its background can be; none is the plain one. As CalloutNode.ts. */
    public const COLORS = ['gray', 'blue', 'green', 'yellow', 'orange', 'red', 'purple', 'pink'];

    public function __construct(public readonly string $icon, public readonly ?string $color = null)
    {
        parent::__construct();
    }
}
