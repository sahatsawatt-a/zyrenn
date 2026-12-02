<?php

namespace App\Support\Workflow\Steps;

use App\Models\Planner\Post;
use App\Models\Project;
use App\Support\Planner\Platforms;
use App\Support\Planner\Publishing;
use Carbon\CarbonInterface;

/**
 * Publish a planned post (#198): on each platform it goes to this time, by
 * that platform's own post step -- its account chosen here, its words and
 * pictures as given -- and how it went kept on the post at once, each
 * platform apart: one failing never stops the others. Instagram and Threads
 * work through a picture before it goes; while they do, it waits for them,
 * holding no worker, and carries on with only those.
 *
 * The step the Planner's own workflow is made around (PlannerWorkflow), and
 * kept there; steps before it can change what it is given, steps after read
 * what it gives out: post, status, posted and failed (platforms), results.
 */
final class PostPublish implements Step
{
    /** Each platform's post step, and what it is told for a post. */
    private const STEPS = [
        'facebook' => [FacebookPost::class, ['with' => DriveSteps::GIVEN]],
        'instagram' => [InstagramPost::class, ['what' => DriveSteps::GIVEN]],
        'threads' => [ThreadsPost::class, ['with' => DriveSteps::GIVEN]],
        'linkedin' => [LinkedInPost::class, ['with' => DriveSteps::GIVEN, 'visibility' => 'PUBLIC']],
    ];

    public const EMPTY = ['post' => null, 'status' => null, 'posted' => [], 'failed' => [], 'results' => []];

    public function run(StepContext $step): StepResult
    {
        $project = $step->owner();

        if (! $project instanceof Project) {
            throw new StepFailed('Only a project\'s workflow publishes its planned posts.');
        }

        $ref = trim($step->text('post'));
        $post = $project->posts()->where('ref_id', $ref)->first()
            ?? throw new StepFailed($ref === '' ? 'Which post? Its ref_id, as trigger.post.ref_id gives it.' : "The project has no post \"{$ref}\": it may have been deleted.");

        // Waiting on some: only those; else every platform it goes to this time
        $waiting = (array) ($step->waited['each'] ?? []);
        $platforms = $step->waited === null ? $this->platforms($step, $post) : array_keys($waiting);
        $still = [];
        $until = null;

        foreach ($platforms as $platform) {
            $result = $this->publishOn($step, $post, $platform, $waiting[$platform] ?? null);

            if ($result?->waits()) {
                $still[$platform] = $result->wait;
                $until = $until === null || ($result->resumeAt !== null && $result->resumeAt->lt($until)) ? $result->resumeAt : $until;
            }
        }

        if ($still !== []) {
            return StepResult::wait('processing', $until instanceof CarbonInterface ? $until : now()->addSeconds(10), ['each' => $still]);
        }

        $post->refresh();
        $results = array_intersect_key($post->results ?? [], array_flip($post->goingTo()));

        return new StepResult([
            'post' => $post->ref_id,
            'status' => $post->status,
            'posted' => array_keys(array_filter($results, fn (array $one) => $one['state'] === Publishing::POSTED)),
            'failed' => array_keys(array_filter($results, fn (array $one) => $one['state'] === Publishing::FAILED)),
            'results' => $results,
        ]);
    }

    /**
     * The platforms it goes to this time: those given, that it goes to.
     *
     * @return list<string>
     */
    private function platforms(StepContext $step, Post $post): array
    {
        $given = $step->template('platforms');
        $given = is_array($given) ? $given : preg_split('/[\s,]+/', (string) $given, -1, PREG_SPLIT_NO_EMPTY);

        return array_values(array_intersect($post->goingTo(), array_map('strval', $given ?: [])));
    }

    /**
     * One platform: posted and kept, failed and kept, or still being worked
     * through (a result that waits).
     *
     * @param  array<string, mixed>|null  $waited
     */
    private function publishOn(StepContext $step, Post $post, string $platform, ?array $waited): ?StepResult
    {
        $label = Platforms::rules()[$platform]['label'];
        [$class, $told] = self::STEPS[$platform];

        if (! filled($step->setting($platform))) {
            Publishing::record($post, $platform, Publishing::FAILED, error: "No {$label} account is chosen for it: choose one in \"{$step->node['label']}\", in the workflow \"{$step->run->workflow->title}\".");

            return null;
        }

        $node = [
            ...$step->node,
            'type' => "{$platform}.post",
            'config' => [
                ...$told,
                'connection' => $step->setting($platform),
                $platform === 'instagram' ? 'caption' : 'text' => (string) $step->setting("{$platform}_text"),
                'given' => (string) $step->setting('files'),
            ],
        ];

        try {
            $result = app($class)->run(new StepContext($step->run, $step->nodeRun, $node, $step->scope, $step->input, $waited));
        } catch (StepFailed $e) {
            Publishing::record($post, $platform, Publishing::FAILED, error: $e->getMessage());

            return null;
        }

        if ($result->waits()) {
            return $result;
        }

        $url = is_array($result->output) ? ($result->output['url'] ?? null) : null;
        Publishing::record($post, $platform, Publishing::POSTED, url: is_string($url) ? $url : null);

        return null;
    }
}
