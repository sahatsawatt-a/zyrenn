<?php

namespace App\Mcp\Tools;

use App\Models\Design\Design;
use App\Models\Design\DesignFolder;
use App\Models\Owner;
use App\Support\Design\DesignBill;
use App\Support\Design\DesignText;
use App\Support\Design\RobotText;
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
            // A design that moves (#144): its joints, sensors and moves, each
            // as its line is written, and whether its base is bolted down
            ...$this->robot($read['robot'], $lines),
            // What to buy (#151): the system's parts by size, counted
            ...(($bill = DesignBill::of($design->source)) !== [] ? ['bill' => $bill] : []),
            // Joints that move with nothing real to move them (#166): warned of, never refused
            ...(($loose = RobotText::undriven($read)) !== [] ? ['undriven' => $loose] : []),
        ];
    }

    /**
     * @param  array{joints: list<array{line: int, name: string}>, sensors: list<array{line: int, name: string}>, moves: list<array{line: int, name: string}>, base: string}  $robot
     * @param  list<string>  $lines
     * @return array<string, mixed>
     */
    private function robot(array $robot, array $lines): array
    {
        if ($robot['joints'] === [] && $robot['sensors'] === [] && $robot['moves'] === []) {
            return [];
        }

        $each = fn (array $read) => array_map(fn (array $one) => [
            'name' => $one['name'],
            'line' => trim(preg_replace('/^\s*'.preg_quote($one['name'], '/').'\s*:\s*/', '', $lines[$one['line'] - 1] ?? '') ?? ''),
        ], $read);

        return [
            'robot' => [
                'base' => $robot['base'],
                'joints' => $each($robot['joints']),
                'sensors' => $each($robot['sensors']),
                'moves' => $each($robot['moves']),
            ],
        ];
    }
}
