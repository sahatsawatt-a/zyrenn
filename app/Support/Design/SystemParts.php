<?php

namespace App\Support\Design;

use App\Models\Apps\ProjectType;
use App\Models\AppSetting;
use App\Models\Design\Design;
use App\Models\Design\PartArt;
use App\Models\Design\PartData;
use App\Models\Project;
use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * The system's own parts as its admins have changed them (#107): the 3D
 * designs kept with the code (features/designs/system/*.design), each
 * breadboard part's 3D model (features/circuits/models.ts) and its drawing
 * (features/circuits/parts.ts). What is changed is kept here and stands in
 * for what is kept with the code, for everyone; what is not, is as built.
 *
 * A design is a Design like any other, in the "Parts store" project, so it
 * is changed in the designs builder, by hand or as its text -- its
 * system_name says which it stands in for. A drawing is its SVG (PartArt).
 */
final class SystemParts
{
    /** The app setting that keeps which project holds the designs. */
    public const PROJECT = 'parts-store.project';

    /** What a design stands in for: one of the system's designs, or a part's model. */
    public const NAME = '/^(system|model):[a-z0-9_]{1,60}$/';

    private const CACHED = 'system-parts';

    /**
     * Where the designs are kept, made the first time it is needed, with the
     * admin opening one in it as an editor: admins come and go, the project
     * stays.
     */
    public static function project(User $admin): Project
    {
        return DB::transaction(function () use ($admin) {
            $kept = AppSetting::read(self::PROJECT);
            $project = is_int($kept) ? Project::query()->find($kept) : null;

            if (! $project) {
                $type = ProjectType::query()->where('key', 'hardware')->exists() ? 'hardware' : ProjectType::GENERAL;
                $project = Project::start($admin, 'Parts store', $type);
                AppSetting::write(self::PROJECT, $project->id);
            } elseif (! $project->members()->whereKey($admin->id)->exists()) {
                $project->members()->attach($admin, ['role' => Project::EDITOR]);
            }

            return $project;
        });
    }

    /**
     * The design that stands in for one of the system's, made from what it
     * is now (sent by the store page, which has it) the first time.
     */
    public static function design(User $admin, string $name, string $title, string $source): Design
    {
        // In the project either way, to change it there
        $project = self::project($admin);
        $found = Design::query()->where('system_name', $name)->first();

        if ($found) {
            return $found;
        }

        $design = (new Design)->ownedBy($project, $admin);
        $design->title = $title;
        $design->source = $source;
        $design->system_name = $name;
        $design->save();

        return $design;
    }

    /**
     * A part's design, changed in place on the Parts page: the design that
     * stands in for it -- made the first time, in the project -- given the
     * text written.
     */
    public static function keepModel(User $admin, string $name, string $title, string $source): Design
    {
        $design = self::design($admin, $name, $title, $source);

        if ($design->source !== $source) {
            $design->source = $source;
            $design->updated_by = $admin->id;
            $design->save();
        }

        self::forget();

        return $design;
    }

    /**
     * Everything changed, for a page to draw with: each design by the name
     * it stands in for, each drawing by its part, and what each part is
     * (its record's fields) by its part.
     *
     * @return array{version: string, designs: array<string, array{title: string, source: string, revision: int}>, art: array<string, string>, data: array<string, array<string, mixed>>}
     */
    public static function served(): array
    {
        return Cache::rememberForever(self::CACHED, function () {
            $designs = Design::query()->whereNotNull('system_name')->orderBy('system_name')->get(['system_name', 'title', 'source', 'revision', 'updated_at']);
            $art = PartArt::query()->orderBy('symbol')->get(['symbol', 'svg', 'updated_at']);
            $data = PartData::query()->orderBy('part')->get(['part', 'data', 'updated_at']);

            return [
                // Moves on with every change, so a page knows to fetch them
                // again; none at all while nothing is changed
                'version' => $designs->isEmpty() && $art->isEmpty() && $data->isEmpty() ? '' : substr(sha1($designs->toBase()->map(fn (Design $design) => $design->system_name.$design->revision.$design->updated_at)
                    ->merge($art->map(fn (PartArt $one) => $one->symbol.$one->updated_at))
                    ->merge($data->map(fn (PartData $one) => 'data:'.$one->part.$one->updated_at))
                    ->implode('|')), 0, 12),
                'designs' => $designs->mapWithKeys(fn (Design $design) => [$design->system_name => [
                    'title' => $design->title,
                    'source' => $design->source,
                    'revision' => $design->revision,
                ]])->all(),
                'art' => $art->pluck('svg', 'symbol')->all(),
                'data' => $data->mapWithKeys(fn (PartData $one) => [$one->part => $one->data])->all(),
            ];
        });
    }

    /** Which of them a page has: what it compares against to fetch them again. */
    public static function version(): string
    {
        return self::served()['version'];
    }

    public static function forget(): void
    {
        Cache::forget(self::CACHED);
    }

    /**
     * Whether an SVG may be drawn for everyone: a picture and nothing that
     * runs or reaches out -- no script, no handlers, no links off it.
     */
    public static function safeSvg(string $svg): bool
    {
        $text = trim($svg);

        return str_starts_with($text, '<svg')
            && str_ends_with($text, '</svg>')
            && ! preg_match('/<\s*(script|foreignObject|iframe|object|embed)\b|\bon[a-z]+\s*=|javascript:|(href|src)\s*=\s*["\']?\s*(https?:|\/\/)/i', $text);
    }
}
