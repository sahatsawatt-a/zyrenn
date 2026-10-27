/**
 * The Android devices' service, asked only by the app on the compose
 * network (App\Support\Device\Android). It owns the one adb server for the
 * machine's USB devices -- listening on 5037 for any other tool too, which
 * points ADB_SERVER_SOCKET at it rather than starting its own and fighting
 * over the USB.
 *
 *   GET  /healthz           ready, and the adb server with it
 *   GET  /devices           the devices: model, Android, screen, battery, USB or Wi-Fi
 *   POST /connect           {address, code?}: a device on the Wi-Fi, paired first with a code
 *   POST /look              {device}: what is on its screen, and a picture of it
 *   POST /check             {device, steps, pace, captions, record, token, limits, logTag}
 *   POST /check/stop        {token}: stop it after the step in hand
 *   POST /live              {device, steps}: hold the device to build a check on, step by step;
 *                           /live/<id>/step {step} does one more there; /live/<id>/close lets it go
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import { adb, devices } from './adb.mjs';
import {
    closeLive,
    look,
    openLive,
    runCheck,
    stepLive,
    stopCheck,
} from './device.mjs';

const PORT = 3000;

// ------------------------------------------------------------------ The adb server

let server = null;

/** adb's server, kept running: started again if it ever ends. */
function serve() {
    server = spawn('adb', ['-a', '-P', '5037', 'nodaemon', 'server'], {
        stdio: ['ignore', 'inherit', 'inherit'],
    });
    server.on('exit', (code) => {
        console.error(`the adb server ended (${code}); starting it again`);
        server = null;
        setTimeout(serve, 2000);
    });
}

serve();

// ------------------------------------------------------------------ Answering

function answer(res, status, body) {
    const out = JSON.stringify(body);
    res.writeHead(status, {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(out),
    });
    res.end(out);
}

async function readBody(req) {
    const chunks = [];
    let size = 0;

    for await (const chunk of req) {
        size += chunk.length;

        if (size > 4 * 1024 * 1024) {
            throw Object.assign(new Error('the request is too big'), {
                status: 413,
            });
        }

        chunks.push(chunk);
    }

    const text = Buffer.concat(chunks).toString('utf8');

    try {
        return JSON.parse(text || '{}');
    } catch {
        throw Object.assign(new Error('body is not valid JSON'), {
            status: 400,
        });
    }
}

const ADDRESS = /^[\w.-]+:\d{2,5}$/;

async function connect(body) {
    const address = String(body?.address ?? '').trim();

    if (!ADDRESS.test(address)) {
        throw Object.assign(
            new Error(
                "Give the device's address as its Wi-Fi debugging screen shows it: 192.168.1.20:41235.",
            ),
            { status: 422 },
        );
    }

    if (body?.code) {
        const said = String(
            await adb(
                null,
                ['pair', address, String(body.code).replace(/\D/g, '')],
                { timeout: 20000 },
            ).catch((error) => error.message),
        );

        if (!/Successfully paired/i.test(said)) {
            throw Object.assign(
                new Error(`It was not paired: ${said.trim()}`),
                { status: 422 },
            );
        }

        return { paired: true, said: said.trim() };
    }

    const said = String(
        await adb(null, ['connect', address], { timeout: 20000 }).catch(
            (error) => error.message,
        ),
    );

    if (!/connected to/i.test(said) || /failed|cannot/i.test(said)) {
        throw Object.assign(new Error(`It did not connect: ${said.trim()}`), {
            status: 422,
        });
    }

    return { connected: true, said: said.trim() };
}

http.createServer(async (req, res) => {
    const path = new URL(req.url, 'http://android').pathname;

    try {
        if (req.method === 'GET' && path === '/healthz') {
            return answer(res, server ? 200 : 503, { ok: Boolean(server) });
        }

        if (req.method === 'GET' && path === '/devices') {
            return answer(res, 200, { devices: await devices() });
        }

        const living = /^\/live(?:\/([0-9a-f-]{36})\/(step|close))?$/.exec(
            path,
        );

        if (
            req.method !== 'POST' ||
            (!living &&
                !['/connect', '/look', '/check', '/check/stop'].includes(path))
        ) {
            return answer(res, 404, {
                error: `no route for ${req.method} ${path}`,
            });
        }

        const body = await readBody(req);

        if (living) {
            const [, id, what] = living;

            return answer(
                res,
                200,
                !id
                    ? await openLive(body)
                    : what === 'step'
                      ? await stepLive(id, body)
                      : (await closeLive(id), { ok: true }),
            );
        }

        switch (path) {
            case '/connect':
                return answer(res, 200, await connect(body));
            case '/look':
                return answer(res, 200, await look(body));
            case '/check/stop':
                return answer(res, 200, {
                    ok: true,
                    running: stopCheck(String(body?.token ?? '')),
                });
            default:
                return answer(res, 200, await runCheck(body));
        }
    } catch (error) {
        if (!error.status) {
            console.error(error);
        }

        return answer(res, error.status ?? 500, { error: error.message });
    }
}).listen(PORT, () => console.log(`android: listening on ${PORT}`));
