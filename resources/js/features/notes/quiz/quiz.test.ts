import { describe, expect, it } from 'vitest';
import { QUIZ_EXAMPLE, parseQuiz, scoreOf } from './quiz';

const quizOf = (source: string) => {
    const read = parseQuiz(source);

    if (!read.ok) {
        throw new Error(read.error);
    }

    return read.quiz;
};

describe('a quiz read from its text', () => {
    it('has a title, a pass mark and questions of both kinds', () => {
        const quiz = quizOf(QUIZ_EXAMPLE);

        expect(quiz.title).toBe('Check yourself');
        expect(quiz.pass).toBe(2);
        expect(quiz.questions).toHaveLength(3);
        expect(quiz.questions[0].options).toEqual([
            { text: '9', right: false },
            { text: '7', right: true },
            { text: '15', right: false },
        ]);
        expect(quiz.questions[0].why).toMatch(/divided by 1/);
        expect(quiz.questions[1]).toMatchObject({
            options: [],
            answer: 'Solid (ice), liquid (water) and gas (steam).',
        });
    });

    it('is passed with every question right unless it says, and never asks more than it has', () => {
        expect(quizOf('? A\n+ yes').pass).toBe(1);
        expect(quizOf('pass: 9\n? A\n+ yes\n? B\n= b').pass).toBe(2);
    });

    it('goes on a line that starts with nothing onto the one before', () => {
        const quiz = quizOf(
            '? Which is\nthe heaviest?\n+ Lead,\nby far\n> Its atoms\nare heavy',
        );

        expect(quiz.questions[0].text).toBe('Which is the heaviest?');
        expect(quiz.questions[0].options[0].text).toBe('Lead, by far');
        expect(quiz.questions[0].why).toBe('Its atoms are heavy');
    });

    it('says what is wrong with it', () => {
        expect(parseQuiz('')).toMatchObject({ ok: false });
        expect(parseQuiz('? A\n- no\n- nor this')).toEqual({
            ok: false,
            error: 'Question 1 has no right option: mark one with "+ ".',
        });
        expect(parseQuiz('? A')).toMatchObject({
            ok: false,
            error: expect.stringMatching(/needs options/),
        });
        expect(parseQuiz('Hello')).toMatchObject({
            ok: false,
            error: expect.stringMatching(/not a question/),
        });
    });
});

describe('a score', () => {
    it('counts what is right, and passes once all are answered with enough right', () => {
        const quiz = quizOf(QUIZ_EXAMPLE);

        expect(scoreOf(quiz, [true, null, null])).toEqual({
            right: 1,
            answered: 1,
            total: 3,
            passed: false,
        });
        expect(scoreOf(quiz, [true, false, true]).passed).toBe(true);
        expect(scoreOf(quiz, [true, false, false]).passed).toBe(false);
    });
    it('keeps each "> " line of why a paragraph of its own', () => {
        const read = parseQuiz(
            '? Two plus two?\n+ 4\n- 5\n> It is four.\n> Count them on your fingers.',
        );

        expect(read.ok && read.quiz.questions[0].why).toBe(
            'It is four.\nCount them on your fingers.',
        );
    });
});
