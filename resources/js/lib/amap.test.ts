import { describe, expect, it } from 'vitest';
import { amapAppLink, amapPlaceLink, phoneOf } from './amap';

const IPHONE =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const ANDROID =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Mobile Safari/537.36';

const marker =
    'https://uri.amap.com/marker?position=121.4704658%2C31.2363739&name=M%26M%27S%20%E4%B8%96%E8%8C%82&coordinate=wgs84&callnative=1&src=zyrenn';
const search =
    'https://uri.amap.com/search?keyword=%E7%88%B7%E7%88%B7%E4%B8%8D%E6%B3%A1%E8%8C%B6&city=%E4%B8%8A%E6%B5%B7&view=map&callnative=1';
const route =
    'https://uri.amap.com/navigation?from=121.35%2C31.24%2CHostel&to=121.47%2C31.23%2CM%26M&mode=bus&coordinate=wgs84&callnative=0';

const query = (link: string) =>
    new URL(link.replace(/^\w+:\/\//, 'https://x/').split('#')[0]).searchParams;

describe('which phone a page is on', () => {
    it('knows an iPhone, an iPad (which says Macintosh, with touch) and Android', () => {
        expect(phoneOf(IPHONE)).toBe('ios');
        expect(phoneOf(IPAD, 5)).toBe('ios');
        expect(phoneOf(IPAD, 0)).toBeNull();
        expect(phoneOf(ANDROID)).toBe('android');
    });
});

describe('an AMap web link as the app’s own', () => {
    it('opens a place on an iPhone, shifted from world coordinates', () => {
        const link = amapAppLink(marker, 'ios')!;
        const q = query(link);

        expect(link.startsWith('iosamap://viewMap?')).toBe(true);
        expect(q.get('poiname')).toBe("M&M'S 世茂");
        expect([q.get('lat'), q.get('lon'), q.get('dev')]).toEqual([
            '31.2363739',
            '121.4704658',
            '1',
        ]);
        expect(q.get('sourceApplication')).toBe('zyrenn');
    });

    it('opens it on Android through the app, with the web page to fall back on', () => {
        const link = amapAppLink(marker, 'android')!;

        expect(link.startsWith('intent://viewMap?')).toBe(true);
        expect(link).toContain(
            '#Intent;scheme=androidamap;package=com.autonavi.minimap;',
        );
        expect(link).toContain(
            `S.browser_fallback_url=${encodeURIComponent(marker)};end`,
        );
    });

    it('searches with the city in the words', () => {
        expect(query(amapAppLink(search, 'ios')!).get('name')).toBe(
            '上海 爷爷不泡茶',
        );
        expect(query(amapAppLink(search, 'android')!).get('keywords')).toBe(
            '上海 爷爷不泡茶',
        );
    });

    it('plans a route by public transport', () => {
        const ios = amapAppLink(route, 'ios')!;
        const q = query(ios);

        expect(ios.startsWith('iosamap://path?')).toBe(true);
        expect([
            q.get('sname'),
            q.get('dname'),
            q.get('t'),
            q.get('dev'),
        ]).toEqual(['Hostel', 'M&M', '1', '1']);
        expect(
            amapAppLink(route, 'android')!.startsWith('intent://route/plan/?'),
        ).toBe(true);
    });

    it('leaves alone other links, AMap links it can’t turn, and computers', () => {
        expect(
            amapAppLink('https://example.com/marker?position=1,2', 'ios'),
        ).toBeNull();
        expect(
            amapAppLink('https://uri.amap.com/marker?position=nowhere', 'ios'),
        ).toBeNull();
        expect(amapAppLink('https://surl.amap.com/abc', 'ios')).toBeNull();
        expect(amapAppLink(marker, null)).toBeNull();
        expect(amapAppLink('not a link', 'android')).toBeNull();
    });
});

describe('a place as an AMap link', () => {
    it('is a pin from world coordinates, which the app opens as one', () => {
        const link = amapPlaceLink(31.2363739, 121.4704658, "M&M'S");
        const q = new URL(link).searchParams;

        expect(link.startsWith('https://uri.amap.com/marker?')).toBe(true);
        expect([q.get('position'), q.get('name'), q.get('coordinate')]).toEqual(
            ['121.4704658,31.2363739', "M&M'S", 'wgs84'],
        );
        expect(query(amapAppLink(link, 'ios')!).get('poiname')).toBe("M&M'S");
    });

    it('leaves the name out when there is none', () => {
        expect(new URL(amapPlaceLink(1, 2)).searchParams.has('name')).toBe(
            false,
        );
    });
});
