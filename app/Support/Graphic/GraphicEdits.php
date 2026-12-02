<?php

namespace App\Support\Graphic;

use App\Models\Graphic\Graphic;
use App\Models\Owner;
use App\Support\Drive\PhotoLayers;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * A graphic's pages made and changed a part at a time, as MCP asks: pages by
 * number or id, layers by id (GraphicLayers). What comes of it is held to the
 * same rules as a save from the design editor (GraphicPages), and either all
 * of it is made or none.
 */
final class GraphicEdits
{
    private GraphicLayers $layers;

    /**
     * @param  array{width: int, height: int}  $size
     */
    public function __construct(Owner $owner, private array $size)
    {
        $this->layers = new GraphicLayers($owner);
    }

    /**
     * New pages from what they are given: a background, and layers from the
     * back to the front.
     *
     * @param  list<array<string, mixed>>  $given
     * @return list<array<string, mixed>>
     */
    public function pages(array $given): array
    {
        return $this->checked(array_map($this->page(...), $given));
    }

    /**
     * The graphic's pages with the changes made, and the ids of the layers
     * and pages that are new.
     *
     * @param  array<string, list<mixed>>  $changes  add_pages, update_pages, delete_pages, add_layers, update_layers, delete_layers
     * @return array{pages: list<array<string, mixed>>, new_pages: list<string>, new_layers: list<string>}
     */
    public function apply(Graphic $graphic, array $changes): array
    {
        $pages = collect($graphic->pages)->keyBy('id')->all();
        // Numbers are as the pages were before this call
        $ids = array_map(strval(...), array_keys($pages));
        $newPages = $newLayers = [];

        foreach ($changes['update_layers'] ?? [] as $given) {
            [$page, $at] = $this->layerAt($pages, (string) ($given['id'] ?? ''));
            $layer = $this->layers->change($pages[$page]['layers']['items'][$at], $given);
            array_splice($pages[$page]['layers']['items'], $at, 1, [$layer]);

            if (isset($given['position'])) {
                array_splice($pages[$page]['layers']['items'], $at, 1);
                array_splice($pages[$page]['layers']['items'], (int) $given['position'] - 1, 0, [$layer]);
            }
        }

        foreach ($changes['delete_layers'] ?? [] as $id) {
            [$page, $at] = $this->layerAt($pages, (string) $id);
            array_splice($pages[$page]['layers']['items'], $at, 1);
        }

        foreach ($changes['add_layers'] ?? [] as $given) {
            $page = $this->pageAt($ids, $given['page'] ?? 1);
            $layer = $this->layers->make($given, $this->size);
            $newLayers[] = $layer['id'];
            array_splice($pages[$page]['layers']['items'], isset($given['position']) ? (int) $given['position'] - 1 : count($pages[$page]['layers']['items']), 0, [$layer]);
        }

        $order = $ids;

        foreach ($changes['update_pages'] ?? [] as $given) {
            $page = $this->pageAt($ids, $given['page'] ?? null);

            if (isset($given['background'])) {
                $pages[$page]['background'] = $this->background($given['background'], $pages[$page]['background']);
            }

            if (isset($given['position'])) {
                $order = array_values(array_diff($order, [$page]));
                array_splice($order, (int) $given['position'] - 1, 0, [$page]);
            }
        }

        $order = array_values(array_diff($order, array_map(fn ($page) => $this->pageAt($ids, $page), $changes['delete_pages'] ?? [])));

        foreach ($changes['add_pages'] ?? [] as $given) {
            $page = isset($given['copy_of'])
                ? $this->copied($pages[$this->pageAt($ids, $given['copy_of'])], $given)
                : $this->page($given);
            $pages[$page['id']] = $page;
            $newPages[] = $page['id'];
            array_splice($order, isset($given['position']) ? (int) $given['position'] - 1 : count($order), 0, [$page['id']]);
        }

        if ($order === []) {
            $this->refuse('A design keeps at least one page.');
        }

        return [
            'pages' => $this->checked(array_map(fn (string $id) => $pages[$id], $order)),
            'new_pages' => $newPages,
            'new_layers' => $newLayers,
        ];
    }

    /**
     * A page as it is told of; in short, only what it holds.
     *
     * @param  array<string, mixed>  $page
     * @return array<string, mixed>
     */
    public function told(array $page, int $number, bool $short = false): array
    {
        $items = $page['layers']['items'];

        return [
            'page' => $number,
            'id' => $page['id'],
            'background' => $page['background'],
            ...($short
                ? ['layers' => count($items), 'words' => mb_strimwidth(implode(' / ', array_column($items, 'text')), 0, 200, '…')]
                : ['layers' => array_map($this->layers->told(...), $items)]),
        ];
    }

    /**
     * @param  array<string, mixed>  $given
     * @return array<string, mixed>
     */
    private function page(array $given): array
    {
        return [
            'id' => Str::lower(Str::random(8)),
            'background' => $this->background($given['background'] ?? [], ['colour' => '#ffffff']),
            'layers' => [
                'size' => $this->size,
                'items' => array_map(fn ($layer) => $this->layers->make(is_array($layer) ? $layer : [], $this->size), array_values($given['layers'] ?? [])),
            ],
        ];
    }

    /**
     * A page again, its layers under ids of their own, with more on top.
     *
     * @param  array<string, mixed>  $page
     * @param  array<string, mixed>  $given
     * @return array<string, mixed>
     */
    private function copied(array $page, array $given): array
    {
        $more = $this->page($given);
        $again = array_map(fn (array $layer) => [...$layer, 'id' => Str::lower(Str::random(8))], $page['layers']['items']);

        return [
            'id' => $more['id'],
            'background' => $this->background($given['background'] ?? [], $page['background']),
            'layers' => [...$page['layers'], 'items' => [...$again, ...$more['layers']['items']]],
        ];
    }

    /**
     * @param  array<string, mixed>  $background
     * @return array<string, mixed>
     */
    private function background(mixed $given, array $background): array
    {
        if (! is_array($given) || array_diff(array_keys($given), ['colour', 'fade', 'photo']) !== []) {
            $this->refuse('A page\'s "background" takes "colour", "fade" and "photo".');
        }

        foreach ($given as $field => $value) {
            if ($value === 'none' && $field !== 'colour') {
                unset($background[$field]);
            } elseif ($field === 'photo') {
                $background['photo'] = $this->layers->picture($value);
            } elseif (PhotoLayers::colour($value) === null) {
                $this->refuse("A background's \"{$field}\" is a colour such as \"#fde68a\"".($field === 'fade' ? ', or "none".' : '.'));
            } else {
                $background[$field] = $value;
            }
        }

        return $background;
    }

    /**
     * @param  list<string>  $ids
     */
    private function pageAt(array $ids, mixed $named): string
    {
        $named = is_scalar($named) ? (string) $named : '';

        // An id may be all digits: it is looked for first
        if (in_array($named, $ids, true)) {
            return $named;
        }

        return (ctype_digit($named) ? $ids[(int) $named - 1] ?? null : null)
            ?? $this->refuse("The design has no page \"{$named}\": its pages are 1 to ".count($ids).'.');
    }

    /**
     * @param  array<array-key, array<string, mixed>>  $pages
     * @return array{string, int}
     */
    private function layerAt(array $pages, string $id): array
    {
        foreach ($pages as $page => $one) {
            foreach ($one['layers']['items'] as $at => $layer) {
                if ((string) $layer['id'] === $id) {
                    return [(string) $page, $at];
                }
            }
        }

        $this->refuse("The design has no layer \"{$id}\": get-graphic lists them.");
    }

    /**
     * As the editor's own save is checked and kept, what is wrong said by
     * page and layer.
     *
     * @param  list<array<string, mixed>>  $pages
     * @return list<array<string, mixed>>
     */
    private function checked(array $pages): array
    {
        $check = Validator::make(['pages' => $pages], GraphicPages::rules());

        if ($check->fails()) {
            $said = [];

            foreach ($check->errors()->messages() as $key => $messages) {
                $at = preg_match('/^pages\.(\d+)(?:\.layers\.items\.(\d+))?\.?(.*)$/', $key, $found) === 1 ? $found : [$key, '', '', $key];
                $layer = $at[2] === '' ? null : $pages[(int) $at[1]]['layers']['items'][(int) $at[2]];
                $said[] = ($at[1] === '' ? '' : 'Page '.((int) $at[1] + 1).($layer === null ? '' : ", {$layer['kind']} layer \"{$layer['name']}\"").': ')
                    .str_replace(str_replace('_', ' ', $key), $at[3] === '' ? 'list' : $at[3], $messages[0]);
            }

            $this->refuse(implode(' ', array_slice($said, 0, 8)));
        }

        return GraphicPages::clean($pages, $this->size['width'], $this->size['height']);
    }

    private function refuse(string $why): never
    {
        throw ValidationException::withMessages(['pages' => $why]);
    }
}
