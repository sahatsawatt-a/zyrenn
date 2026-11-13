<?php

namespace App\Support\Workflow;

use App\Models\AppSetting;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;

/**
 * A run's limits (#161): the most steps it may begin, how many minutes it
 * may go on from when it began (waits included), how much a step may give
 * out, how deep runs it sets off may go, how many tokens its AI steps
 * may use (#162), and how many of its steps may go at once (#163: one more
 * that is ready waits its turn, Engine::settle). A workflow sets its own
 * (settings.limits), up to the most an admin allows everyone -- itself never
 * past the ceilings here. One that sets none runs as every run always has:
 * 1000 steps, no time limit, 256 KB a step, 5 deep. An admin lowering the
 * most lowers every workflow's that is above it.
 *
 * @phpstan-type Limits array{steps: int, minutes: int|null, kb: int, depth: int, tokens: int|null, at_once: int|null}
 */
final class RunLimits
{
    /** What a workflow that sets none is given: what every run had before. */
    public const DEFAULT = ['steps' => Engine::MAX_STEPS, 'minutes' => null, 'kb' => Engine::MAX_OUTPUT_BYTES / 1024, 'depth' => Engine::MAX_DEPTH, 'tokens' => null, 'at_once' => null];

    /** The most anyone may set, until an admin says otherwise; minutes null: as long as it likes. */
    public const MOST = ['steps' => 5000, 'minutes' => null, 'kb' => 256, 'depth' => 5, 'tokens' => null, 'at_once' => null];

    /** What not even an admin may allow: a step's output is kept in the database, runs are kept a while. */
    public const CEILING = ['steps' => 20000, 'minutes' => 7 * 24 * 60, 'kb' => 2048, 'depth' => 10, 'tokens' => 100_000_000, 'at_once' => 100];

    /** The least anything may be set to. */
    public const FLOOR = ['steps' => 1, 'minutes' => 1, 'kb' => 1, 'depth' => 0, 'tokens' => 1, 'at_once' => 1];

    public const KINDS = ['steps', 'minutes', 'kb', 'depth', 'tokens', 'at_once'];

    /** Those that may be none at all: as long as a run likes, as many tokens and steps at once as it likes. */
    public const UNLIMITED = ['minutes', 'tokens', 'at_once'];

    /** The steps that ask a model, whose output says what they used (output.tokens). */
    public const AI_STEPS = ['ai.chat', 'ai.agent'];

    private const KEY = 'workflows.limits';

    /**
     * The most anyone's workflows may set, as an admin set it.
     *
     * @return array{steps: int, minutes: int|null, kb: int, depth: int, tokens: int|null, at_once: int|null}
     */
    public static function most(): array
    {
        $set = (array) AppSetting::read(self::KEY, []);
        $most = [];

        foreach (self::KINDS as $kind) {
            $given = array_key_exists($kind, $set) ? $set[$kind] : self::MOST[$kind];
            $most[$kind] = $given === null && in_array($kind, self::UNLIMITED, true) ? null : self::within((int) $given, $kind);
        }

        /** @var array{steps: int, minutes: int|null, kb: int, depth: int, tokens: int|null, at_once: int|null} $most */
        return $most;
    }

    /** @param  array<string, mixed>  $most */
    public static function setMost(array $most): void
    {
        $kept = [];

        foreach (self::KINDS as $kind) {
            $given = $most[$kind] ?? null;
            $kept[$kind] = $given === null || $given === '' ? (in_array($kind, self::UNLIMITED, true) ? null : self::MOST[$kind]) : self::within((int) $given, $kind);
        }

        AppSetting::write(self::KEY, $kept);
    }

    /**
     * A workflow's own limits as kept in its definition: only whole numbers
     * within the floor and ceiling; what isn't set is left out.
     *
     * @return array<string, int>
     */
    public static function own(mixed $given): array
    {
        $own = [];

        foreach (self::KINDS as $kind) {
            $value = is_array($given) ? ($given[$kind] ?? null) : null;

            if (is_numeric($value)) {
                $own[$kind] = self::within((int) $value, $kind);
            }
        }

        return $own;
    }

    /**
     * What a run of this definition is given: its own, or the default, never
     * past the most allowed now.
     *
     * @param  array<string, mixed>  $definition
     * @return array{steps: int, minutes: int|null, kb: int, depth: int, tokens: int|null, at_once: int|null}
     */
    public static function of(array $definition): array
    {
        $own = self::own($definition['settings']['limits'] ?? null);
        $most = self::most();
        $limits = [];

        foreach (self::KINDS as $kind) {
            $wanted = $own[$kind] ?? self::DEFAULT[$kind];
            $limits[$kind] = match (true) {
                $most[$kind] === null => $wanted,
                $wanted === null => $most[$kind],
                default => min($wanted, $most[$kind]),
            };
        }

        /** @var array{steps: int, minutes: int|null, kb: int, depth: int, tokens: int|null, at_once: int|null} $limits */
        return $limits;
    }

    /**
     * A run's own: by its version's definition.
     *
     * @return array{steps: int, minutes: int|null, kb: int, depth: int, tokens: int|null, at_once: int|null}
     */
    public static function ofRun(WorkflowRun $run): array
    {
        return self::of((array) ($run->version->definition ?? []));
    }

    /**
     * The tokens a run's AI steps used, as their hosts told them: together,
     * and how many of those steps told nothing. Null for a run with no AI
     * step done.
     *
     * @return array{input: int, output: int, total: int, steps: int, unreported: int}|null
     */
    public static function tokensUsed(WorkflowRun $run): ?array
    {
        $outputs = $run->steps()
            ->whereIn('node_type', self::AI_STEPS)
            ->where('status', NodeStatus::Succeeded->value)
            ->get(['id', 'output'])
            ->map(fn (WorkflowNodeRun $step) => $step->output);

        if ($outputs->isEmpty()) {
            return null;
        }

        $used = ['input' => 0, 'output' => 0, 'total' => 0, 'steps' => $outputs->count(), 'unreported' => 0];

        foreach ($outputs as $output) {
            // As the step kept it (Usage): what was read and what was written
            $tokens = is_array($output) && is_array($output['tokens'] ?? null) ? $output['tokens'] : null;

            if ($tokens === null || ! is_numeric($tokens['input'] ?? null) || ! is_numeric($tokens['output'] ?? null)) {
                $used['unreported']++;

                continue;
            }

            $used['input'] += (int) $tokens['input'];
            $used['output'] += (int) $tokens['output'];
        }

        $used['total'] = $used['input'] + $used['output'];

        return $used;
    }

    /**
     * For the editor: the default and the most of each, so it can say what
     * leaving one empty means and how high one may go.
     *
     * @return array{default: array<string, int|null>, most: array<string, int|null>, floor: array<string, int>}
     */
    public static function shown(): array
    {
        return ['default' => self::DEFAULT, 'most' => self::most(), 'floor' => self::FLOOR];
    }

    private static function within(int $value, string $kind): int
    {
        return max(self::FLOOR[$kind], min(self::CEILING[$kind], $value));
    }
}
