<?php

namespace App\Support\Workflow;

use App\Events\WorkflowChanged;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Audit\Audit;
use App\Support\Live\Live;
use Illuminate\Support\Facades\DB;

/**
 * A workflow's published versions, and going back to one. Each publish is
 * kept as it was, so a version that turns out badly can be put right at once:
 * an earlier one runs again and the draft is left alone, or an earlier one
 * comes back into the draft to be worked on.
 */
final class Versions
{
    /** How many are listed, the latest first. */
    private const SHOWN = 50;

    /**
     * @return list<array{number: int, at: string|null, by: string|null, steps: int, live: bool}>
     */
    public static function of(Workflow $workflow): array
    {
        return array_values($workflow->versions()
            ->where('kind', WorkflowVersion::PUBLISHED)
            ->with('creator:id,name')
            ->orderByDesc('number')
            ->limit(self::SHOWN)
            ->get()
            ->map(fn (WorkflowVersion $version) => [
                'number' => $version->number,
                'at' => $version->created_at?->toIso8601String(),
                'by' => $version->creator?->name,
                'steps' => count($version->definition['nodes'] ?? []),
                'live' => $version->id === $workflow->published_version_id,
            ])
            ->all());
    }

    public static function find(Workflow $workflow, int $number): ?WorkflowVersion
    {
        return $workflow->versions()
            ->where('kind', WorkflowVersion::PUBLISHED)
            ->where('number', $number)
            ->first();
    }

    /**
     * What stands in the way of a version running today: a connection or a
     * table it used may have gone since.
     *
     * @return list<string>
     */
    public static function problems(Workflow $workflow, WorkflowVersion $version): array
    {
        $definition = Definition::normalize($version->definition);

        return array_column([
            ...Definition::problems($definition),
            ...References::problems($workflow, $definition),
        ], 'message');
    }

    /**
     * That version runs from now on. The draft stays as it is, so it shows as
     * changed since; runs under way finish on the version they started with.
     */
    public static function makeLive(Workflow $workflow, WorkflowVersion $version, User $by, string $how = 'page'): void
    {
        $from = $workflow->publishedVersion?->number;

        // Not a change to the draft, so it neither counts as one nor names an editor
        $workflow->newQuery()->whereKey($workflow->id)->update(['published_version_id' => $version->id]);
        $workflow->setRawAttributes([...$workflow->getAttributes(), 'published_version_id' => $version->id], true);
        $workflow->setRelation('publishedVersion', $version);

        DB::afterCommit(fn () => Live::tell(new WorkflowChanged($workflow, 'published')));
        Audit::record($workflow, 'workflow.version_restored', $by, ['version' => $version->number, 'from' => $from, 'by' => $how]);

        // A switched-on workflow listens with what now runs
        Listeners::rebuild($workflow);
    }

    /**
     * That version's steps become the draft. Nothing changes in what runs
     * until it is published.
     */
    public static function toDraft(Workflow $workflow, WorkflowVersion $version, User $by, string $how = 'page'): void
    {
        $workflow->definition = Definition::normalize($version->definition);
        $workflow->save();
        Audit::record($workflow, 'workflow.version_to_draft', $by, ['version' => $version->number, 'by' => $how]);
    }
}
