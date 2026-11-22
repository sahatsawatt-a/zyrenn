// What the broker decides by itself (npx vitest run docker/mqtt).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
    isReadings,
    readMessage,
    relay,
    saidBy,
    toldTo,
    topicAllowed,
} from './access.mjs';

test('a login uses only the topics it was given, by name', () => {
    const thing = ['things/k3x9m2p7qa/out'];

    assert.ok(topicAllowed(thing, 'things/k3x9m2p7qa/out'));
    assert.ok(!topicAllowed(thing, 'things/k3x9m2p7qa/in'));
    assert.ok(!topicAllowed(thing, 'things/+/out'));
    assert.ok(!topicAllowed(thing, 'things/#'));
    assert.ok(!topicAllowed(undefined, 'things/k3x9m2p7qa/out'));
});

test('which thing said it, and where the app may publish', () => {
    assert.equal(saidBy('things/k3x9m2p7qa/out'), 'k3x9m2p7qa');
    assert.equal(saidBy('things/k3x9m2p7qa/in'), null);
    assert.equal(saidBy('things/../out'), null);
    assert.ok(toldTo('things/k3x9m2p7qa/in'));
    assert.ok(!toldTo('things/k3x9m2p7qa/out'));
    assert.ok(!toldTo('$SYS/things/k3x9m2p7qa/in'));
});

test('only a JSON object is a message', () => {
    assert.deepEqual(readMessage(Buffer.from('{"sensors":{"light":0.5}}')), {
        sensors: { light: 0.5 },
    });
    assert.equal(readMessage(Buffer.from('[1,2]')), null);
    assert.equal(readMessage(Buffer.from('hello')), null);
    assert.equal(readMessage(Buffer.alloc(0)), null);
    assert.equal(
        readMessage(Buffer.from(`{"a":"${'x'.repeat(17000)}"}`)),
        null,
    );
    assert.ok(isReadings({ joints: {}, sensors: {} }));
    assert.ok(isReadings({ sensors: { soil: 0.4 }, relay: 1 }));
    assert.ok(!isReadings({ sensors: {}, event: 'button' }));
});

test('readings go on at most once a second, the latest; news at once', () => {
    let clock = 0;
    const timers = [];
    const sent = [];
    const passOn = relay({
        every: 1000,
        send: (ref, message) => sent.push([ref, message]),
        now: () => clock,
        later: (run, ms) => timers.push({ run, at: clock + ms }) - 1,
        cancel: (index) => (timers[index] = null),
    });
    const tick = (to) => {
        clock = to;
        timers.forEach((timer, index) => {
            if (timer && timer.at <= clock) {
                timers[index] = null;
                timer.run();
            }
        });
    };

    passOn.hear('a', { sensors: { light: 0.1 } });
    tick(200);
    passOn.hear('a', { sensors: { light: 0.2 } });
    tick(400);
    passOn.hear('a', { sensors: { light: 0.3 } });
    // Another thing has its own turn
    passOn.hear('b', { sensors: { light: 0.9 } });
    assert.deepEqual(sent, [
        ['a', { sensors: { light: 0.1 } }],
        ['b', { sensors: { light: 0.9 } }],
    ]);

    // The latest, when its turn comes
    tick(1000);
    assert.deepEqual(sent.at(-1), ['a', { sensors: { light: 0.3 } }]);
    assert.equal(sent.length, 3);

    // News doesn't wait
    tick(1100);
    passOn.hear('a', { event: 'button' });
    assert.deepEqual(sent.at(-1), ['a', { event: 'button' }]);

    // A thing gone leaves nothing waiting
    tick(1200);
    passOn.hear('a', { sensors: { light: 0.4 } });
    passOn.forget('a');
    tick(5000);
    assert.equal(sent.length, 4);
});

test('readings wait while the last of them is still on its way to the app', async () => {
    let clock = 0;
    const timers = [];
    const sent = [];
    const answers = [];
    const passOn = relay({
        every: 1000,
        send: (ref, message) => {
            sent.push([ref, message]);

            return new Promise((done) => answers.push(done));
        },
        now: () => clock,
        later: (run, ms) => timers.push({ run, at: clock + ms }) - 1,
        cancel: (index) => (timers[index] = null),
    });
    const tick = (to) => {
        clock = to;
        timers.forEach((timer, index) => {
            if (timer && timer.at <= clock) {
                timers[index] = null;
                timer.run();
            }
        });
    };
    const settled = () => new Promise((done) => setImmediate(done));

    passOn.hear('a', { sensors: { soil: 0.1 } });
    // The app is slow: seconds go by, readings keep coming, none is sent
    tick(1500);
    passOn.hear('a', { sensors: { soil: 0.2 } });
    tick(3000);
    passOn.hear('a', { sensors: { soil: 0.3 } });
    tick(9000);
    assert.equal(sent.length, 1);

    // It answers: the latest goes, once
    answers[0]();
    await settled();
    tick(9000);
    assert.deepEqual(sent.at(-1), ['a', { sensors: { soil: 0.3 } }]);
    assert.equal(sent.length, 2);

    // News doesn't wait for it
    passOn.hear('a', { event: 'button' });
    assert.deepEqual(sent.at(-1), ['a', { event: 'button' }]);
});
