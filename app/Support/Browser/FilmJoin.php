<?php

namespace App\Support\Browser;

use App\Jobs\JoinFilms;
use App\Models\Browser\BrowserRun;
use App\Models\Drive\DriveFile;
use App\Models\User;
use App\Support\Drive\MediaRenders;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

/**
 * A demo's films joined into one video in the media editor: an opening card
 * with the suite's name, then each of its checks in order -- a card with the
 * check's name, then its film -- every film fitted whole on one background,
 * whatever its shape (a phone's beside a desktop's). Each check's latest film
 * up to the run it is asked from, so re-filming one check and joining again
 * changes just that part. Made as an ordinary media edit (MediaRenders), kept
 * beside the films, and opened again in the editor like any other.
 *
 * Asked for from a page, prepared on the media queue (JoinFilms): reading how
 * long each film is asks the media service, which a page must not wait on.
 */
final class FilmJoin
{
    /** Each card, in seconds: the opening one, and each check's. */
    public const OPENING = 2.5;

    public const CARD = 1.5;

    /** The shape it is made in, the background the films sit on, its size. */
    public const FRAME = ['aspect' => '16:9', 'fit' => 'contain', 'background' => '#0f172a', 'size' => 720];

    private const KEPT_HOURS = 24;

    /**
     * The films to join, in the suite's order: for each check, its latest
     * film in this run or an earlier one of the suite -- sign-ins left out.
     *
     * @return list<array{title: string, film: string}> the film's Drive ref
     */
    public static function films(BrowserRun $run): array
    {
        $runs = BrowserRun::query()
            ->where('suite_id', $run->suite_id)
            ->where('id', '<=', $run->id)
            ->where('trial', false)
            ->latest('id')
            ->limit(50)
            ->get(['id', 'results']);
        $latest = [];

        foreach ($runs as $one) {
            foreach ($one->results ?? [] as $check) {
                $ref = isset($check['video']['ref_id']) ? (string) $check['video']['ref_id'] : null;

                if ($ref !== null && ! isset($check['sign_in']) && ! isset($latest[$check['id']])) {
                    $latest[$check['id']] = ['title' => (string) $check['title'], 'film' => $ref];
                }
            }
        }

        $order = array_column($run->suite->checks ?? [], 'id');
        $films = array_values(array_filter(array_map(fn (string $id) => $latest[$id] ?? null, $order)));

        // A film of several checks at once (one_film) is joined once
        return array_values(collect($films)->unique('film')->all());
    }

    /**
     * The media edit the films make: cards and films, fitted whole.
     *
     * @param  list<array{title: string, film: string}>  $films
     * @return array<string, mixed> as MediaEdit::rules() takes it
     */
    public static function edit(string $title, array $films): array
    {
        $pieces = [['card' => ['text' => $title], 'from' => 0, 'to' => self::OPENING]];
        $many = count($films) > 1;

        foreach ($films as $at => $one) {
            if ($many) {
                // Numbered in order, unless its title is already ("6. Pay")
                $numbered = preg_match('/^\s*\d+\s*[.):-]/u', $one['title']) === 1;
                $pieces[] = ['card' => ['text' => $numbered ? trim($one['title']) : ($at + 1).'. '.$one['title']], 'from' => 0, 'to' => self::CARD];
            }

            // To its end: the edit cuts each piece to its film's length
            $pieces[] = ['source' => $one['film'], 'from' => 0, 'to' => 3600];
        }

        return ['pieces' => $pieces, 'frame' => self::FRAME];
    }

    /** Asks for the join; answers its id, to follow with state(). */
    public static function ask(BrowserRun $run, User $by): string
    {
        $id = (string) Str::uuid();
        Cache::put(self::key($id), ['by' => $by->id, 'state' => 'preparing'], now()->addHours(self::KEPT_HOURS));
        JoinFilms::dispatch($run->id, $by->id, $id);

        return $id;
    }

    /**
     * Prepares the join and starts its render, from the queue.
     *
     * @throws RuntimeException when there is nothing to join
     */
    public static function prepare(BrowserRun $run, User $by, string $id): void
    {
        try {
            $films = self::films($run);

            if ($films === []) {
                throw new RuntimeException('This run, and those before it, have no films to join.');
            }

            $first = DriveFile::query()->where('ref_id', $films[0]['film'])->firstOrFail();
            $title = trim((string) $run->suite->title) ?: 'Browser checks';
            $render = MediaRenders::start($first, self::edit($title, $films), 'copy', $by, $run->suite->owner(), "{$title} (joined)");
            Cache::put(self::key($id), ['by' => $by->id, 'state' => 'making', 'render' => $render, 'films' => count($films)], now()->addHours(self::KEPT_HOURS));
        } catch (Throwable $problem) {
            Cache::put(self::key($id), ['by' => $by->id, 'state' => 'failed', 'error' => $problem->getMessage()], now()->addHours(self::KEPT_HOURS));

            if (! $problem instanceof RuntimeException) {
                report($problem);
            }
        }
    }

    /**
     * How the join is going, for whoever asked: preparing, then its render as
     * MediaRenders says (making, done with its file, failed); null when it
     * isn't theirs, or gone.
     *
     * @return array<string, mixed>|null
     */
    public static function state(string $id, User $by): ?array
    {
        $join = Cache::get(self::key($id));

        if (! is_array($join) || $join['by'] !== $by->id) {
            return null;
        }

        if (! isset($join['render'])) {
            return ['state' => $join['state'], ...(isset($join['error']) ? ['error' => $join['error']] : [])];
        }

        $render = MediaRenders::of($join['render'], $by) ?? ['state' => 'failed', 'error' => 'Its render is gone.'];

        return [...$render, 'films' => $join['films']];
    }

    private static function key(string $id): string
    {
        return "film-join:{$id}";
    }
}
