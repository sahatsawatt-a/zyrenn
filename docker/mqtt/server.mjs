// The MQTT broker things talk to the app through (#147). Boards on the
// network log in on TCP 1883 with their ref and secret; a browser logs in on
// the websocket (8083, behind nginx at /mqtt) with a short-lived token the
// app gave it. Every login is asked of the app, which answers what it may
// publish and subscribe to: a thing says things on things/<ref>/out and is
// told things on things/<ref>/in; a browser the other way round.
//
// What things say is passed on to the app (POST /internal/things/heard),
// which keeps the last of it and starts workflows; the app tells things
// what to do through this server's own POST /publish, on the compose
// network only. Nothing is kept here: no retained messages, no sessions.
import { createServer as createHttp } from 'node:http';
import { createServer as createTcp } from 'node:net';
import { Aedes } from 'aedes';
import { WebSocketServer, createWebSocketStream } from 'ws';
import {
    MOST_BYTES,
    readMessage,
    relay,
    saidBy,
    toldTo,
    topicAllowed,
} from './access.mjs';

const APP = (process.env.THINGS_APP_URL || 'http://web:8080').replace(
    /\/$/,
    '',
);
const KEY = process.env.THINGS_BROKER_KEY || '';
const TCP_PORT = Number(process.env.MQTT_PORT || 1883);
const HTTP_PORT = Number(process.env.MQTT_HTTP_PORT || 8083);

if (KEY === '') {
    console.error('THINGS_BROKER_KEY is not set: nobody could log in.');
    process.exit(1);
}

/** Ask the app something; its JSON answer. */
async function ask(path, body, ms = 8000) {
    const answer = await fetch(`${APP}${path}`, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            accept: 'application/json',
            'x-things-key': KEY,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(ms),
    });

    if (!answer.ok) {
        throw new Error(`${path} answered ${answer.status}`);
    }

    return answer.json();
}

const told = (path, body, ms) =>
    ask(path, body, ms).catch((error) =>
        console.error(`${path}: ${error.message}`),
    );

const broker = await Aedes.createBroker({
    drainTimeout: 30000,
    maxClientsIdLength: 64,
});

const refused = (code, words) =>
    Object.assign(new Error(words), { returnCode: code });

broker.authenticate = (client, username, password, done) => {
    ask('/internal/things/auth', {
        username: username ?? '',
        password: password ? password.toString('utf8') : '',
    })
        .then((answer) => {
            if (!answer?.ok) {
                // A wrong secret waits a moment, so secrets aren't guessed quickly
                setTimeout(
                    () => done(refused(4, 'Wrong ref or secret'), false),
                    1000,
                );

                return;
            }

            client.zyrenn = {
                who: answer.who,
                ref: answer.ref,
                publish: answer.publish ?? [],
                subscribe: answer.subscribe ?? [],
            };
            done(null, true);
        })
        .catch((error) => {
            console.error(`login: ${error.message}`);
            done(refused(3, 'The app could not be asked'), false);
        });
};

broker.authorizePublish = (client, packet, done) => {
    if (!client?.zyrenn || !topicAllowed(client.zyrenn.publish, packet.topic)) {
        return done(new Error(`Not yours to publish to: ${packet.topic}`));
    }

    if (packet.payload && packet.payload.length > MOST_BYTES) {
        return done(new Error('Too big'));
    }

    // Nothing is kept for later
    packet.retain = false;
    done(null);
};

broker.authorizeSubscribe = (client, subscription, done) => {
    done(
        null,
        client?.zyrenn &&
            topicAllowed(client.zyrenn.subscribe, subscription.topic)
            ? subscription
            : null,
    );
};

// What things say, on to the app
// (one at a time for each thing, given longer: a busy app is slow, not gone)
const passOn = relay({
    every: 1000,
    send: (ref, message) =>
        told('/internal/things/heard', { ref, message }, 20000),
});

broker.on('publish', (packet, client) => {
    if (client?.zyrenn?.who !== 'thing') {
        return;
    }

    const ref = saidBy(packet.topic);
    const message =
        ref === client.zyrenn.ref ? readMessage(packet.payload) : null;

    if (message) {
        passOn.hear(ref, message);
    }
});

// Whether a thing is on: logged in once or more
const on = new Map();

broker.on('clientReady', (client) => {
    if (client.zyrenn?.who === 'thing') {
        const ref = client.zyrenn.ref;

        on.set(ref, (on.get(ref) ?? 0) + 1);
        void told('/internal/things/seen', { ref, online: true });
    }
});

broker.on('clientDisconnect', (client) => {
    if (client.zyrenn?.who === 'thing') {
        const ref = client.zyrenn.ref;
        const left = Math.max(0, (on.get(ref) ?? 1) - 1);

        if (left === 0) {
            on.delete(ref);
            passOn.forget(ref);
            void told('/internal/things/seen', { ref, online: false });
        } else {
            on.set(ref, left);
        }
    }
});

broker.on('clientError', (client, error) =>
    console.error(`${client?.zyrenn?.ref ?? client?.id}: ${error.message}`),
);

// Boards on the network
createTcp(broker.handle).listen(TCP_PORT, () =>
    console.log(`MQTT on ${TCP_PORT}`),
);

// The app's own calls, and browsers' websockets
const readBody = (request) =>
    new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;

        request.on('data', (chunk) => {
            size += chunk.length;

            if (size > 64 * 1024) {
                reject(new Error('Too big'));
                request.destroy();
            } else {
                chunks.push(chunk);
            }
        });
        request.on('end', () =>
            resolve(Buffer.concat(chunks).toString('utf8')),
        );
        request.on('error', reject);
    });

const answer = (response, status, body) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
};

const http = createHttp(async (request, response) => {
    if (request.method === 'GET' && request.url === '/health') {
        return answer(response, 200, { ok: true, things: on.size });
    }

    if (request.method !== 'POST' || request.url !== '/publish') {
        return answer(response, 404, { error: 'Not here' });
    }

    if (request.headers['x-things-key'] !== KEY) {
        return answer(response, 403, { error: 'Wrong key' });
    }

    let body;

    try {
        body = JSON.parse(await readBody(request));
    } catch {
        return answer(response, 422, { error: 'Not JSON' });
    }

    if (
        !toldTo(body?.topic) ||
        !body.message ||
        typeof body.message !== 'object' ||
        Array.isArray(body.message)
    ) {
        return answer(response, 422, {
            error: 'A thing\'s "in" topic and a JSON object, please',
        });
    }

    const payload = Buffer.from(JSON.stringify(body.message));

    if (payload.length > MOST_BYTES) {
        return answer(response, 422, { error: 'Too big' });
    }

    broker.publish(
        {
            cmd: 'publish',
            topic: body.topic,
            payload,
            qos: 0,
            retain: false,
            dup: false,
        },
        (error) =>
            error
                ? answer(response, 500, { error: error.message })
                : answer(response, 200, {
                      ok: true,
                      on: on.has(body.topic.split('/')[1]),
                  }),
    );
});

const sockets = new WebSocketServer({ server: http });

sockets.on('connection', (socket, request) =>
    broker.handle(createWebSocketStream(socket), request),
);

http.listen(HTTP_PORT, () => console.log(`HTTP and websocket on ${HTTP_PORT}`));

const stop = () => broker.close(() => process.exit(0));

process.on('SIGTERM', stop);
process.on('SIGINT', stop);
