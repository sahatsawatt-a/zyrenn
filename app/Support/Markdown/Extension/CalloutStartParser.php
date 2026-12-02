<?php

namespace App\Support\Markdown\Extension;

use League\CommonMark\Parser\Block\BlockStart;
use League\CommonMark\Parser\Block\BlockStartParserInterface;
use League\CommonMark\Parser\Cursor;
use League\CommonMark\Parser\MarkdownParserStateInterface;

/**
 * Opens a callout on a `:::callout` line -- anything after it is the icon, and
 * a colour's name last its background --
 * a reveal on a `:::reveal` line, where anything after it is what the
 * line says, and a carousel on a `:::carousel` line.
 */
final class CalloutStartParser implements BlockStartParserInterface
{
    public function tryStart(Cursor $cursor, MarkdownParserStateInterface $parserState): ?BlockStart
    {
        if ($cursor->isIndented() || ! preg_match('/^:::(callout|reveal|carousel)\s*(.*)$/u', trim($cursor->getRemainder()), $m)) {
            return BlockStart::none();
        }

        $cursor->advanceToEnd();

        $block = match ($m[1]) {
            'reveal' => new Reveal($m[2] !== '' ? $m[2] : 'Answer'),
            'carousel' => new Carousel,
            default => $this->callout($m[2]),
        };

        return BlockStart::of(new CalloutParser($block))->at($cursor);
    }

    private function callout(string $said): Callout
    {
        $words = preg_split('/\s+/u', trim($said)) ?: [];
        $color = in_array(end($words), Callout::COLORS, true) ? array_pop($words) : null;
        $icon = implode(' ', $words);

        return new Callout($icon !== '' ? $icon : '💡', $color);
    }
}
