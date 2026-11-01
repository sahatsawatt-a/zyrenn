<?php

namespace App\Models\Concerns;

/**
 * Something searched by the text kept of it (plain_text) -- a note's words,
 * a board's labels, a trip's places -- whose search results quote it.
 *
 * @property string|null $plain_text
 */
trait HasSnippet
{
    /**
     * A short piece of its text around the first match of $query, for search results.
     */
    public function snippet(string $query, int $radius = 70): ?string
    {
        $text = preg_replace('/\s+/u', ' ', (string) $this->plain_text);
        $at = mb_stripos($text, $query);

        if ($at === false) {
            return null;
        }

        $start = max(0, $at - $radius);
        $piece = mb_substr($text, $start, mb_strlen($query) + $radius * 2);

        return ($start > 0 ? '…' : '').trim($piece).($start + mb_strlen($piece) < mb_strlen($text) ? '…' : '');
    }
}
