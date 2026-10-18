// The reader's own best at each quiz in the note, by its title: kept on the
// server (App\Http\Controllers\Note\QuizScoreController), so it follows them
// from device to device. Asked for once as the note opens, for all its
// quizzes; kept again whenever one is finished.
import { reactive, ref, watch } from 'vue';
import { xsrfToken } from '@/lib/utils';
import {
    index as scoresRoute,
    store as keepRoute,
} from '@/routes/notes/quiz-scores';

export type QuizBest = { best: number; total: number; passed: boolean };

/** The note whose quizzes are being answered; the page showing it sets this. */
export const quizNote = ref<string | null>(null);

const bests = reactive(new Map<string, QuizBest>());

/** Their best at the quiz of this title, once the server has said. */
export const bestOf = (quiz: string): QuizBest | undefined => bests.get(quiz);

const headers = () => ({
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    'X-XSRF-TOKEN': xsrfToken(),
});

watch(quizNote, async (note) => {
    bests.clear();

    if (!note) {
        return;
    }

    try {
        const response = await fetch(scoresRoute.url(note), {
            headers: headers(),
        });
        const { scores } = (await response.json()) as {
            scores: Record<string, QuizBest>;
        };

        // The page may have moved on to another note meanwhile
        if (response.ok && note === quizNote.value) {
            Object.entries(scores).forEach(([quiz, best]) =>
                bests.set(quiz, best),
            );
        }
    } catch {
        // Without them, a quiz only has the try in front of it
    }
});

/** A quiz finished: kept when it beats their best. */
export async function keepScore(
    quiz: string,
    score: { right: number; total: number; passed: boolean },
): Promise<void> {
    const note = quizNote.value;

    if (!note) {
        return;
    }

    try {
        const response = await fetch(keepRoute.url(note), {
            method: 'POST',
            headers: headers(),
            body: JSON.stringify({ quiz, ...score }),
        });

        if (response.ok && note === quizNote.value) {
            bests.set(
                quiz,
                ((await response.json()) as { score: QuizBest }).score,
            );
        }
    } catch {
        // Not kept this time; the next try is
    }
}
