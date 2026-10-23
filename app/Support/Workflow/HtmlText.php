<?php

namespace App\Support\Workflow;

use DOMDocument;
use DOMElement;
use DOMNode;
use DOMText;

/**
 * A page of HTML as plain words, the way an email's text version reads: its
 * paragraphs, headings, rows and list items on lines of their own, a link
 * followed by its address, and nothing of what is not shown -- the head,
 * styles, scripts, and what is hidden (an email's preheader).
 */
final class HtmlText
{
    /** What starts a line of its own. */
    private const BLOCKS = ['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'table', 'ul', 'ol', 'li', 'blockquote', 'pre', 'section', 'article', 'header', 'footer', 'hr'];

    /** What is never shown. */
    private const UNSHOWN = ['head', 'title', 'style', 'script', 'template', 'noscript'];

    public static function of(string $html): string
    {
        if (trim($html) === '') {
            return '';
        }

        $page = new DOMDocument;
        $was = libxml_use_internal_errors(true);
        $page->loadHTML('<?xml encoding="UTF-8">'.$html, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
        libxml_clear_errors();
        libxml_use_internal_errors($was);

        $text = self::words($page->documentElement ?? $page);

        // Spaces run together; at most one empty line between paragraphs
        $text = (string) preg_replace('/[ \t\x{00A0}]+/u', ' ', $text);
        $text = (string) preg_replace('/ *\n */', "\n", $text);
        $text = (string) preg_replace('/\n{3,}/', "\n\n", $text);

        return trim($text);
    }

    private static function words(DOMNode $node): string
    {
        if ($node instanceof DOMText) {
            return (string) preg_replace('/\s+/u', ' ', $node->wholeText);
        }

        if ($node instanceof DOMElement && self::unshown($node)) {
            return '';
        }

        $inside = '';

        foreach ($node->childNodes as $child) {
            $inside .= self::words($child);
        }

        if (! $node instanceof DOMElement) {
            return $inside;
        }

        $tag = strtolower($node->tagName);

        return match (true) {
            $tag === 'br' => "\n",
            $tag === 'a' => self::link($node, $inside),
            $tag === 'li' => "\n- ".trim($inside)."\n",
            $tag === 'td' || $tag === 'th' => ' '.$inside.' ',
            in_array($tag, ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote'], true) => "\n\n".trim($inside)."\n\n",
            in_array($tag, self::BLOCKS, true) => "\n".$inside."\n",
            default => $inside,
        };
    }

    private static function unshown(DOMElement $node): bool
    {
        return in_array(strtolower($node->tagName), self::UNSHOWN, true)
            || $node->hasAttribute('hidden')
            || preg_match('/display\s*:\s*none/i', $node->getAttribute('style')) === 1;
    }

    /** A link's words, then its address -- unless the words are the address. */
    private static function link(DOMElement $node, string $inside): string
    {
        $href = trim($node->getAttribute('href'));
        $words = trim($inside);

        if ($href === '' || str_starts_with($href, '#') || $words === $href) {
            return $inside;
        }

        return $words === '' ? $href : "{$words} ({$href})";
    }
}
