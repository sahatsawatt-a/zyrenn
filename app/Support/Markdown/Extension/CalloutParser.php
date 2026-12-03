<?php

namespace App\Support\Markdown\Extension;

use League\CommonMark\Extension\CommonMark\Parser\Block\FencedCodeParser;
use League\CommonMark\Node\Block\AbstractBlock;
use League\CommonMark\Parser\Block\AbstractBlockContinueParser;
use League\CommonMark\Parser\Block\BlockContinue;
use League\CommonMark\Parser\Block\BlockContinueParserInterface;
use League\CommonMark\Parser\Cursor;

/**
 * Holds any blocks until a `:::` line closes the callout, the reveal, the
 * carousel or the synced block: each is a `:::` line, what it holds, and a
 * `:::` line. One can be inside another, and each `:::` closes the innermost.
 */
final class CalloutParser extends AbstractBlockContinueParser
{
    /** How many opened inside this one are still to be closed. */
    private int $inside = 0;

    public function __construct(private readonly Callout|Reveal|Carousel|Synced $block) {}

    public function getBlock(): Callout|Reveal|Carousel|Synced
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
        // In a code block inside it, such a line is code
        if ($cursor->isIndented() || $activeBlockParser instanceof FencedCodeParser) {
            return BlockContinue::at($cursor);
        }

        $line = trim($cursor->getRemainder());

        if (preg_match(CalloutStartParser::OPENS, $line) === 1) {
            $this->inside++;
        } elseif ($line === ':::' && $this->inside-- === 0) {
            $cursor->advanceToEnd();

            return BlockContinue::finished();
        }

        return BlockContinue::at($cursor);
    }
}
