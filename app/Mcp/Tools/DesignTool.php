<?php

namespace App\Mcp\Tools;

use App\Models\Design\Design;
use App\Models\Design\DesignFolder;
use App\Models\Owner;
use App\Support\Design\DesignText;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Laravel\Mcp\Response;

/**
 * Base for the design tools shared by both MCP servers. Finding, listing and
 * folders are FiledTool's; designs add their text, checked by DesignText
 * before it is kept, as the design page reads it.
 *
 * @extends FiledTool<DesignFolder, Design>
 */
abstract class DesignTool extends FiledTool
{
    protected function noun(): string
    {
        return 'design';
    }

    /**
     * @return HasMany<DesignFolder, covariant Model&Owner>
     */
    protected function folders(Owner $owner): HasMany
    {
        return $owner->designFolders();
    }

    /**
     * @return HasMany<Design, covariant Model&Owner>
     */
    protected function things(Owner $owner): HasMany
    {
        return $owner->designs();
    }

    protected function searchIn(): array
    {
        return ['title' => 'title', 'source' => 'parts'];
    }

    /**
     * @param  Design  $thing
     */
    protected function details(Model $thing): array
    {
        return ['parts' => $thing->partCount()];
    }

    /**
     * What is wrong with a design's text, as an error naming each line; null
     * when nothing is.
     */
    protected function problems(string $source): ?Response
    {
        $problems = DesignText::read($source)['problems'];

        if ($problems === []) {
            return null;
        }

        return Response::error("Nothing was kept. The design's text has problems:\n".implode("\n", array_map(
            fn (array $problem) => "line {$problem['line']}: {$problem['message']}",
            $problems,
        )));
    }

    /**
     * The design as an agent reads it: its sizes (with a slider's range) and
     * its parts by name, each as the line it is written in.
     *
     * @return array<string, mixed>
     */
    protected function outline(Design $design): array
    {
        $read = DesignText::read($design->source);
        $lines = explode("\n", $design->source);

        return [
            'sizes' => array_map(fn (array $size) => array_filter([
                'name' => $size['name'],
                'value' => $size['value'],
                'from' => $size['from'],
                'to' => $size['to'],
            ], fn ($value) => $value !== null), $read['sizes']),
            'parts' => array_map(fn (array $part) => [
                'name' => $part['name'],
                'hole' => $part['hole'],
                'shape' => $part['shape'],
                'line' => trim(preg_replace('/^\s*'.preg_quote($part['name'], '/').'\s*:\s*/', '', $lines[$part['line'] - 1] ?? '') ?? ''),
            ], $read['parts']),
        ];
    }
}
