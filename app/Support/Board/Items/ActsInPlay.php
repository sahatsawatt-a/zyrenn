<?php

namespace App\Support\Board\Items;

use App\Support\Board\BoardActions;
use App\Support\Board\BoardItemProblem;
use App\Support\Board\BoardTables;

/**
 * BoardItems: what an item does in a prototype's Play (BoardActions) -- read
 * from a client's spec, then every screen, item, table and column its actions
 * name found once the whole board is known.
 */
trait ActsInPlay
{
    /** A field's or a choice's name: words, digits, spaces, - and _. */
    private const NAME = '/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,39}$/u';

    /**
     * What a spec says of an item in Play: the fields to set and those to
     * take off, and whether its actions are new -- not the ones it had and
     * was sent back with -- so that what they name must be found.
     *
     * @param  array<string, mixed>  $spec
     * @param  array<string, mixed>  $was  the item as it was, if it was there
     * @return array{set: array<string, mixed>, unset: list<string>, new: bool}
     *
     * @throws BoardItemProblem for actions on a frame or a connector
     */
    private static function interactions(array $spec, string $kind, string $id, array $was): array
    {
        $set = [];
        $unset = [];
        $new = false;
        $acts = $kind !== 'frame' && $kind !== self::CONNECTOR;

        if (array_key_exists('link', $spec)) {
            $link = BoardActions::clean($spec['link']);

            if ($link !== null && ! $acts) {
                throw new BoardItemProblem("\"{$id}\" is a {$kind}: only what is on a screen can go somewhere.");
            }

            $link === null ? $unset[] = 'link' : $set['link'] = $link;
            $new = $link !== null && $link !== BoardActions::clean($was['link'] ?? null);
        }

        if (array_key_exists('when', $spec)) {
            $when = BoardActions::when($spec['when']);

            if ($when !== [] && ! $acts) {
                throw new BoardItemProblem("\"{$id}\" is a {$kind}: only what is on a screen has triggers.");
            }

            $when === [] ? $unset[] = 'when' : $set['when'] = $when;
            $new = $new || ($when !== [] && $when !== BoardActions::when($was['when'] ?? null));
        }

        // A row card, repeated in Play for each row of a project table
        if (array_key_exists('repeat', $spec)) {
            $repeat = BoardActions::repeat($spec['repeat']);

            if ($repeat !== null && ! $acts) {
                throw new BoardItemProblem("\"{$id}\" is a {$kind}: only a card on a screen can repeat for each row.");
            }

            $repeat === null ? $unset[] = 'repeat' : $set['repeat'] = $repeat;
            $new = $new || ($repeat !== null && $repeat !== BoardActions::repeat($was['repeat'] ?? null));
        }

        if ($kind === 'frame' && array_key_exists('screen', $spec)) {
            $screen = BoardActions::screen($spec['screen']);

            $screen === [] ? $unset[] = 'screen' : $set['screen'] = $screen;
            $new = $new || ($screen !== [] && $screen !== BoardActions::screen($was['screen'] ?? null));
        }

        if (array_key_exists('fixed', $spec)) {
            in_array($spec['fixed'], self::FIXED, true) ? $set['fixed'] = $spec['fixed'] : $unset[] = 'fixed';
        }

        if (array_key_exists('startsHidden', $spec)) {
            $spec['startsHidden'] === true ? $set['startsHidden'] = true : $unset[] = 'startsHidden';
        }

        foreach (['field', 'choice'] as $name) {
            if (! array_key_exists($name, $spec)) {
                continue;
            }

            $value = is_string($spec[$name]) ? trim($spec[$name]) : '';

            if ($value !== '' && ! preg_match(self::NAME, $value)) {
                throw new BoardItemProblem("\"{$id}\": a {$name} is named in words, digits, spaces, - and _, up to 40 -- not \"{$value}\".");
            }

            $value === '' ? $unset[] = $name : $set[$name] = $value;
        }

        return ['set' => $set, 'unset' => $unset, 'new' => $new];
    }

    /**
     * Every action's screens pointed at their ids, as the canvas keeps them
     * -- one named by its title is found by it -- and every item it shows,
     * hides or flips one on the board. Something just given that names what
     * is not there is a mistake to say; an older action whose screen or item
     * has gone since does without it, and goes when nothing is left of it --
     * as the canvas does when something is deleted (model/links.ts).
     *
     * @param  list<array<string, mixed>>  $items
     * @param  array<string, true>  $acted
     * @return list<array<string, mixed>>
     *
     * @throws BoardItemProblem when one just given names what is not there
     */
    private static function actionsResolved(array $items, array $acted): array
    {
        $screens = [];
        $present = [];

        foreach ($items as $item) {
            $present[(string) $item['id']] = true;

            if ($item['kind'] === 'frame') {
                $screens[(string) $item['id']] = (string) $item['id'];
            }
        }

        foreach ($items as $item) {
            $title = mb_strtolower(trim((string) ($item['text'] ?? '')));

            if ($item['kind'] === 'frame' && $title !== '' && ! isset($screens[$title])) {
                $screens[$title] = (string) $item['id'];
            }
        }

        foreach ($items as $position => $item) {
            $id = (string) $item['id'];
            $rename = function (string $name, string $what) use ($screens, $present, $acted, $id): ?string {
                $found = $what === 'screen'
                    ? ($screens[$name] ?? $screens[mb_strtolower($name)] ?? null)
                    : (isset($present[$name]) ? $name : null);

                if ($found === null && isset($acted[$id])) {
                    throw new BoardItemProblem($what === 'screen'
                        ? "\"{$id}\" goes to \"{$name}\", but no frame (screen) has that id or title. get-board lists the frames."
                        : "\"{$id}\" names \"{$name}\" to show, hide or flip, but no item has that id. get-board lists the items.");
                }

                return $found;
            };

            $items[$position] = self::eachAction($item, fn (array $action) => BoardActions::renamed($action, $rename));
        }

        return $items;
    }

    /**
     * Every table a row card repeats or an action saves to or deletes from,
     * named by its ref_id, as Play reads it -- one named by its title found
     * by it -- and every column it names by its label as the table has it.
     * Something just given that names a table or a column that is not there
     * is a mistake to say; an older one does without it, as with screens.
     *
     * @param  list<array<string, mixed>>  $items
     * @param  array<string, true>  $acted
     * @return list<array<string, mixed>>
     *
     * @throws BoardItemProblem when one just given names what is not there
     */
    private static function tablesResolved(array $items, array $acted, BoardTables $tables): array
    {
        foreach ($items as $position => $item) {
            $id = (string) $item['id'];
            $strict = isset($acted[$id]);

            $table = function (string $name) use ($tables, $strict, $id): ?array {
                $found = $tables->find($name);

                if ($found === null && $strict) {
                    throw new BoardItemProblem("\"{$id}\" uses the table \"{$name}\", but this project has no table with that ref_id or title. list-tables lists them.");
                }

                return $found;
            };
            $column = function (array $table, string $label) use ($strict, $id): ?string {
                $found = BoardTables::column($table, $label);

                if ($found === null && $strict) {
                    throw new BoardItemProblem("\"{$id}\": the table \"{$table['title']}\" has no column \"{$label}\". Its columns are: ".implode(', ', $table['columns']).'.');
                }

                return $found;
            };

            if (is_array($item['repeat'] ?? null)) {
                $repeat = self::repeatResolved($item['repeat'], $table, $column);
                $repeat === null ? $item = array_diff_key($item, ['repeat' => true]) : $item['repeat'] = $repeat;
            }

            $items[$position] = self::eachAction($item, fn (array $action) => self::tableActionResolved($action, $table, $column));
        }

        return $items;
    }

    /**
     * An item with each of its actions -- its tap, its other triggers, a
     * screen's own after so many seconds -- put through $resolve; one that
     * comes back null is taken off, and so are triggers with none left.
     *
     * @param  array<string, mixed>  $item
     * @param  callable(array<string, mixed>): ?array<string, mixed>  $resolve
     * @return array<string, mixed>
     */
    private static function eachAction(array $item, callable $resolve): array
    {
        if (is_array($item['link'] ?? null)) {
            $link = $resolve($item['link']);
            $link === null ? $item = array_diff_key($item, ['link' => true]) : $item['link'] = $link;
        }

        if (is_array($item['when'] ?? null)) {
            $when = array_filter(array_map($resolve, $item['when']));
            $when === [] ? $item = array_diff_key($item, ['when' => true]) : $item['when'] = $when;
        }

        if (is_array($item['screen']['after']['do'] ?? null)) {
            $do = $resolve($item['screen']['after']['do']);
            $do === null ? $item = array_diff_key($item, ['screen' => true]) : $item['screen']['after']['do'] = $do;
        }

        return $item;
    }

    /**
     * A repeat with its table by ref_id and its columns by their labels; a
     * filter or a sort on a column that is gone goes, and the repeat goes
     * with its table.
     *
     * @param  array<string, mixed>  $repeat
     * @param  callable(string): ?array{ref_id: string, title: string, columns: list<string>}  $table
     * @param  callable(array{ref_id: string, title: string, columns: list<string>}, string): ?string  $column
     * @return array<string, mixed>|null
     */
    private static function repeatResolved(array $repeat, callable $table, callable $column): ?array
    {
        $found = $table((string) $repeat['table']);

        if ($found === null) {
            return null;
        }

        $repeat['table'] = $found['ref_id'];

        if (isset($repeat['where'])) {
            $repeat['where'] = array_values(array_filter(array_map(function (array $each) use ($found, $column) {
                $label = $column($found, (string) $each['column']);

                return $label === null ? null : [...$each, 'column' => $label];
            }, $repeat['where'])));

            if ($repeat['where'] === []) {
                unset($repeat['where']);
            }
        }

        if (isset($repeat['sort'])) {
            $label = $column($found, (string) $repeat['sort']['column']);
            $label === null ? $repeat = array_diff_key($repeat, ['sort' => true]) : $repeat['sort']['column'] = $label;
        }

        return $repeat;
    }

    /**
     * An action with every table it saves to or deletes from by ref_id, and
     * every column it saves by its label; a step whose table is gone goes,
     * and a column that is gone is left out of what is saved.
     *
     * @param  array<string, mixed>  $action
     * @param  callable(string): ?array{ref_id: string, title: string, columns: list<string>}  $table
     * @param  callable(array{ref_id: string, title: string, columns: list<string>}, string): ?string  $column
     * @return array<string, mixed>|null
     */
    private static function tableActionResolved(array $action, callable $table, callable $column): ?array
    {
        if (isset($action['save']) || isset($action['remove'])) {
            $key = isset($action['save']) ? 'save' : 'remove';
            $found = $table((string) $action[$key]);

            if ($found === null) {
                return null;
            }

            $action[$key] = $found['ref_id'];

            if (isset($action['values'])) {
                $values = [];

                foreach ($action['values'] as $label => $words) {
                    $kept = $column($found, (string) $label);

                    if ($kept !== null) {
                        $values[$kept] = $words;
                    }
                }

                $values === [] ? $action = array_diff_key($action, ['values' => true]) : $action['values'] = $values;
            }

            return $action;
        }

        if (isset($action['if'])) {
            $then = self::tableActionResolved($action['then'], $table, $column);
            $else = isset($action['else']) ? self::tableActionResolved($action['else'], $table, $column) : null;
            unset($action['else']);

            return $then === null ? null : [...$action, 'then' => $then, ...($else !== null ? ['else' => $else] : [])];
        }

        if (isset($action['all'])) {
            $steps = array_values(array_filter(array_map(fn (array $step) => self::tableActionResolved($step, $table, $column), $action['all'])));

            return $steps === [] ? null : ['all' => $steps];
        }

        return $action;
    }
}
