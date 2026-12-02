<?php

namespace App\Support\Planner;

use App\Models\Planner\Post;
use App\Support\Workflow\Inbound\DriveWatch;
use App\Support\Workflow\Ingest;
use App\Support\Workflow\Listeners;
use Illuminate\Support\Carbon;

/**
 * A planned post handed to its project's workflows (#198): each that starts
 * with "A planned post is due" is given it -- its words for each platform,
 * its pictures -- and says how it went on each platform with "Record how a
 * post went" (Steps\PostResult). Once every platform has answered, the post
 * is posted, or failed where one wasn't, and can be tried again there.
 *
 * Its time come round (planner:due), Publish now and Try again all start it
 * here; a platform already posted on is never posted on again.
 */
final class Publishing
{
    /** Why it was handed over, as the trigger gives it out. */
    public const DUE = 'due';

    public const NOW = 'now';

    public const AGAIN = 'again';

    /** Each platform's outcome. */
    public const GOING = 'going';

    public const POSTED = 'posted';

    public const FAILED = 'failed';

    /** How long a platform may go unanswered before it counts as failed. */
    public const ANSWER_MINUTES = 60;

    public const NOBODY = 'The project has no workflow to publish it: open the Planner, which makes one.';

    public const UNANSWERED = 'No word came back from the workflow within an hour: see its runs.';

    /**
     * Every scheduled post whose time has come, handed over once: claimed
     * first, so two sweeps at once never publish one twice.
     *
     * @return int how many were handed over
     */
    public static function due(): int
    {
        $count = 0;

        Post::with('project')->where('status', Post::SCHEDULED)->where('at', '<=', now())->orderBy('at')->each(function (Post $post) use (&$count) {
            $claimed = Post::whereKey($post->id)->where('status', Post::SCHEDULED)->update(['status' => Post::PUBLISHING]);

            if ($claimed === 1) {
                self::start($post, self::DUE);
                $count++;
            }
        });

        return $count;
    }

    /**
     * Hand it over, for the platforms it goes to and is not on yet.
     *
     * @return int how many workflows were started
     */
    public static function start(Post $post, string $why): int
    {
        $going = $post->goingTo();
        $platforms = array_values(array_filter($going, fn (string $platform) => ($post->results[$platform]['state'] ?? null) !== self::POSTED));
        $now = now()->toIso8601String();
        // What it went to and no longer does is forgotten
        $results = array_intersect_key($post->results ?? [], array_flip($going));

        foreach ($platforms as $platform) {
            $results[$platform] = ['state' => self::GOING, 'at' => $now];
        }

        $post->forceFill(['status' => Post::PUBLISHING, 'results' => $results])->save();

        $started = Ingest::fire(
            "post:{$post->ref_id}",
            "{$why}:{$post->ref_id}:".microtime(true),
            self::envelope($post, $platforms, $why),
            Listeners::for('post', DriveWatch::key($post->project)),
        );

        if ($started === 0) {
            $workflow = PlannerWorkflow::of($post->project);
            $why = $workflow === null ? self::NOBODY : "Its workflow \"{$workflow->title}\" is switched off: switch it on in the project's Workflows.";

            foreach ($platforms as $platform) {
                self::record($post, $platform, self::FAILED, error: $why);
            }
        }

        return $started;
    }

    /**
     * How it went on one platform, as a workflow says; the post settles once
     * none is still to answer.
     */
    public static function record(Post $post, string $platform, string $state, ?string $url = null, ?string $error = null): void
    {
        $results = $post->results ?? [];
        $results[$platform] = [
            'state' => $state,
            ...$url === null || $url === '' ? [] : ['url' => $url],
            ...$error === null || $error === '' ? [] : ['error' => mb_substr($error, 0, 500)],
            'at' => now()->toIso8601String(),
        ];
        $post->results = $results;
        self::settle($post);
        $post->save();
    }

    /**
     * Posts handed over that some platform never answered for: each counted
     * as failed there, so the post can be tried again.
     *
     * @return int how many were given up on
     */
    public static function giveUp(?Carbon $now = null): int
    {
        $before = ($now ?? now())->copy()->subMinutes(self::ANSWER_MINUTES);
        $count = 0;

        Post::where('status', Post::PUBLISHING)->where('updated_at', '<', $before)->each(function (Post $post) use (&$count) {
            $results = $post->results ?? [];

            foreach ($results as $platform => $result) {
                if ($result['state'] === self::GOING) {
                    $results[$platform] = ['state' => self::FAILED, 'error' => self::UNANSWERED, 'at' => now()->toIso8601String()];
                }
            }

            $post->results = $results;
            self::settle($post);
            $post->save();
            $count++;
        });

        return $count;
    }

    /** Posted once every platform it goes to is; failed once none is still to answer and one wasn't. */
    private static function settle(Post $post): void
    {
        $states = array_map(fn (string $platform) => $post->results[$platform]['state'] ?? self::GOING, $post->goingTo());

        if (in_array(self::GOING, $states, true)) {
            return;
        }

        $post->status = in_array(self::FAILED, $states, true) ? Post::FAILED : Post::POSTED;
    }

    /**
     * What "A planned post is due" gives out.
     *
     * @param  list<string>  $platforms
     * @return array<string, mixed>
     */
    public static function envelope(Post $post, array $platforms, string $why): array
    {
        $versions = $post->versionsOf();
        $files = array_values(array_filter(array_map(
            fn (array $picture) => preg_match('#^/drive/files/([A-Za-z0-9]+)$#', $picture['src'], $found) === 1 ? $found[1] : null,
            $post->pictures ?? [],
        )));

        return [
            'why' => $why,
            'post' => [
                'ref_id' => $post->ref_id,
                'title' => $post->title,
                'text' => $post->text,
                'at' => $post->at?->toIso8601String(),
                'url' => route('projects.planner.index', $post->project).'?post='.$post->ref_id,
            ],
            'platforms' => $platforms,
            'files' => $files,
            ...array_map(fn (string $platform) => [
                'go' => in_array($platform, $platforms, true),
                'text' => Platforms::words($post->text, $versions[$platform]),
            ], array_combine(Platforms::keys(), Platforms::keys())),
        ];
    }
}
