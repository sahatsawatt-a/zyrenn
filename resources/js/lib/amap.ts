// AMap (高德地图) links that open the app at once on a phone. Notes and trips keep
// AMap's web links (uri.amap.com), which work anywhere. On a phone that page
// only offers the app, a second tap away, so a tap on one is turned into the
// app's own link instead: the same place, search or route. iOS gets
// iosamap://. Android gets an intent:// for the AMap app, with the web page as
// Chrome's fallback when the app isn't there.

import { toast } from 'vue-sonner';

const SOURCE = 'zyrenn';

type Phone = 'ios' | 'android' | null;

/** Which phone a page is on, by its user agent: iPadOS says Macintosh, so touch too. */
export const phoneOf = (agent: string, touchPoints = 0): Phone => {
    if (
        /iPhone|iPad|iPod/.test(agent) ||
        (/Macintosh/.test(agent) && touchPoints > 1)
    ) {
        return 'ios';
    }

    return /Android/.test(agent) ? 'android' : null;
};

/**
 * AMap's web link to a place by its position (WGS84, as OpenStreetMap and the
 * app's own maps keep it: AMap shifts it onto its map) and name.
 */
export const amapPlaceLink = (lat: number, lng: number, name = '') =>
    `https://uri.amap.com/marker?${new URLSearchParams({
        position: `${lng},${lat}`,
        ...(name ? { name } : {}),
        coordinate: 'wgs84',
        callnative: '1',
        src: SOURCE,
    })}`;

// The web link's way of travelling, as the app numbers it
const TRAVEL: Record<string, string> = {
    car: '0',
    bus: '1',
    walk: '2',
    ride: '3',
};

/** "lng,lat[,name]" as AMap's web links write a point. */
const pointOf = (text: string | null) => {
    const [lng, lat, ...name] = (text ?? '').split(',');

    return lng && lat && !Number.isNaN(+lng) && !Number.isNaN(+lat)
        ? { lng, lat, name: name.join(',') }
        : null;
};

/**
 * The AMap app's own link for an AMap web link, on the phone given: a place
 * (marker), a search (search) or a route (navigation). Null for any other link,
 * an AMap link it can't turn, or a computer.
 */
export const amapAppLink = (href: string, phone: Phone): string | null => {
    let url: URL;

    try {
        url = new URL(href);
    } catch {
        return null;
    }

    if (!phone || url.hostname !== 'uri.amap.com') {
        return null;
    }

    const q = url.searchParams;
    // Points not on AMap's own (GCJ-02) map are shifted onto it by the app
    const dev =
        q.get('coordinate') === 'gaode' ? '0' : q.get('coordinate') ? '1' : '0';
    let path: string;
    let params: Record<string, string>;

    switch (url.pathname.replace(/\/$/, '')) {
        case '/marker': {
            const at = pointOf(q.get('position'));

            if (!at) {
                return null;
            }

            path = 'viewMap';
            params = {
                poiname: q.get('name') || at.name || '',
                lat: at.lat,
                lon: at.lng,
                dev,
            };
            break;
        }

        case '/search': {
            const keyword = q.get('keyword');

            if (!keyword) {
                return null;
            }

            const city = q.get('city');
            // The app searches around the person; a city named goes into the words
            const words =
                city && !keyword.includes(city)
                    ? `${city} ${keyword}`
                    : keyword;
            path = 'poi';
            params =
                phone === 'ios'
                    ? { name: words, dev: '0' }
                    : { keywords: words, dev: '0' };
            break;
        }

        case '/navigation': {
            const to = pointOf(q.get('to'));

            if (!to) {
                return null;
            }

            const from = pointOf(q.get('from'));
            path = phone === 'ios' ? 'path' : 'route/plan/';
            params = {
                ...(from
                    ? { slat: from.lat, slon: from.lng, sname: from.name }
                    : {}),
                dlat: to.lat,
                dlon: to.lng,
                dname: to.name,
                dev,
                t: TRAVEL[q.get('mode') ?? ''] ?? '1',
            };
            break;
        }

        default:
            return null;
    }

    const query = new URLSearchParams({
        sourceApplication: SOURCE,
        ...params,
    }).toString();

    return phone === 'ios'
        ? `iosamap://${path}?${query}`
        : `intent://${path}?${query}#Intent;scheme=androidamap;package=com.autonavi.minimap;` +
              `S.browser_fallback_url=${encodeURIComponent(href)};end`;
};

/**
 * Follows a link a person tapped, in a new tab -- unless it is an AMap link on
 * a phone, which opens the AMap app instead. On an iPhone without the app
 * nothing would happen, so after a moment a note offers the web page.
 */
export const openOutside = (href: string) => {
    const app = amapAppLink(
        href,
        phoneOf(navigator.userAgent, navigator.maxTouchPoints),
    );

    if (!app) {
        window.open(href, '_blank', 'noopener,noreferrer');

        return;
    }

    window.location.href = app;

    if (app.startsWith('iosamap:')) {
        // Gone to the app: the page is hidden, and nothing more is said
        window.setTimeout(() => {
            if (document.visibilityState === 'visible') {
                toast('AMap didn’t open', {
                    description: 'Is the AMap (高德地图) app installed?',
                    action: {
                        label: 'Open the web page',
                        onClick: () =>
                            window.open(href, '_blank', 'noopener,noreferrer'),
                    },
                });
            }
        }, 2000);
    }
};

/** For a link's own click: an AMap link on a phone goes to the app; true when it did. */
export const openedInApp = (event: MouseEvent, href: string) => {
    if (
        !amapAppLink(
            href,
            phoneOf(navigator.userAgent, navigator.maxTouchPoints),
        )
    ) {
        return false;
    }

    event.preventDefault();
    openOutside(href);

    return true;
};
