import { xsrfToken } from '@/lib/utils';
import * as lab from '@/routes/lab';
import * as labVoice from '@/routes/lab/voice';

// The Voice tab's calls (LabVoiceController): text-to-speech tried plainly
// (#83), and a voice of one's own -- record, check, learn, listen (#87).

export type Engine = {
    key: string;
    name: string;
    about: string;
    langs: ('th' | 'en' | 'mixed')[];
    // Its own voices; none when it copies one (F5-TTS Thai)
    voices: string[];
    copies: boolean;
};

export type VoiceSummary = {
    ref_id: string;
    name: string;
    kept: number;
    speaks: boolean;
    picked: number | null;
    // Which recording it copies: one in the sentence's language, or always the first kept
    clip: 'match' | 'first';
    // The recording chosen for a language, by its sentence's number; one left out is chosen for itself
    clips: Partial<Record<SentenceLang, number>>;
    state: string | null;
};

export type Take = {
    n: number;
    lang: 'th' | 'en' | 'mixed';
    text: string;
    // checking, kept, again, failed
    state: string;
    seconds: number | null;
    heard: string | null;
    cer: number | null;
    problems: string[];
    url: string | null;
    at: string;
};

export type Progress = {
    state?: string;
    update?: number;
    saved?: number[];
    until?: number;
    running?: boolean;
    takes?: number;
    error?: string | null;
};

export type SentenceLang = 'th' | 'en' | 'mixed';

export type Sentence = { n: number; lang: SentenceLang; text: string };

export type VoiceDetail = VoiceSummary & {
    minutes: number;
    learns_from: number;
    nightly: boolean;
    train_from: string;
    train_to: string;
    progress: Progress | null;
    next: Sentence | null;
    // The next of each language, and how many of each are yet to be said
    next_in: Record<SentenceLang, Sentence | null>;
    left: Record<SentenceLang, number>;
    takes: Take[];
};

export type VoiceTab = {
    on: boolean;
    engines: Engine[];
    voices: VoiceSummary[];
    sentences: number;
};

const headers = () => ({
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    'X-XSRF-TOKEN': xsrfToken(),
});

const said = async (response: Response, fallback: string) => {
    const body = await response.json().catch(() => null);
    const first = body?.errors
        ? (Object.values(body.errors)[0] as string[])[0]
        : null;

    return new Error(first ?? body?.message ?? fallback);
};

const json = async <T>(response: Response, fallback: string): Promise<T> => {
    if (!response.ok) {
        throw await said(response, fallback);
    }

    return response.json();
};

export const voiceTab = async () =>
    json<VoiceTab>(
        await fetch(lab.voice.url(), { headers: headers() }),
        'Couldn’t load voices.',
    );

/** Text spoken: an audio URL to play, how long it took, how long it is. */
export async function speak(fields: {
    text: string;
    engine: string;
    voice: string;
    lang: string;
    speed: number;
}): Promise<{ url: string; ms: number; seconds: number }> {
    const body = new FormData();

    for (const [k, v] of Object.entries(fields)) {
        body.append(k, String(v));
    }

    const response = await fetch(labVoice.speak.url(), {
        method: 'POST',
        headers: headers(),
        body,
    });

    if (!response.ok) {
        throw await said(response, 'Couldn’t say it.');
    }

    return {
        url: URL.createObjectURL(await response.blob()),
        ms: Number(response.headers.get('X-Took-Ms') ?? 0),
        seconds: Number(response.headers.get('X-Seconds') ?? 0),
    };
}

export const newVoice = async (name: string) =>
    json<VoiceDetail>(
        await fetch(labVoice.store.url(), {
            method: 'POST',
            headers: { ...headers(), 'Content-Type': 'application/json' },
            body: JSON.stringify({ name }),
        }),
        'Couldn’t make the voice.',
    );

export const voiceDetail = async (ref: string, after = 0) =>
    json<VoiceDetail>(
        await fetch(
            labVoice.show.url(ref, after ? { query: { after } } : undefined),
            { headers: headers() },
        ),
        'Couldn’t load the voice.',
    );

export const changeVoice = async (
    ref: string,
    fields: Partial<
        Pick<
            VoiceDetail,
            'name' | 'nightly' | 'train_from' | 'train_to' | 'picked' | 'clip'
        >
    > & { clips?: Partial<Record<SentenceLang, number | null>> },
) =>
    json<VoiceDetail>(
        await fetch(labVoice.update.url(ref), {
            method: 'PATCH',
            headers: { ...headers(), 'Content-Type': 'application/json' },
            body: JSON.stringify(fields),
        }),
        'Couldn’t change it.',
    );

export async function recordTake(
    ref: string,
    n: number,
    audio: Blob,
): Promise<Take> {
    const body = new FormData();
    body.append('n', String(n));
    body.append(
        'audio',
        new File([audio], 'take.webm', { type: audio.type || 'audio/webm' }),
    );

    return json<Take>(
        await fetch(labVoice.record.url(ref), {
            method: 'POST',
            headers: headers(),
            body,
        }),
        'Couldn’t keep the recording.',
    );
}

export const forgetTake = async (ref: string, n: number) =>
    json<VoiceDetail>(
        await fetch(labVoice.forget.url({ voice: ref, n }), {
            method: 'DELETE',
            headers: headers(),
        }),
        'Couldn’t let it go.',
    );

export const trainNow = async (ref: string, hours: number) =>
    json<VoiceDetail>(
        await fetch(labVoice.train.url(ref), {
            method: 'POST',
            headers: { ...headers(), 'Content-Type': 'application/json' },
            body: JSON.stringify({ hours }),
        }),
        'Couldn’t start it learning.',
    );

export const stopTraining = async (ref: string) =>
    json<VoiceDetail>(
        await fetch(labVoice.stop.url(ref), {
            method: 'POST',
            headers: headers(),
        }),
        'Couldn’t stop it.',
    );
