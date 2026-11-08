// A thing on the app's MQTT broker as a Link (link.ts, #147): the control
// panel and the Things page send it messages on things/<ref>/in and hear it
// on things/<ref>/out, over a websocket through the app's own address
// (nginx's /mqtt). Each time it connects the page asks the app for a
// short-lived login for this thing alone; a dropped connection is tried
// again, a little later each time, with a fresh one.
// The browser's build of mqtt has only a default export
import mqtt from 'mqtt';
import type { IClientOptions, MqttClient } from 'mqtt';
import { ref } from 'vue';
import type { Ref } from 'vue';
import { messageOf } from '@/features/things/link';
import type {
    FromRobot,
    Link,
    LinkState,
    ToRobot,
} from '@/features/things/link';
import { xsrfToken } from '@/lib/utils';
import { token as tokenRoute } from '@/routes/things';

/** What the app gives a page to log in to the broker with (Broker::token). */
export type BrokerLogin = {
    path: string;
    username: string;
    password: string;
    expires_at: string;
    // Whether this person may tell the thing what to do, or only hear it
    tell: boolean;
};

/** The app said no for good: trying again won't change it. */
class Refused extends Error {}

export type ThingLinkOptions = {
    // Each a stand-in, for tests
    login?: (thing: string) => Promise<BrokerLogin>;
    connect?: (url: string, options: IClientOptions) => MqttClient;
    url?: (path: string) => string;
};

export type ThingLink = Link & {
    // Whether what is sent goes anywhere: false for a project's viewer
    canTell: Ref<boolean>;
};

/** How long to wait before each try again, in ms; the last for every one after. */
export const WAITS = [1000, 2000, 5000, 10000, 15000];

async function askLogin(thing: string): Promise<BrokerLogin> {
    const route = tokenRoute(thing);
    let answer: Response;

    try {
        answer = await fetch(route.url, {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                'X-XSRF-TOKEN': xsrfToken(),
            },
        });
    } catch {
        throw new Error('The app can’t be reached.');
    }

    if (answer.status === 403 || answer.status === 404) {
        throw new Refused('This thing isn’t yours to reach.');
    }

    if (answer.status === 503) {
        throw new Refused('There’s no MQTT broker on this machine yet.');
    }

    if (!answer.ok) {
        throw new Error(`The app couldn’t give a login (${answer.status}).`);
    }

    return answer.json();
}

const addressOf = (path: string) =>
    `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}`;

/** Why the broker would not have it, said for a person. */
function said(error: Error & { code?: number }): string {
    if (error.code === 4 || error.code === 5) {
        return 'The broker turned the login down.';
    }

    if (error.code === 3) {
        return 'The broker couldn’t ask the app who you are.';
    }

    return 'The broker can’t be reached.';
}

export function thingLink(
    thing: string,
    options: ThingLinkOptions = {},
): ThingLink {
    const login = options.login ?? askLogin;
    const connectTo =
        options.connect ??
        ((url: string, given: IClientOptions) => mqtt.connect(url, given));
    const urlOf = options.url ?? addressOf;
    const inTopic = `things/${thing}/in`;
    const outTopic = `things/${thing}/out`;

    const state = ref<LinkState>('connecting');
    const problem = ref('');
    const canTell = ref(false);
    const hearers = new Set<(message: FromRobot) => void>();
    let client: MqttClient | null = null;
    let closed = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const again = () => {
        if (closed || timer !== null) {
            return;
        }

        timer = setTimeout(
            () => {
                timer = null;
                void open();
            },
            WAITS[Math.min(tries, WAITS.length - 1)],
        );
        tries++;
    };

    async function open() {
        if (closed) {
            return;
        }

        state.value = problem.value ? 'error' : 'connecting';

        let given: BrokerLogin;

        try {
            given = await login(thing);
        } catch (error) {
            state.value = 'error';
            problem.value = (error as Error).message;

            if (!(error instanceof Refused)) {
                again();
            }

            return;
        }

        if (closed) {
            return;
        }

        canTell.value = given.tell;

        const opened = connectTo(urlOf(given.path), {
            username: given.username,
            password: given.password,
            // Tried again here, with a fresh login: the one given runs out
            reconnectPeriod: 0,
            connectTimeout: 10_000,
            clean: true,
        });

        client = opened;

        opened.on('connect', () => {
            tries = 0;
            problem.value = '';
            state.value = 'open';
            opened.subscribe(outTopic, { qos: 0 });
        });

        opened.on('message', (topic, payload) => {
            const message =
                topic === outTopic ? messageOf(payload.toString()) : null;

            if (message) {
                hearers.forEach((hear) => hear(message));
            }
        });

        opened.on('error', (error) => {
            problem.value = said(error as Error & { code?: number });
        });

        opened.on('close', () => {
            if (client !== opened) {
                return;
            }

            client = null;

            if (closed) {
                state.value = 'closed';

                return;
            }

            if (!problem.value) {
                problem.value = 'The connection dropped; joining again.';
            }

            state.value = 'error';
            again();
        });
    }

    void open();

    return {
        kind: 'thing',
        state,
        problem,
        canTell,
        send(message: ToRobot) {
            if (!canTell.value) {
                problem.value =
                    'You can watch this thing, not tell it what to do.';

                return;
            }

            if (client && state.value === 'open') {
                client.publish(inTopic, JSON.stringify(message), { qos: 0 });
            }
        },
        listen(hear) {
            hearers.add(hear);

            return () => hearers.delete(hear);
        },
        close() {
            closed = true;

            if (timer !== null) {
                clearTimeout(timer);
                timer = null;
            }

            hearers.clear();

            const was = client;

            client = null;
            was?.end(true);
            state.value = 'closed';
        },
    };
}
