import { EventEmitter } from 'node:events';
import type { MqttClient } from 'mqtt';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FromRobot } from '@/features/things/link';
import { thingLink, WAITS } from '@/features/things/mqttLink';
import type { BrokerLogin } from '@/features/things/mqttLink';

// A broker connection that does what the test says: what it was given, what
// was subscribed to and published, and the broker's side played by hand.
class FakeClient extends EventEmitter {
    subscribed: string[] = [];
    published: [string, string][] = [];
    ended = false;

    constructor(
        public url: string,
        public options: Record<string, unknown>,
    ) {
        super();
    }

    subscribe(topic: string) {
        this.subscribed.push(topic);

        return this;
    }

    publish(topic: string, payload: string) {
        this.published.push([topic, payload]);

        return this;
    }

    end() {
        this.ended = true;
        this.emit('close');

        return this;
    }
}

const login = (password: string, tell = true): BrokerLogin => ({
    path: '/mqtt',
    username: 'web',
    password,
    expires_at: '2026-11-06T10:00:00Z',
    tell,
});

function linked(tell = true) {
    const clients: FakeClient[] = [];
    let n = 0;
    const link = thingLink('k3x9m2p7qa', {
        login: async () => login(`token-${++n}`, tell),
        url: (path) => `wss://zyrenn.test${path}`,
        connect: (url, options) => {
            const client = new FakeClient(
                url,
                options as Record<string, unknown>,
            );

            clients.push(client);

            return client as unknown as MqttClient;
        },
    });

    return { link, clients };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
    vi.useRealTimers();
});

describe('a thing on the broker', () => {
    it('logs in with the app’s token, hears the thing and tells it', async () => {
        const { link, clients } = linked();
        const heard: FromRobot[] = [];

        link.listen((message) => heard.push(message));
        await settle();

        const [client] = clients;

        expect(client.url).toBe('wss://zyrenn.test/mqtt');
        expect(client.options).toMatchObject({
            username: 'web',
            password: 'token-1',
            reconnectPeriod: 0,
        });
        expect(link.state.value).toBe('connecting');

        client.emit('connect');
        expect(link.state.value).toBe('open');
        expect(client.subscribed).toEqual(['things/k3x9m2p7qa/out']);

        client.emit(
            'message',
            'things/k3x9m2p7qa/out',
            Buffer.from('{"joints":{"arm":90}}'),
        );
        // Not JSON, and not the thing's: neither is heard
        client.emit('message', 'things/k3x9m2p7qa/out', Buffer.from('booting'));
        client.emit(
            'message',
            'things/other/out',
            Buffer.from('{"joints":{"arm":1}}'),
        );
        expect(heard).toEqual([{ joints: { arm: 90 } }]);

        link.send({ set: { arm: 45 } });
        expect(client.published).toEqual([
            ['things/k3x9m2p7qa/in', '{"set":{"arm":45}}'],
        ]);

        link.close();
        expect(client.ended).toBe(true);
        expect(link.state.value).toBe('closed');
    });

    it('joins again with a fresh login when the connection drops', async () => {
        vi.useFakeTimers();
        const { link, clients } = linked();

        await vi.advanceTimersByTimeAsync(0);
        clients[0].emit('connect');
        clients[0].emit('close');
        expect(link.state.value).toBe('error');
        expect(link.problem.value).not.toBe('');

        await vi.advanceTimersByTimeAsync(WAITS[0]);
        expect(clients).toHaveLength(2);
        expect(clients[1].options.password).toBe('token-2');

        clients[1].emit('connect');
        expect(link.state.value).toBe('open');
        expect(link.problem.value).toBe('');
        link.close();
    });

    it('sends nothing for someone who may only watch', async () => {
        const { link, clients } = linked(false);

        await settle();
        clients[0].emit('connect');
        link.send({ set: { arm: 1 } });

        expect(clients[0].published).toEqual([]);
        expect(link.canTell.value).toBe(false);
        expect(link.problem.value).toMatch(/watch/);
        link.close();
    });
});
