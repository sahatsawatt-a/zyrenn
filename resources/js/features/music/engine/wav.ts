// Sound as a WAV file: 16-bit PCM, every channel, at its own rate -- what
// any player, editor or the Drive's sound player opens.

export function toWav(buffer: AudioBuffer, name: string): File {
    const channels = buffer.numberOfChannels;
    const frames = buffer.length;
    const bytes = frames * channels * 2;
    const view = new DataView(new ArrayBuffer(44 + bytes));
    const text = (at: number, words: string) => {
        for (let i = 0; i < words.length; i++) {
            view.setUint8(at + i, words.charCodeAt(i));
        }
    };

    text(0, 'RIFF');
    view.setUint32(4, 36 + bytes, true);
    text(8, 'WAVE');
    text(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, buffer.sampleRate, true);
    view.setUint32(28, buffer.sampleRate * channels * 2, true);
    view.setUint16(32, channels * 2, true);
    view.setUint16(34, 16, true);
    text(36, 'data');
    view.setUint32(40, bytes, true);

    const data = Array.from({ length: channels }, (_, c) =>
        buffer.getChannelData(c),
    );
    let at = 44;

    for (let frame = 0; frame < frames; frame++) {
        for (let c = 0; c < channels; c++) {
            const sample = Math.max(-1, Math.min(1, data[c][frame]));
            view.setInt16(
                at,
                sample < 0 ? sample * 0x8000 : sample * 0x7fff,
                true,
            );
            at += 2;
        }
    }

    return new File([view.buffer], name, { type: 'audio/wav' });
}
