<?php

namespace App\Support\Workflow\Steps;

use App\Models\Project;
use App\Support\Planner\Platforms;
use App\Support\Planner\Publishing;

/**
 * Record how a planned post went on one platform (#198): posted, with where
 * it is, or failed, with why -- kept on the post, which the Planner shows,
 * and the post is posted or failed once every platform has answered
 * (Publishing). Only a post of the workflow's own project.
 */
final class PostResult implements Step
{
    /** What it gives out before it has a post: each part as nothing. */
    public const EMPTY = ['post' => null, 'platform' => null, 'outcome' => null, 'status' => null];

    public function run(StepContext $step): StepResult
    {
        $project = $step->owner();

        if (! $project instanceof Project) {
            throw new StepFailed('Only a project\'s workflow records how its posts went: posts are planned in a project.');
        }

        $ref = trim($step->text('post'));
        $post = $project->posts()->where('ref_id', $ref)->first()
            ?? throw new StepFailed($ref === '' ? 'Which post? Its ref_id, as trigger.post.ref_id gives it.' : "The project has no post \"{$ref}\": it may have been deleted.");

        $platform = (string) $step->setting('platform');

        if (! in_array($platform, Platforms::keys(), true)) {
            throw new StepFailed('Choose the platform it went to.');
        }

        if (! in_array($platform, $post->goingTo(), true)) {
            throw new StepFailed('"'.($post->title ?: 'The post').'" does not go to '.Platforms::rules()[$platform]['label'].'.');
        }

        $posted = $step->setting('outcome') !== Publishing::FAILED;
        $url = trim($step->text('link'));

        Publishing::record(
            $post,
            $platform,
            $posted ? Publishing::POSTED : Publishing::FAILED,
            url: $posted && preg_match('#^https?://#i', $url) === 1 ? mb_substr($url, 0, 500) : null,
            error: $posted ? null : (trim($step->text('error')) ?: 'It failed, and the workflow did not say why.'),
        );

        return new StepResult([
            'post' => $post->ref_id,
            'platform' => $platform,
            'outcome' => $posted ? Publishing::POSTED : Publishing::FAILED,
            // posted or failed once every platform has answered, publishing till then
            'status' => $post->status,
        ]);
    }

    /** @return array<string, string> */
    public static function platforms(): array
    {
        return array_map(fn (array $rules) => $rules['label'], Platforms::rules());
    }
}
