/**
 * The proxy a check's browser fetches everything through, which connects
 * only to public addresses -- never the app, the database or the other
 * containers -- unless an admin let the check onto this network.
 */

import dns from 'node:dns';
import http from 'node:http';
import net from 'node:net';

/** Whether an IPv4 address (as four numbers) is somewhere on the internet. */
function publicV4([a, b, c]) {
    return !(
        a === 0 ||
        a === 10 ||
        a === 127 ||
        a >= 224 ||
        (a === 100 && b >= 64 && b <= 127) ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 192 && b === 0 && (c === 0 || c === 2)) ||
        (a === 198 && (b === 18 || b === 19))
    );
}

export function publicAddress(ip) {
    if (net.isIPv4(ip)) {
        return publicV4(ip.split('.').map(Number));
    }

    const v6 = ip.toLowerCase();
    // An IPv4 address written as IPv6 is that address
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);

    if (mapped) {
        return publicAddress(mapped[1]);
    }

    return !(
        v6 === '::' ||
        v6 === '::1' ||
        /^f[cd]/.test(v6) ||
        /^fe[89ab]/.test(v6) ||
        v6.startsWith('ff') ||
        v6.startsWith('64:ff9b:')
    );
}

/**
 * A lookup that only ever answers with public addresses: the connection is
 * made to the very address that was checked, so a name cannot answer one way
 * when asked and another when used.
 */
function publicLookup(refused) {
    return (hostname, options, callback) =>
        dns.lookup(hostname, { all: true }, (error, found) => {
            if (
                !error &&
                found.some(({ address }) => !publicAddress(address))
            ) {
                refused.add(hostname);
                error = Object.assign(new Error(`${hostname} is not public`), {
                    code: 'ENOTPUBLIC',
                });
            }

            if (error) {
                return callback(error);
            }

            // An IPv4 address first: this network may have no way out on IPv6
            const first = found.find(({ family }) => family === 4) ?? found[0];

            return options?.all
                ? callback(null, found)
                : callback(null, first.address, first.family);
        });
}

// How the proxy marks a page it would not fetch, for the step that opened it
const REFUSED = { 'X-Check-Refused': '1' };

/**
 * A lookup for a check an admin let onto this network (`local`): any
 * address, an IPv4 one first.
 */
function anyLookup(hostname, options, callback) {
    dns.lookup(hostname, { all: true }, (error, found) => {
        if (error) {
            return callback(error);
        }

        const first = found.find(({ family }) => family === 4) ?? found[0];

        return options?.all
            ? callback(null, found)
            : callback(null, first.address, first.family);
    });
}

/**
 * The proxy a check's browser goes through for everything it fetches -- the
 * page, every redirect, what the page loads, its websockets -- so nothing it
 * does reaches this network. Answers with its address and a way to close it.
 *
 * `local`: a check an admin let onto this network (the app at its own
 * address, without the tunnel): every address is let through.
 */
export async function publicProxy(refused, local = false) {
    const lookup = local ? anyLookup : publicLookup(refused);
    const literal = (host) => {
        if (local) {
            return true;
        }

        const bare = host.replace(/^\[|\]$/g, '');

        if (net.isIP(bare) && !publicAddress(bare)) {
            refused.add(bare);

            return false;
        }

        return true;
    };

    const server = http.createServer((request, response) => {
        let target;

        try {
            target = new URL(request.url);
        } catch {
            return response.writeHead(400).end();
        }

        if (target.protocol !== 'http:' || !literal(target.hostname)) {
            return response.writeHead(403, REFUSED).end();
        }

        const onward = http.request(
            {
                host: target.hostname.replace(/^\[|\]$/g, ''),
                port: target.port || 80,
                path: `${target.pathname}${target.search}`,
                method: request.method,
                headers: request.headers,
                lookup,
                autoSelectFamily: false,
                // A page's headers can be large -- a list of what to load
                // first -- and over https they are never read here at all
                maxHeaderSize: 256 * 1024,
            },
            (answer) => {
                response.writeHead(answer.statusCode ?? 502, answer.headers);
                answer.pipe(response);
            },
        );
        onward.on('error', () => response.writeHead(403, REFUSED).end());
        request.pipe(onward);
    });

    // https and every websocket: a tunnel, to a public address only
    server.on('connect', (request, client, head) => {
        const [host, port] = request.url.split(/:(?=\d+$)/);

        if (!literal(host)) {
            return client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
        }

        const onward = net.connect(
            {
                host: host.replace(/^\[|\]$/g, ''),
                port: Number(port) || 443,
                lookup,
                // One address, waited for: trying each in turn gives each only
                // a quarter of a second, too short for a server far away
                autoSelectFamily: false,
            },
            () => {
                client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
                onward.write(head);
                onward.pipe(client);
                client.pipe(onward);
            },
        );
        onward.on('error', () => client.end('HTTP/1.1 403 Forbidden\r\n\r\n'));
        client.on('error', () => onward.destroy());
    });

    // A plain ws:// upgrade the browser sends without a tunnel: refused,
    // unless let onto this network -- a page at http://web.:8080 keeps its
    // live updates, passed on to the address it asks for as it was sent
    server.on('upgrade', (request, client, head) => {
        let target;

        try {
            target = new URL(request.url);
        } catch {
            return client.destroy();
        }

        if (!local || !['http:', 'ws:'].includes(target.protocol)) {
            return client.destroy();
        }

        const onward = net.connect(
            {
                host: target.hostname.replace(/^\[|\]$/g, ''),
                port: Number(target.port) || 80,
                lookup,
                autoSelectFamily: false,
            },
            () => {
                const lines = [
                    `${request.method} ${target.pathname}${target.search} HTTP/1.1`,
                ];

                for (let at = 0; at < request.rawHeaders.length; at += 2) {
                    lines.push(
                        `${request.rawHeaders[at]}: ${request.rawHeaders[at + 1]}`,
                    );
                }

                onward.write(`${lines.join('\r\n')}\r\n\r\n`);
                onward.write(head);
                onward.pipe(client);
                client.pipe(onward);
            },
        );
        onward.on('error', () => client.destroy());
        client.on('error', () => onward.destroy());
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

    return {
        address: `http://127.0.0.1:${server.address().port}`,
        close: () =>
            new Promise((resolve) => {
                server.closeAllConnections?.();
                server.close(resolve);
            }),
    };
}
