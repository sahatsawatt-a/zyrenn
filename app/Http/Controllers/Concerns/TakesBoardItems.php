<?php

namespace App\Http\Controllers\Concerns;

use App\Support\Board\BoardItemProblem;
use App\Support\Board\BoardItems;
use App\Support\Board\Symbols;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * A board made with what is to be on it already: items as the board tools
 * take them (a diagram laid out, a breadboard built from one), made whole as
 * those tools make them, what is wrong with them said as the form's.
 */
trait TakesBoardItems
{
    /**
     * @return array<string, list<mixed>>
     */
    protected static function itemRules(): array
    {
        return [
            'items' => ['sometimes', 'array', 'max:600'],
            'items.*' => ['array'],
            'items.*.symbol' => ['nullable', 'string', 'max:600', function (string $attribute, mixed $value, \Closure $fail) {
                if (is_string($value) && Symbols::find($value) === null) {
                    $fail('"'.$value.'" is not a part.');
                }
            }],
        ];
    }

    /**
     * The items sent, whole: what was validated of them is only their parts.
     *
     * @return list<array<string, mixed>>
     */
    protected static function givenItems(Request $request): array
    {
        $specs = array_values((array) $request->input('items'));
        $problem = BoardItems::symbolProblem($specs);

        try {
            if ($problem === null) {
                return BoardItems::fromSpec($specs);
            }
        } catch (BoardItemProblem $thrown) {
            $problem = $thrown->getMessage();
        }

        throw ValidationException::withMessages(['items' => $problem]);
    }
}
