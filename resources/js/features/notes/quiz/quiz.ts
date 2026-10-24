// A quiz in a note, written as a few lines of text (a ```quiz block):
//
//   title: Check yourself
//   pass: 3
//
//   ? Which three things is every mechatronic machine built from?
//   - Motors, wires and batteries
//   + Mechanics, electronics and software
//   > Mechanics moves, electronics carries, software decides.
//
//   ? In a lift, what senses, what thinks and what acts?
//   = The buttons and sensors sense, its controller thinks, its motors act.
//
// "? " asks; "+ " is a right option and "- " a wrong one; "= " is what a
// written question wants; "> " says why, once it is answered -- each "> "
// line a paragraph of it. A line that
// starts with none of them goes on the line before it. The same reading is
// App\Support\Note\Quiz, for the note's exports; keep the two in step.

export type QuizOption = { text: string; right: boolean };

export type QuizQuestion = {
    text: string;
    // A choice: the options, at least one right. A written question has none
    options: QuizOption[];
    // A written question's answer
    answer: string;
    why: string;
};

export type Quiz = {
    title: string;
    // How many right to pass: all of them unless it says
    pass: number;
    questions: QuizQuestion[];
};

export type QuizResult =
    | { ok: true; quiz: Quiz }
    | { ok: false; error: string };

export const QUIZ_TITLE = 'Quiz';

/** A quiz from its text, or what is wrong with the text. */
export function parseQuiz(source: string): QuizResult {
    let title = QUIZ_TITLE;
    let pass: number | null = null;
    const questions: QuizQuestion[] = [];
    // What a line that starts with nothing goes on
    let last:
        | { question: QuizQuestion; field: 'text' | 'answer' | 'why' }
        | {
              option: QuizOption;
          }
        | null = null;

    for (const raw of source.split('\n')) {
        const line = raw.trim();
        const question = questions.at(-1);

        if (!line) {
            continue;
        }

        if (!questions.length && /^title:/i.test(line)) {
            title = line.slice(6).trim() || QUIZ_TITLE;
        } else if (!questions.length && /^pass:/i.test(line)) {
            const count = Number.parseInt(line.slice(5), 10);

            pass = Number.isFinite(count) ? count : null;
        } else if (line.startsWith('?')) {
            const asked: QuizQuestion = {
                text: line.slice(1).trim(),
                options: [],
                answer: '',
                why: '',
            };

            questions.push(asked);
            last = { question: asked, field: 'text' };
        } else if (question && /^[+-]\s/.test(line)) {
            const option = {
                text: line.slice(2).trim(),
                right: line[0] === '+',
            };

            question.options.push(option);
            last = { option };
        } else if (question && line.startsWith('=')) {
            question.answer = line.slice(1).trim();
            last = { question, field: 'answer' };
        } else if (question && line.startsWith('>')) {
            const why = line.slice(1).trim();

            // Each "> " line is a paragraph of its own
            question.why = question.why ? `${question.why}\n${why}` : why;
            last = { question, field: 'why' };
        } else if (last && 'option' in last) {
            last.option.text += ` ${line}`;
        } else if (last) {
            last.question[last.field] += ` ${line}`;
        } else {
            return {
                ok: false,
                error: `"${line}" is not a question. Start each with "? ".`,
            };
        }
    }

    if (!questions.length) {
        return {
            ok: false,
            error: 'No questions yet. Start each with "? ", then its options ("+ " right, "- " wrong) or its answer ("= ").',
        };
    }

    for (const [at, question] of questions.entries()) {
        const number = at + 1;

        if (!question.text) {
            return { ok: false, error: `Question ${number} asks nothing.` };
        }

        if (
            question.options.length &&
            !question.options.some((one) => one.right)
        ) {
            return {
                ok: false,
                error: `Question ${number} has no right option: mark one with "+ ".`,
            };
        }

        if (!question.options.length && !question.answer) {
            return {
                ok: false,
                error: `Question ${number} needs options ("+ " right, "- " wrong) or an answer ("= ").`,
            };
        }
    }

    return {
        ok: true,
        quiz: {
            title,
            pass: Math.min(
                questions.length,
                Math.max(1, pass ?? questions.length),
            ),
            questions,
        },
    };
}

/**
 * Where one question stands: a choice is marked as it is chosen; a written
 * question once its reader says whether they had it. Null, not yet.
 */
export type Mark = boolean | null;

export type QuizScore = {
    right: number;
    answered: number;
    total: number;
    passed: boolean;
};

export function scoreOf(quiz: Quiz, marks: Mark[]): QuizScore {
    const total = quiz.questions.length;
    const answered = marks.filter((mark) => mark !== null).length;
    const right = marks.filter((mark) => mark === true).length;

    return {
        right,
        answered,
        total,
        passed: answered === total && right >= quiz.pass,
    };
}

/** A quiz to start from, as the slash command puts one in. */
export const QUIZ_EXAMPLE = `title: Check yourself
pass: 2

? Which of these is a prime number?
- 9
+ 7
- 15
> 7 can only be divided by 1 and by itself.

? Name the three states of water.
= Solid (ice), liquid (water) and gas (steam).

? Light is faster than sound.
+ True
- False
> That is why lightning is seen before its thunder is heard.`;
