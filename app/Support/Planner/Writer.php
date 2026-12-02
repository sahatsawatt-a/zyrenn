<?php

namespace App\Support\Planner;

use App\Models\Agent\Agent;
use App\Models\Planner\Post;
use App\Models\User;
use App\Support\Agents\AgentRunner;
use App\Support\Ai\AiFailed;

/**
 * A planned post written over by one of the project's agents (#198), in a
 * version for each platform it goes to -- in that platform's manner and
 * within what it takes -- for a person to read, change and keep: nothing is
 * kept here. The agent is asked for one shape whatever its own instructions,
 * and what comes back is held to the platforms asked for.
 */
final class Writer
{
    /** How each platform is written for, as the agent is told. */
    public const MANNERS = [
        'facebook' => 'friendly and complete; it may end with a question or what to do next',
        'instagram' => 'a caption led by a strong first line, then a few fitting hashtags at the end',
        'threads' => 'short and conversational, like a remark; one hashtag at most',
        'linkedin' => 'plain and professional, a short paragraph or two; three hashtags at most',
    ];

    /** The shape asked for, whatever the agent was made to do otherwise. */
    private const SHAPE = <<<'TEXT'
        Write the post below over again for each platform named, as that platform's own version. Answer with JSON alone, an object with one key for each platform named and the version as its value, e.g. {"facebook": "...", "threads": "..."}.
        - Keep to what the post says: add no offer, date, price, link or claim it does not make.
        - Write in the language the post is written in.
        - Keep each within the letters its platform takes, and write it in that platform's manner, as given.
        TEXT;

    public function __construct(private AgentRunner $runner) {}

    /**
     * @return array{versions: array<string, string>, agent: string}
     *
     * @throws AiFailed when it cannot be asked, or answers in some other shape
     */
    public function write(Agent $agent, Post $post, User $for): array
    {
        $going = $post->goingTo();
        $answer = $this->runner->ask($agent, null, $post->text, more: self::SHAPE."\n\n".self::brief($post, $going), for: $for, changes: false);
        $json = is_array($answer['json']) ? $answer['json'] : [];
        $versions = [];

        foreach ($going as $platform) {
            if (is_string($json[$platform] ?? null) && trim($json[$platform]) !== '') {
                $versions[$platform] = trim($json[$platform]);
            }
        }

        if ($versions === []) {
            throw new AiFailed("{$agent->name} did not answer with a version for each platform. It said: ".mb_strimwidth($answer['text'], 0, 300, '…'));
        }

        return ['versions' => $versions, 'agent' => $agent->name];
    }

    /**
     * The platforms to write for, each with what it takes and its manner.
     *
     * @param  list<string>  $going
     */
    private static function brief(Post $post, array $going): string
    {
        $rules = Platforms::rules();
        $pictures = count($post->pictures ?? []);

        return implode("\n", [
            'The platforms, each with the most letters it takes and its manner:',
            ...array_map(fn (string $platform) => "- {$platform} ({$rules[$platform]['label']}): at most ".number_format($rules[$platform]['most']).' letters; '.self::MANNERS[$platform].'.', $going),
            '',
            $pictures === 0 ? 'It goes without a picture.' : "It goes with {$pictures} ".($pictures === 1 ? 'picture' : 'pictures').': do not describe them.',
        ]);
    }
}
