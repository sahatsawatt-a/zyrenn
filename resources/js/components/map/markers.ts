import { Marker } from 'maplibre-gl';
import type { Map as MapLibreMap } from 'maplibre-gl';

// The pins the maps pages put down: the place being looked at, the ends of
// a route, hotels and airports.

const glyph = (label: string) =>
    label === 'plane'
        ? // A small plane, drawn rather than typed, so it looks the same everywhere
          '<path transform="translate(7.5 7.5) scale(0.62)" d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z" fill="#fff"/>'
        : label
          ? `<text x="15" y="19.5" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12.5" font-weight="700" fill="#fff">${label}</text>`
          : '<circle cx="15" cy="15" r="5" fill="#fff"/>';

/** A teardrop pin in a colour, with a letter, a plane, or a dot in it. */
export function pin(color: string, label = ''): Marker {
    const element = document.createElement('div');
    element.className = 'drop-shadow-md';
    element.innerHTML = `<svg width="30" height="40" viewBox="0 0 30 40"><path d="M15 0C6.7 0 0 6.7 0 15c0 11.3 15 25 15 25s15-13.7 15-25C30 6.7 23.3 0 15 0z" fill="${color}" stroke="#fff" stroke-width="2"/>${glyph(label)}</svg>`;

    return new Marker({ element, anchor: 'bottom' });
}

/** Puts a pin at a place on the map, or takes it off when there is none. */
export function placePin(
    marker: Marker,
    map: MapLibreMap | null,
    at: { lat: number; lng: number } | null,
) {
    if (at && map) {
        marker.setLngLat([at.lng, at.lat]).addTo(map);
    } else {
        marker.remove();
    }
}

/**
 * A saved place's photo as a round bubble over its dot, ringed in its list's
 * colour; the dot and the name under it stay in sight. A click opens it.
 */
export function photoPin(
    src: string,
    color: string,
    name: string,
    open: () => void,
): Marker {
    // MapLibre moves the marker by its transform, so the button that grows
    // under the pointer is inside it, not it
    const element = document.createElement('div');
    const button = document.createElement('button');
    button.type = 'button';
    button.className =
        'block size-11 cursor-pointer overflow-hidden rounded-full border-[3px] bg-white shadow-md transition-transform hover:scale-110';
    button.style.borderColor = color;
    button.title = name;
    button.setAttribute('aria-label', name);
    button.dataset.test = 'photo-pin';

    const picture = document.createElement('img');
    picture.src = src;
    picture.alt = '';
    picture.loading = 'lazy';
    picture.referrerPolicy = 'no-referrer';
    picture.className = 'size-full object-cover';
    button.append(picture);
    element.append(button);

    // A marker sits in the map's own box: kept from reaching the map's click
    button.addEventListener('click', (event) => {
        event.stopPropagation();
        open();
    });

    return new Marker({ element, anchor: 'bottom', offset: [0, -7] });
}
