<?php

namespace App\Support\Board;

use App\Models\Board\Board;
use Illuminate\Support\Facades\Log;

/**
 * A board's safety net (#66): a save that takes a lot away at once -- many
 * of its items, a frame, or every animation it had -- keeps the board as it
 * was as a version first, and says so in the log. Someone may mean it; a
 * page on an older build, or a client that sent only part of the board,
 * takes things away the same way, and this is where they can be had back.
 */
final class BoardVersions
{
    /** At least this many items gone at once is a lot, however big the board. */
    public const MANY = 10;

    /**
     * What a save takes away that is worth keeping the board for, said in
     * words -- "12 items went, and the frame "Pricing"" -- or null when it
     * takes nothing much.
     *
     * @param  array<string, mixed>|null  $before
     * @param  array<string, mixed>|null  $after
     */
    public static function losses(?array $before, ?array $after): ?string
    {
        $was = self::items($before);
        $now = self::items($after);
        $gone = array_diff_key($was, $now);
        $said = [];

        // Many: ten, or half of a board of four or more
        if (count($gone) >= self::MANY || (count($was) >= 4 && count($gone) * 2 >= count($was))) {
            $said[] = count($gone).' of '.count($was).' items went';
        }

        $frames = array_filter($gone, fn (array $item) => ($item['kind'] ?? null) === 'frame');

        if ($frames !== []) {
            $named = array_map(fn (array $frame) => '"'.trim((string) ($frame['text'] ?? '')).'"', $frames);
            $said[] = (count($frames) === 1 ? 'the frame ' : 'the frames ').implode(', ', $named);
        }

        if (self::animated($was) && ! self::animated($now)) {
            $said[] = 'every animation';
        }

        return $said === [] ? null : ucfirst(implode(', and ', $said));
    }

    /**
     * Before a save that takes a lot away, the board as it was is kept as
     * a version, and the log says what went. Called as the board is saved,
     * however it is saved.
     */
    public static function keepIfMuchGoes(Board $board): void
    {
        if (! $board->exists || $board->restoring || ! $board->isDirty('content')) {
            return;
        }

        $before = $board->getOriginal('content');
        $reason = self::losses(is_array($before) ? $before : null, $board->content);

        if ($reason === null) {
            return;
        }

        $board->keep(is_array($before) ? $before : null, (string) $board->getOriginal('title'), $reason);
        Log::warning('A board lost a lot at once; the board as it was is kept as a version.', [
            'board' => $board->ref_id,
            'lost' => $reason,
        ]);
    }

    /**
     * The board's items by id.
     *
     * @param  array<string, mixed>|null  $content
     * @return array<string, array<string, mixed>>
     */
    private static function items(?array $content): array
    {
        $items = [];

        foreach ((array) ($content['items'] ?? []) as $item) {
            if (is_array($item) && is_string($item['id'] ?? null)) {
                $items[$item['id']] = $item;
            }
        }

        return $items;
    }

    /**
     * Whether any of its frames animates what is on it.
     *
     * @param  array<string, array<string, mixed>>  $items
     */
    private static function animated(array $items): bool
    {
        foreach ($items as $item) {
            if (($item['kind'] ?? null) === 'frame' && ! empty($item['build'])) {
                return true;
            }
        }

        return false;
    }
}
