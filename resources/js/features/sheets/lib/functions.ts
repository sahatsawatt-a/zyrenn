/**
 * Spreadsheet formula function documentation, argument helper, and syntax definitions.
 * Provides active parameter detection, autocomplete suggestions, and function details.
 */

export type FunctionArg = {
    name: string;
    desc: string;
    optional?: boolean;
};

export type FunctionDoc = {
    name: string;
    category: 'math' | 'stat' | 'logical' | 'lookup' | 'text' | 'date';
    syntax: string;
    desc: string;
    args: FunctionArg[];
    example: string;
    defaultCall?: (range: string, cell: string) => string;
};

export const SPREADSHEET_FUNCTIONS: Record<string, FunctionDoc> = {
    SUM: {
        name: 'SUM',
        category: 'math',
        syntax: 'SUM(value1, [value2, ...])',
        desc: 'Returns the sum of a series of numbers and/or cells.',
        args: [
            { name: 'value1', desc: 'The first number or range to add.' },
            {
                name: 'value2',
                desc: 'Additional numbers or ranges to add.',
                optional: true,
            },
        ],
        example: '=SUM(A1:A10)',
        defaultCall: (rng) =>
            rng.includes(':') ? `=SUM(${rng})` : `=SUM(${rng})`,
    },
    AVERAGE: {
        name: 'AVERAGE',
        category: 'stat',
        syntax: 'AVERAGE(value1, [value2, ...])',
        desc: 'Returns the numerical average value in a dataset, ignoring text.',
        args: [
            { name: 'value1', desc: 'The first number or range to average.' },
            {
                name: 'value2',
                desc: 'Additional numbers or ranges to average.',
                optional: true,
            },
        ],
        example: '=AVERAGE(B2:B20)',
        defaultCall: (rng) => `=AVERAGE(${rng})`,
    },
    COUNT: {
        name: 'COUNT',
        category: 'stat',
        syntax: 'COUNT(value1, [value2, ...])',
        desc: 'Returns the count of number values in a dataset.',
        args: [
            {
                name: 'value1',
                desc: 'The first value or range to consider when counting.',
            },
            {
                name: 'value2',
                desc: 'Additional values or ranges to consider.',
                optional: true,
            },
        ],
        example: '=COUNT(A1:A50)',
        defaultCall: (rng) => `=COUNT(${rng})`,
    },
    COUNTA: {
        name: 'COUNTA',
        category: 'stat',
        syntax: 'COUNTA(value1, [value2, ...])',
        desc: 'Returns the count of values in a dataset (counts both numbers and text).',
        args: [
            { name: 'value1', desc: 'The first value or range to consider.' },
            {
                name: 'value2',
                desc: 'Additional values or ranges to consider.',
                optional: true,
            },
        ],
        example: '=COUNTA(A1:A50)',
        defaultCall: (rng) => `=COUNTA(${rng})`,
    },
    COUNTIF: {
        name: 'COUNTIF',
        category: 'stat',
        syntax: 'COUNTIF(range, criterion)',
        desc: 'Returns a conditional count across a range.',
        args: [
            {
                name: 'range',
                desc: 'The range that is tested against criterion.',
            },
            {
                name: 'criterion',
                desc: 'The pattern or test to apply (e.g. ">20", "Done").',
            },
        ],
        example: '=COUNTIF(A1:A10, ">0")',
        defaultCall: (rng) => `=COUNTIF(${rng}, ">0")`,
    },
    SUMIF: {
        name: 'SUMIF',
        category: 'math',
        syntax: 'SUMIF(range, criterion, [sum_range])',
        desc: 'Returns a conditional sum across a range.',
        args: [
            { name: 'range', desc: 'The range tested against criterion.' },
            { name: 'criterion', desc: 'The test to apply to range.' },
            {
                name: 'sum_range',
                desc: 'The range to be summed, if different from range.',
                optional: true,
            },
        ],
        example: '=SUMIF(A1:A10, ">100", B1:B10)',
        defaultCall: (rng) => `=SUMIF(${rng}, ">0")`,
    },
    MAX: {
        name: 'MAX',
        category: 'stat',
        syntax: 'MAX(value1, [value2, ...])',
        desc: 'Returns the maximum value in a numeric dataset.',
        args: [
            { name: 'value1', desc: 'The first value or range to consider.' },
            {
                name: 'value2',
                desc: 'Additional values or ranges.',
                optional: true,
            },
        ],
        example: '=MAX(A1:A100)',
        defaultCall: (rng) => `=MAX(${rng})`,
    },
    MIN: {
        name: 'MIN',
        category: 'stat',
        syntax: 'MIN(value1, [value2, ...])',
        desc: 'Returns the minimum value in a numeric dataset.',
        args: [
            { name: 'value1', desc: 'The first value or range to consider.' },
            {
                name: 'value2',
                desc: 'Additional values or ranges.',
                optional: true,
            },
        ],
        example: '=MIN(A1:A100)',
        defaultCall: (rng) => `=MIN(${rng})`,
    },
    ROUND: {
        name: 'ROUND',
        category: 'math',
        syntax: 'ROUND(value, [places])',
        desc: 'Rounds a number to a certain number of decimal places.',
        args: [
            { name: 'value', desc: 'The number to round.' },
            {
                name: 'places',
                desc: 'The number of decimal places to round to (default 0).',
                optional: true,
            },
        ],
        example: '=ROUND(A1, 2)',
        defaultCall: (_, cell) => `=ROUND(${cell}, 2)`,
    },
    ROUNDUP: {
        name: 'ROUNDUP',
        category: 'math',
        syntax: 'ROUNDUP(value, [places])',
        desc: 'Rounds a number up to a specified number of decimal places (away from zero).',
        args: [
            { name: 'value', desc: 'The number to round up.' },
            {
                name: 'places',
                desc: 'The number of decimal places (default 0).',
                optional: true,
            },
        ],
        example: '=ROUNDUP(A1, 0)',
        defaultCall: (_, cell) => `=ROUNDUP(${cell}, 0)`,
    },
    ROUNDDOWN: {
        name: 'ROUNDDOWN',
        category: 'math',
        syntax: 'ROUNDDOWN(value, [places])',
        desc: 'Rounds a number down to a specified number of decimal places (towards zero).',
        args: [
            { name: 'value', desc: 'The number to round down.' },
            {
                name: 'places',
                desc: 'The number of decimal places (default 0).',
                optional: true,
            },
        ],
        example: '=ROUNDDOWN(A1, 0)',
        defaultCall: (_, cell) => `=ROUNDDOWN(${cell}, 0)`,
    },
    ABS: {
        name: 'ABS',
        category: 'math',
        syntax: 'ABS(value)',
        desc: 'Returns the absolute value of a number.',
        args: [
            {
                name: 'value',
                desc: 'The number of which to return the absolute value.',
            },
        ],
        example: '=ABS(A1)',
        defaultCall: (_, cell) => `=ABS(${cell})`,
    },
    MOD: {
        name: 'MOD',
        category: 'math',
        syntax: 'MOD(dividend, divisor)',
        desc: 'Returns the result of the modulo operator, the remainder after division.',
        args: [
            {
                name: 'dividend',
                desc: 'The number to be divided to find the remainder.',
            },
            { name: 'divisor', desc: 'The number to divide by.' },
        ],
        example: '=MOD(10, 3)',
        defaultCall: (_, cell) => `=MOD(${cell}, 2)`,
    },
    IF: {
        name: 'IF',
        category: 'logical',
        syntax: 'IF(logical_test, value_if_true, [value_if_false])',
        desc: 'Returns one value if a logical expression is TRUE and another if it is FALSE.',
        args: [
            {
                name: 'logical_test',
                desc: 'An expression or cell reference representing some logical value (e.g. A1 > 10).',
            },
            {
                name: 'value_if_true',
                desc: 'The value the function returns if logical_test is TRUE.',
            },
            {
                name: 'value_if_false',
                desc: 'The value the function returns if logical_test is FALSE.',
                optional: true,
            },
        ],
        example: '=IF(A1>0, "Positive", "Non-positive")',
        defaultCall: (_, cell) => `=IF(${cell} > 0, 1, 0)`,
    },
    IFS: {
        name: 'IFS',
        category: 'logical',
        syntax: 'IFS(condition1, value1, [condition2, value2, ...])',
        desc: 'Evaluates multiple conditions and returns a value corresponding to the first true condition.',
        args: [
            {
                name: 'condition1',
                desc: 'The first condition to be evaluated.',
            },
            {
                name: 'value1',
                desc: 'The returned value if condition1 is TRUE.',
            },
            {
                name: 'condition2',
                desc: 'Additional conditions.',
                optional: true,
            },
        ],
        example: '=IFS(A1>90, "A", A1>80, "B", TRUE, "C")',
        defaultCall: (_, cell) => `=IFS(${cell}>90, "A", TRUE, "B")`,
    },
    AND: {
        name: 'AND',
        category: 'logical',
        syntax: 'AND(logical_expression1, [logical_expression2, ...])',
        desc: 'Returns TRUE if all arguments are logically true, and FALSE otherwise.',
        args: [
            {
                name: 'logical_expression1',
                desc: 'An expression or cell reference representing a logical value.',
            },
            {
                name: 'logical_expression2',
                desc: 'More logical expressions.',
                optional: true,
            },
        ],
        example: '=AND(A1>0, B1>0)',
        defaultCall: (_, cell) => `=AND(${cell}>0, TRUE)`,
    },
    OR: {
        name: 'OR',
        category: 'logical',
        syntax: 'OR(logical_expression1, [logical_expression2, ...])',
        desc: 'Returns TRUE if any of its arguments are logically true, and FALSE otherwise.',
        args: [
            {
                name: 'logical_expression1',
                desc: 'An expression or cell reference representing a logical value.',
            },
            {
                name: 'logical_expression2',
                desc: 'More logical expressions.',
                optional: true,
            },
        ],
        example: '=OR(A1>0, B1>0)',
        defaultCall: (_, cell) => `=OR(${cell}>0, FALSE)`,
    },
    NOT: {
        name: 'NOT',
        category: 'logical',
        syntax: 'NOT(logical_expression)',
        desc: 'Returns the opposite of a logical value (NOT(TRUE) returns FALSE).',
        args: [
            {
                name: 'logical_expression',
                desc: 'An expression or cell reference representing a logical value.',
            },
        ],
        example: '=NOT(ISBLANK(A1))',
        defaultCall: (_, cell) => `=NOT(${cell}>0)`,
    },
    IFERROR: {
        name: 'IFERROR',
        category: 'logical',
        syntax: 'IFERROR(value, [value_if_error])',
        desc: 'Returns the first argument if it is not an error value, otherwise returns the second argument.',
        args: [
            {
                name: 'value',
                desc: 'The value to return if value itself is not an error.',
            },
            {
                name: 'value_if_error',
                desc: 'The value the function returns if value is an error.',
                optional: true,
            },
        ],
        example: '=IFERROR(A1/B1, 0)',
        defaultCall: (_, cell) => `=IFERROR(${cell}, 0)`,
    },
    VLOOKUP: {
        name: 'VLOOKUP',
        category: 'lookup',
        syntax: 'VLOOKUP(search_key, range, index, [is_sorted])',
        desc: 'Searches for a key down the first column of a range and returns the value of a specified cell in the row found.',
        args: [
            {
                name: 'search_key',
                desc: 'The value to search for (e.g. 42, "Cats", or I24).',
            },
            {
                name: 'range',
                desc: 'The range to consider for the search (first column is searched).',
            },
            {
                name: 'index',
                desc: 'The column index of the value to be returned (1 for the first column of range).',
            },
            {
                name: 'is_sorted',
                desc: 'FALSE for an exact match; TRUE or omitted for the nearest match.',
                optional: true,
            },
        ],
        example: '=VLOOKUP(A2, B2:E10, 2, FALSE)',
        defaultCall: (rng, cell) => `=VLOOKUP(${cell}, ${rng}, 2, FALSE)`,
    },
    HLOOKUP: {
        name: 'HLOOKUP',
        category: 'lookup',
        syntax: 'HLOOKUP(search_key, range, index, [is_sorted])',
        desc: 'Searches for a key across the first row of a range and returns the value of a specified cell in the column found.',
        args: [
            { name: 'search_key', desc: 'The value to search for.' },
            { name: 'range', desc: 'The range to consider for the search.' },
            {
                name: 'index',
                desc: 'The row index of the value to be returned.',
            },
            {
                name: 'is_sorted',
                desc: 'FALSE for an exact match; TRUE for nearest match.',
                optional: true,
            },
        ],
        example: '=HLOOKUP(A1, A2:Z5, 2, FALSE)',
        defaultCall: (rng, cell) => `=HLOOKUP(${cell}, ${rng}, 2, FALSE)`,
    },
    INDEX: {
        name: 'INDEX',
        category: 'lookup',
        syntax: 'INDEX(reference, [row], [column])',
        desc: 'Returns the content of a cell, specified by row and column offset in a range.',
        args: [
            {
                name: 'reference',
                desc: 'The range of cells from which the values are returned.',
            },
            {
                name: 'row',
                desc: 'The index of the row to be returned from within reference.',
                optional: true,
            },
            {
                name: 'column',
                desc: 'The index of the column to be returned from within reference.',
                optional: true,
            },
        ],
        example: '=INDEX(A1:C10, 2, 3)',
        defaultCall: (rng) => `=INDEX(${rng}, 1, 1)`,
    },
    MATCH: {
        name: 'MATCH',
        category: 'lookup',
        syntax: 'MATCH(search_key, range, [search_type])',
        desc: 'Returns the relative position of an item in a range that matches a specified value.',
        args: [
            { name: 'search_key', desc: 'The value to search for.' },
            {
                name: 'range',
                desc: 'The one-dimensional array to be searched.',
            },
            {
                name: 'search_type',
                desc: '0 for exact match, 1 for less than or equal, -1 for greater than or equal.',
                optional: true,
            },
        ],
        example: '=MATCH("Apple", A1:A10, 0)',
        defaultCall: (rng, cell) => `=MATCH(${cell}, ${rng}, 0)`,
    },
    XLOOKUP: {
        name: 'XLOOKUP',
        category: 'lookup',
        syntax: 'XLOOKUP(search_key, lookup_range, result_range, [if_not_found], [match_mode])',
        desc: 'Searches a range or an array and returns an item corresponding to the first match it finds.',
        args: [
            { name: 'search_key', desc: 'The value to search for.' },
            { name: 'lookup_range', desc: 'The range or array to search.' },
            { name: 'result_range', desc: 'The range or array to return.' },
            {
                name: 'if_not_found',
                desc: 'Text to return if no valid match is found.',
                optional: true,
            },
            {
                name: 'match_mode',
                desc: '0 for exact match, -1 for exact or next smaller, 1 for exact or next larger.',
                optional: true,
            },
        ],
        example: '=XLOOKUP(A2, B2:B10, C2:C10, "Not found")',
        defaultCall: (rng, cell) => `=XLOOKUP(${cell}, ${rng}, ${rng})`,
    },
    CONCATENATE: {
        name: 'CONCATENATE',
        category: 'text',
        syntax: 'CONCATENATE(string1, [string2, ...])',
        desc: 'Appends strings to one another.',
        args: [
            { name: 'string1', desc: 'The initial string.' },
            {
                name: 'string2',
                desc: 'Additional strings to append in sequence.',
                optional: true,
            },
        ],
        example: '=CONCATENATE(A1, " ", B1)',
        defaultCall: (_, cell) => `=CONCATENATE(${cell}, "")`,
    },
    TEXT: {
        name: 'TEXT',
        category: 'text',
        syntax: 'TEXT(number, format)',
        desc: 'Converts a number into text according to a specified format.',
        args: [
            { name: 'number', desc: 'The number, date or time to format.' },
            {
                name: 'format',
                desc: 'The pattern by which to format the number, enclosed in quotes.',
            },
        ],
        example: '=TEXT(A1, "#,##0.00")',
        defaultCall: (_, cell) => `=TEXT(${cell}, "#,##0.00")`,
    },
    LEFT: {
        name: 'LEFT',
        category: 'text',
        syntax: 'LEFT(string, [number_of_characters])',
        desc: 'Returns a substring from the beginning of a specified string.',
        args: [
            {
                name: 'string',
                desc: 'The string from which the left portion will be returned.',
            },
            {
                name: 'number_of_characters',
                desc: 'The number of characters to return (default 1).',
                optional: true,
            },
        ],
        example: '=LEFT(A1, 3)',
        defaultCall: (_, cell) => `=LEFT(${cell}, 3)`,
    },
    RIGHT: {
        name: 'RIGHT',
        category: 'text',
        syntax: 'RIGHT(string, [number_of_characters])',
        desc: 'Returns a substring from the end of a specified string.',
        args: [
            {
                name: 'string',
                desc: 'The string from which the right portion will be returned.',
            },
            {
                name: 'number_of_characters',
                desc: 'The number of characters to return (default 1).',
                optional: true,
            },
        ],
        example: '=RIGHT(A1, 3)',
        defaultCall: (_, cell) => `=RIGHT(${cell}, 3)`,
    },
    MID: {
        name: 'MID',
        category: 'text',
        syntax: 'MID(string, starting_at, extract_length)',
        desc: 'Returns a segment of a string starting at a specified index for a specified length.',
        args: [
            { name: 'string', desc: 'The string to extract from.' },
            {
                name: 'starting_at',
                desc: 'The index from the left of string where to begin extracting (1-based).',
            },
            {
                name: 'extract_length',
                desc: 'The number of characters to extract.',
            },
        ],
        example: '=MID(A1, 2, 4)',
        defaultCall: (_, cell) => `=MID(${cell}, 1, 5)`,
    },
    LEN: {
        name: 'LEN',
        category: 'text',
        syntax: 'LEN(text)',
        desc: 'Returns the length of a string.',
        args: [
            { name: 'text', desc: 'The string whose length will be returned.' },
        ],
        example: '=LEN(A1)',
        defaultCall: (_, cell) => `=LEN(${cell})`,
    },
    TRIM: {
        name: 'TRIM',
        category: 'text',
        syntax: 'TRIM(text)',
        desc: 'Removes leading, trailing, and repeated spaces in text.',
        args: [
            {
                name: 'text',
                desc: 'The text or cell reference containing text to trim.',
            },
        ],
        example: '=TRIM(A1)',
        defaultCall: (_, cell) => `=TRIM(${cell})`,
    },
    UPPER: {
        name: 'UPPER',
        category: 'text',
        syntax: 'UPPER(text)',
        desc: 'Converts a specified string to uppercase.',
        args: [{ name: 'text', desc: 'The string to convert to uppercase.' }],
        example: '=UPPER(A1)',
        defaultCall: (_, cell) => `=UPPER(${cell})`,
    },
    LOWER: {
        name: 'LOWER',
        category: 'text',
        syntax: 'LOWER(text)',
        desc: 'Converts a specified string to lowercase.',
        args: [{ name: 'text', desc: 'The string to convert to lowercase.' }],
        example: '=LOWER(A1)',
        defaultCall: (_, cell) => `=LOWER(${cell})`,
    },
    PROPER: {
        name: 'PROPER',
        category: 'text',
        syntax: 'PROPER(text)',
        desc: 'Capitalizes each word in a specified string.',
        args: [{ name: 'text', desc: 'The text to capitalize.' }],
        example: '=PROPER(A1)',
        defaultCall: (_, cell) => `=PROPER(${cell})`,
    },
    TODAY: {
        name: 'TODAY',
        category: 'date',
        syntax: 'TODAY()',
        desc: 'Returns the current computer date as a date value.',
        args: [],
        example: '=TODAY()',
        defaultCall: () => '=TODAY()',
    },
    NOW: {
        name: 'NOW',
        category: 'date',
        syntax: 'NOW()',
        desc: 'Returns the current computer date and time as a date value.',
        args: [],
        example: '=NOW()',
        defaultCall: () => '=NOW()',
    },
    DATE: {
        name: 'DATE',
        category: 'date',
        syntax: 'DATE(year, month, day)',
        desc: 'Converts a provided year, month, and day into a date.',
        args: [
            { name: 'year', desc: 'The year component of the date.' },
            { name: 'month', desc: 'The month component of the date.' },
            { name: 'day', desc: 'The day component of the date.' },
        ],
        example: '=DATE(2026, 11, 23)',
        defaultCall: () => '=DATE(2026, 1, 1)',
    },
    YEAR: {
        name: 'YEAR',
        category: 'date',
        syntax: 'YEAR(date)',
        desc: 'Returns the year specified by a given date.',
        args: [
            { name: 'date', desc: 'The date from which to extract the year.' },
        ],
        example: '=YEAR(A1)',
        defaultCall: (_, cell) => `=YEAR(${cell})`,
    },
    MONTH: {
        name: 'MONTH',
        category: 'date',
        syntax: 'MONTH(date)',
        desc: 'Returns the month of the year specified by a given date, in numerical format (1-12).',
        args: [
            { name: 'date', desc: 'The date from which to extract the month.' },
        ],
        example: '=MONTH(A1)',
        defaultCall: (_, cell) => `=MONTH(${cell})`,
    },
    DAY: {
        name: 'DAY',
        category: 'date',
        syntax: 'DAY(date)',
        desc: 'Returns the day of the month that a specific date falls on, in numerical format (1-31).',
        args: [
            { name: 'date', desc: 'The date from which to extract the day.' },
        ],
        example: '=DAY(A1)',
        defaultCall: (_, cell) => `=DAY(${cell})`,
    },
};

export const POPULAR_FUNCTIONS = [
    'SUM',
    'AVERAGE',
    'COUNT',
    'COUNTA',
    'IF',
    'MAX',
    'MIN',
    'VLOOKUP',
] as const;

export type FormulaState =
    | {
          mode: 'arg';
          fn: FunctionDoc;
          argIndex: number;
          currentArg: FunctionArg | null;
          allArgs: FunctionArg[];
      }
    | {
          mode: 'suggest';
          query: string;
          items: FunctionDoc[];
          contextSuggestion?: {
              formula: string;
              label: string;
          };
      }
    | null;

/**
 * Parses formula text up to cursor position and determines active function/parameter.
 */
export function parseFormulaState(
    text: string,
    cursor = text.length,
    contextSuggestion?: { formula: string; label: string } | null,
): FormulaState {
    if (!text.startsWith('=')) {
        return null;
    }

    const before = text.slice(1, cursor);
    const stack: { name: string; commas: number }[] = [];
    let inQuote: string | null = null;

    for (let i = 0; i < before.length; i++) {
        const ch = before[i];

        if (inQuote) {
            if (ch === inQuote) {
                inQuote = null;
            }
            continue;
        }

        if (ch === '"' || ch === "'") {
            inQuote = ch;
            continue;
        }

        if (ch === '(') {
            const sub = before.slice(0, i).trim();
            const m = /[A-Za-z0-9_]+$/.exec(sub);
            const fnName = m ? m[0].toUpperCase() : '';
            stack.push({ name: fnName, commas: 0 });
        } else if (ch === ')') {
            stack.pop();
        } else if (ch === ',' && stack.length > 0) {
            stack[stack.length - 1].commas++;
        }
    }

    // Inside a function call
    if (stack.length > 0) {
        const top = stack[stack.length - 1];
        const doc = SPREADSHEET_FUNCTIONS[top.name];

        if (doc) {
            const argIdx = top.commas;
            const currentArg =
                argIdx < doc.args.length
                    ? doc.args[argIdx]
                    : doc.args[doc.args.length - 1]?.optional
                      ? doc.args[doc.args.length - 1]
                      : null;

            return {
                mode: 'arg',
                fn: doc,
                argIndex: argIdx,
                currentArg,
                allArgs: doc.args,
            };
        }
    }

    // If formula is just '=' with no function name typed yet: show popular functions and optional context suggestion
    if (before.trim() === '') {
        const popular = POPULAR_FUNCTIONS.map(
            (name) => SPREADSHEET_FUNCTIONS[name],
        ).filter((fn): fn is FunctionDoc => !!fn);
        return {
            mode: 'suggest',
            query: '',
            items: popular,
            contextSuggestion: contextSuggestion ?? undefined,
        };
    }

    // Typing a function name (e.g. "=SU" or "=V")
    const m = /[A-Za-z0-9_]+$/.exec(before);
    const query = m ? m[0].toUpperCase() : '';

    if (query) {
        const matches = Object.values(SPREADSHEET_FUNCTIONS).filter(
            (fn) =>
                fn.name.startsWith(query) ||
                (query.length >= 2 && fn.name.includes(query)),
        );

        if (matches.length > 0) {
            return {
                mode: 'suggest',
                query,
                items: matches.slice(0, 8),
                contextSuggestion: contextSuggestion ?? undefined,
            };
        }
    }

    return null;
}

/**
 * Detects adjacent numbers above or to the left of the active cell to suggest formulas like =SUM(A1:A10).
 */
export function suggestContextFormula(
    cellValueAt: (row: number, col: number) => { v: string; t?: string } | null,
    targetRow: number,
    targetCol: number,
    colLetter: (col: number) => string,
): { formula: string; label: string } | null {
    // 1. Check directly above: count contiguous numeric cells
    let r = targetRow - 1;
    while (r >= 1) {
        const cell = cellValueAt(r, targetCol);
        if (
            !cell ||
            cell.v === '' ||
            (cell.t !== 'n' && isNaN(Number(cell.v.replace(/,/g, ''))))
        ) {
            break;
        }
        r--;
    }
    const topRow = r + 1;
    if (targetRow - topRow >= 2) {
        const col = colLetter(targetCol);
        const rng = `${col}${topRow}:${col}${targetRow - 1}`;
        return {
            formula: `=SUM(${rng})`,
            label: `SUM(${rng})`,
        };
    }

    // 2. Check directly to the left: count contiguous numeric cells
    let c = targetCol - 1;
    while (c >= 1) {
        const cell = cellValueAt(targetRow, c);
        if (
            !cell ||
            cell.v === '' ||
            (cell.t !== 'n' && isNaN(Number(cell.v.replace(/,/g, ''))))
        ) {
            break;
        }
        c--;
    }
    const leftCol = c + 1;
    if (targetCol - leftCol >= 2) {
        const start = colLetter(leftCol);
        const end = colLetter(targetCol - 1);
        const rng = `${start}${targetRow}:${end}${targetRow}`;
        return {
            formula: `=SUM(${rng})`,
            label: `SUM(${rng})`,
        };
    }

    return null;
}

/**
 * Auto-closes any unclosed parentheses in a formula when committing on Enter.
 */
export function autoCloseFormula(formula: string): string {
    if (!formula.startsWith('=')) return formula;
    let openCount = 0;
    let inQuote: string | null = null;
    for (let i = 1; i < formula.length; i++) {
        const ch = formula[i];
        if (inQuote) {
            if (ch === inQuote) inQuote = null;
            continue;
        }
        if (ch === '"' || ch === "'") inQuote = ch;
        else if (ch === '(') openCount++;
        else if (ch === ')') openCount = Math.max(0, openCount - 1);
    }
    return openCount > 0 ? formula + ')'.repeat(openCount) : formula;
}
