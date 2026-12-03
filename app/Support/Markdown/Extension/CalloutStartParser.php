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
 * line says, a carousel on a `:::carousel` line, and a synced block on a
 * `:::synced` line, followed by its ref_id when it is one already.
 */
final class CalloutStartParser implements BlockStartParserInterface
{
    /** A line that opens one. */
    public const OPENS = '/^:::(callout|reveal|carousel|synced)\s*(.*)$/u';

    public function tryStart(Cursor $cursor, MarkdownParserStateInterface $parserState): ?BlockStart
    {
        if ($cursor->isIndented() || ! preg_match(self::OPENS, trim($cursor->getRemainder()), $m)) {
            return BlockStart::none();
        }

        $cursor->advanceToEnd();

        $block = match ($m[1]) {
            'reveal' => new Reveal($m[2] !== '' ? $m[2] : 'Answer'),
            'carousel' => new Carousel,
            'synced' => new Synced(preg_match('/^[a-z0-9]{1,16}$/', trim($m[2])) === 1 ? trim($m[2]) : ''),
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
