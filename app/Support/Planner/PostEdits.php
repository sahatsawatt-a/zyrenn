<?php

namespace App\Support\Planner;

use App\Models\Planner\Post;
use App\Models\Project;
use App\Models\User;
use Illuminate\Validation\ValidationException;

/**
 * A planned post changed and moved along, the same from the Planner page and
 * from the MCP tools (#198): only what was sent changes; one approved or
 * scheduled is a draft again once what it says changes; it is approved or
 * scheduled only when every platform it goes to takes it, and scheduled only
 * for a time to come; once it is going out, or out, it stays as it went.
 */
final class PostEdits
{
    /** Pictures a post may hold, as Instagram's carousel does. */
    /** The most a post holds: as many as the platform that takes most (platforms.json `pictures`). */
    public const MOST_PICTURES = 20;

    /** Where a picture is: the project's Drive, which a platform's post step takes from. */
    public const PICTURE = '#^/drive/files/[A-Za-z0-9]+$#';

    /** What a person may move it to: the rest is publishing's. */
    public const MOVES = [Post::DRAFT, Post::APPROVED, Post::SCHEDULED];

    /**
     * What a change may hold.
     *
     * @return array<string, list<string>>
     */
    public static function rules(): array
    {
        return [
            'title' => ['sometimes', 'string', 'max:200'],
            'text' => ['sometimes', 'nullable', 'string', 'max:70000'],
            'pictures' => ['sometimes', 'array', 'max:'.self::MOST_PICTURES],
            'pictures.*.src' => ['required', 'string', 'max:2048', 'regex:'.self::PICTURE],
            'pictures.*.name' => ['nullable', 'string', 'max:255'],
            'versions' => ['sometimes', 'array'],
            'versions.*.on' => ['sometimes', 'boolean'],
            'versions.*.text' => ['sometimes', 'nullable', 'string', 'max:70000'],
            'at' => ['sometimes', 'nullable', 'date'],
        ];
    }

    /** A new draft, at a time asked for (else tomorrow at ten), going to Facebook and Instagram. */
    public static function make(Project $project, ?User $by, mixed $at = null, string $title = ''): Post
    {
        $post = $project->posts()->make([
            'title' => $title,
            'at' => $at ?? now()->addDay()->setTime(10, 0),
            'versions' => Platforms::versions(['facebook' => ['on' => true], 'instagram' => ['on' => true]]),
            'pictures' => [],
        ]);
        $post->created_by = $post->updated_by = $by?->id;
        $post->save();

        return $post;
    }

    /**
     * Its words, pictures, versions or time, as validated by rules(); saved.
     *
     * @param  array<string, mixed>  $changes
     *
     * @throws ValidationException once it is going out, or out
     */
    public static function apply(Post $post, array $changes, ?User $by): void
    {
        if (in_array($post->status, Post::OUT, true)) {
            throw ValidationException::withMessages(['post' => $post->status === Post::POSTED
                ? 'It has gone out: what it said is kept as it went.'
                : 'It is going out now: wait until each platform has answered.']);
        }

        $before = [$post->text, $post->pictures, $post->versionsOf()];

        if (array_key_exists('text', $changes)) {
            $post->text = (string) $changes['text'];
        }

        if (array_key_exists('title', $changes)) {
            $post->title = (string) $changes['title'];
        }

        if (array_key_exists('pictures', $changes)) {
            $post->pictures = array_map(fn (array $one) => ['src' => (string) $one['src'], 'name' => (string) ($one['name'] ?? '')], array_values((array) $changes['pictures']));
        }

        // Only what was sent changes: a switch, or one platform's words
        if (array_key_exists('versions', $changes)) {
            $versions = $post->versionsOf();

            foreach ((array) $changes['versions'] as $platform => $one) {
                if (! isset($versions[$platform]) || ! is_array($one)) {
                    continue;
                }

                if (array_key_exists('on', $one)) {
                    $versions[$platform]['on'] = (bool) $one['on'];
                }

                if (array_key_exists('text', $one)) {
                    $versions[$platform]['text'] = (string) ($one['text'] ?? '');
                }
            }

            $post->versions = $versions;
        }

        if (array_key_exists('at', $changes)) {
            $post->at = $changes['at'];
        }

        // Said differently since someone said yes: to be said yes to again
        if (in_array($post->status, [Post::APPROVED, Post::SCHEDULED, Post::FAILED], true) && $before !== [$post->text, $post->pictures, $post->versionsOf()]) {
            $post->status = Post::DRAFT;
        }

        $post->updated_by = $by?->id;
        $post->save();
    }

    /**
     * Moved along -- approved, scheduled, or back to a draft -- and saved.
     *
     * @throws ValidationException when it can't be
     */
    public static function move(Post $post, string $to, ?User $by): void
    {
        if (in_array($post->status, Post::OUT, true)) {
            throw ValidationException::withMessages(['status' => $post->status === Post::POSTED ? 'It has gone out already.' : 'It is going out now.']);
        }

        if ($to !== Post::DRAFT && ! $post->ready()) {
            throw ValidationException::withMessages(['status' => $post->goingTo() === []
                ? 'It goes to no platform yet: turn one on.'
                : 'Mend what each platform\'s tab says first.']);
        }

        if ($to === Post::SCHEDULED && ! in_array($post->status, [Post::APPROVED, Post::SCHEDULED], true)) {
            throw ValidationException::withMessages(['status' => 'Approve it first: it is scheduled once someone has said yes to it.']);
        }

        if ($to === Post::SCHEDULED && ($post->at === null || $post->at->isPast())) {
            throw ValidationException::withMessages(['status' => 'Its time has passed: choose when it goes, or publish it now.']);
        }

        $post->status = $to;
        $post->updated_by = $by?->id;
        $post->save();
    }
}
