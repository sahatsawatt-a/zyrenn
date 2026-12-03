<?php

namespace App\Support\Markdown\Extension;

use League\CommonMark\Node\Block\AbstractBlock;

/**
 * Words shown in several notes at once: `:::synced k3x9m2p7qa` … `:::`, the
 * synced block's ref_id and what it says; without a ref_id, a new one of
 * what is written in it (App\Support\Note\SyncedBlocks).
 */
final class Synced extends AbstractBlock
{
    public function __construct(public readonly string $ref)
    {
        parent::__construct();
    }
}
