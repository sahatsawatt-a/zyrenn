<?php

namespace App\Support\Markdown\Extension;

use League\CommonMark\Node\Block\AbstractBlock;
use League\CommonMark\Parser\Block\AbstractBlockContinueParser;
use League\CommonMark\Parser\Block\BlockContinue;
use League\CommonMark\Parser\Block\BlockContinueParserInterface;
use League\CommonMark\Parser\Cursor;

/**
 * Holds any blocks until a `:::` line closes the callout, the reveal or the
 * carousel: each is a `:::` line, what it holds, and a `:::` line.
 */
final class CalloutParser extends AbstractBlockContinueParser
{
    public function __construct(private readonly Callout|Reveal|Carousel $block) {}

    public function getBlock(): Callout|Reveal|Carousel
    {
        return $this->block;
    }

    public function isContainer(): bool
    {
        return true;
    }

    public function canContain(AbstractBlock $childBlock): bool
    {
        return true;
    }

    public function tryContinue(Cursor $cursor, BlockContinueParserInterface $activeBlockParser): BlockContinue
    {
        if (! $cursor->isIndented() && trim($cursor->getRemainder()) === ':::') {
            $cursor->advanceToEnd();

            return BlockContinue::finished();
        }

        return BlockContinue::at($cursor);
    }
}
