// A board's serial line against the pretend ESP32 running Zyrenn's sketch
// (tests/e2e/fake-esp32.js): lines heard, lines sent, its Wi-Fi given to
// it and never shown.
import { beforeAll, describe, expect, it } from 'vitest';
import type { SerialPortLike } from '@/lib/webSerial';
import { joinLine, openBoard, shownSent, wifiProblem } from './boardSerial';

type Fake = {
    makePort(options?: { name?: string; running?: boolean }): SerialPortLike & {
        board: {
            heard: string[];
            wifi: { name: string; password: string } | null;
        };
    };
};

let fake: Fake;

beforeAll(async () => {
    // @ts-expect-error plain JavaScript, shared with the browser suites
    await import('../../../../../tests/e2e/fake-esp32.js');
    fake = (globalThis as unknown as { fakeEsp32: Fake }).fakeEsp32;
});

const until = async (yes: () => boolean) => {
    for (let i = 0; i < 200 && !yes(); i++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
};

describe('openBoard', () => {
    it('hears its lines, sends it lines, and gives it its Wi-Fi', async () => {
        const port = fake.makePort({ running: true });
        const heard: string[] = [];
        const board = await openBoard(port, (line) => heard.push(line));

        if (typeof board === 'string') {
            throw new Error(board);
        }

        await board.send('status');
        await until(() => heard.some((line) => line.startsWith('status:')));
        expect(heard).toContain(
            'status: wifi not joined , zyrenn not logged in (state -1)',
        );

        await board.send(joinLine(' Home 5G ', 'secret pass'));
        await until(() => heard.includes('zyrenn: logged in'));
        expect(port.board.wifi).toEqual({
            name: 'Home 5G',
            password: 'secret pass',
        });
        expect(heard.join('\n')).not.toContain('secret pass');

        await board.close();
        expect(await board.ended).toBe('');
    });

    it('says why a port in use won’t open', async () => {
        const port = fake.makePort({ running: true });
        await port.open({ baudRate: 115200 });

        expect(await openBoard(port, () => {})).toMatch(/open already/);
    });
});

describe('the Wi-Fi it is given', () => {
    it('is checked, and its password never shown', () => {
        expect(wifiProblem('', '')).not.toBe('');
        expect(wifiProblem('a|b', 'password1')).toMatch(/without \|/);
        expect(wifiProblem('Home', 'short')).toMatch(/8 letters/);
        expect(wifiProblem('Cafe', '')).toBe('');
        expect(wifiProblem('Home', 'longenough')).toBe('');
        expect(shownSent(joinLine('Home', 'longenough'))).toBe(
            'join Home | ••••••••',
        );
        expect(shownSent('status')).toBe('status');
    });
});
