// Tests for the wallpaper maker: the art in public/assets/wallpapers/ and the sums in lib/wallpapers.ts.
// Run with `npm test`.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { colours, compose, fileName, firstChoice, FIRST, fit, frame, known, layoutFor, OWN, sizeOf } from '../../lib/wallpapers.ts';

const ART = new URL('../../public/assets/wallpapers/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(`${name}.json`, ART), 'utf8'));
const catalogue = read('catalogue');
const LAYOUTS = ['desktop', 'phone'];
const drawings = catalogue.designs.flatMap((d) => LAYOUTS.filter((l) => existsSync(new URL(`${d.id}-${l}.json`, ART))).map((l) => [d.id, l, read(`${d.id}-${l}`)]));
const by = (list, id) => catalogue[list].find((x) => x.id === id);
const close = (a, b) => Math.abs(a - b) < 0.001;

test('every design in the catalogue has a wide drawing and a tall one', () => {
    assert.ok(catalogue.designs.length >= 8);
    for (const design of catalogue.designs) {
        for (const layout of LAYOUTS) {
            assert.ok(existsSync(new URL(`${design.id}-${layout}.json`, ART)), `${design.id}-${layout}.json is missing`);
        }
        assert.ok(design.name && design.alt, `${design.id} needs a name and a description`);
    }
    for (const [id, layout, drawing] of drawings) {
        assert.ok(drawing.body.length > 1000 && typeof drawing.defs === 'string', `${id}-${layout}.json is not a drawing`);
    }
});

test('every colour a drawing asks for is one that every background and set of colours gives', () => {
    const asked = new Set(drawings.flatMap(([, , d]) => [...(d.defs + d.body).matchAll(/@(\w+)@/g)].map((m) => m[1])));
    assert.ok(asked.size > 20);
    for (const ground of catalogue.grounds) {
        for (const mane of catalogue.manes) {
            const names = colours(ground, mane);
            for (const name of asked) {
                assert.match(names[name] ?? '', /^#[0-9a-f]{6}$/i, `${ground.id} with ${mane.id} has no colour for @${name}@`);
            }
        }
    }
});

test('a wallpaper is put together with nothing left open', () => {
    for (const [id, layout, drawing] of drawings) {
        const [width, height] = layout === 'phone' ? [2160, 3840] : [3840, 2160];
        const svg = compose(catalogue, drawing, by('grounds', 'ember'), by('manes', 'fire'), width, height);
        assert.ok(svg.startsWith(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="`), id);
        assert.ok(svg.endsWith('</svg>'), id);
        assert.doesNotMatch(svg, /@\w+@|undefined|NaN/, `${id}-${layout}`);
        assert.ok(svg.includes(by('grounds', 'ember').back[layout]), `${id}-${layout} has lost its background`);
    }
});

test('a drawing that asks for a colour nobody has is refused', () => {
    const drawing = { defs: '', body: '<rect fill="@nope@"/>' };
    assert.throws(() => compose(catalogue, drawing, catalogue.grounds[0], catalogue.manes[0], 1920, 1080), /nope/);
});

test('every background goes with a set of colours that exists, and each set is whole', () => {
    const manes = new Set(catalogue.manes.map((m) => m.id));
    for (const ground of catalogue.grounds) {
        assert.ok(manes.has(ground.mane), `${ground.id} goes with ${ground.mane}, which is not in the catalogue`);
        for (const layout of LAYOUTS) assert.ok(ground.back[layout].startsWith('<defs>'), `${ground.id} has no ${layout} backdrop`);
    }
    const count = catalogue.manes[0].colours.length;
    for (const mane of catalogue.manes) {
        assert.equal(mane.colours.length, count, mane.id);
        assert.equal(mane.horn.length, 2, mane.id);
    }
    for (const list of ['designs', 'grounds', 'manes', 'screens']) {
        const ids = catalogue[list].map((x) => x.id);
        assert.equal(new Set(ids).size, ids.length, `${list} has an id twice`);
        assert.ok(!ids.includes(OWN));
    }
});

test('4K shows the whole height of the wide drawing and some of the bleed each side', () => {
    const [x, y, w, h] = frame(catalogue, 'desktop', 3840, 2160);
    assert.ok(close(w / h, 16 / 9));
    assert.deepEqual([y, h], [0, catalogue.layouts.desktop.height]);
    assert.ok(close(x, (catalogue.layouts.desktop.width - w) / 2) && x < 0 && x >= -catalogue.bleed);
});

test('4K portrait takes the tall drawing, centred', () => {
    assert.equal(layoutFor(2160, 3840), 'phone');
    assert.deepEqual(frame(catalogue, 'phone', 2160, 3840), [-180, 0, 1800, 3200]);
});

test('the Surface Laptop shows the wide drawing exactly', () => {
    assert.equal(layoutFor(2256, 1504), 'desktop');
    assert.deepEqual(frame(catalogue, 'desktop', 2256, 1504), [0, 0, 2256, 1504]);
});

test('a 21:9 screen is wider than the art, so it loses some of the top and bottom', () => {
    const { width, height } = catalogue.layouts.desktop;
    const [x, y, w, h] = frame(catalogue, 'desktop', 3440, 1440);
    assert.ok(close(w / h, 3440 / 1440));
    assert.deepEqual([x, w], [-catalogue.bleed, width + 2 * catalogue.bleed]);
    assert.ok(close(y, (height - h) / 2) && y > 0 && y + h < height);
});

test('every screen in the catalogue, and the odd shapes, stay inside the art', () => {
    const shapes = [...catalogue.screens.map((s) => [s.width, s.height]), [3440, 1440], [5120, 1440], [1600, 1200], [320, 7680], [7680, 320], [1000, 1000]];
    for (const [width, height] of shapes) {
        const layout = layoutFor(width, height);
        const canvas = catalogue.layouts[layout];
        const [x, y, w, h] = frame(catalogue, layout, width, height);
        const label = `${width} x ${height}`;
        assert.ok(close(w / h, width / height), label);
        assert.ok(x >= -catalogue.bleed - 0.001 && x + w <= canvas.width + catalogue.bleed + 0.001, label);
        assert.ok(y >= -0.001 && y + h <= canvas.height + 0.001, label);
    }
});

test('a screen is the right way up for its name', () => {
    for (const screen of catalogue.screens) {
        assert.equal(layoutFor(screen.width, screen.height), screen.id.endsWith('-portrait') ? 'phone' : 'desktop', screen.id);
    }
});

test('a size of your own is a whole number of pixels within the limits', () => {
    assert.deepEqual(['3440', 100, 99999, '', 'abc', 1080.6].map(fit), [3440, 320, 7680, 320, 320, 1081]);
    assert.deepEqual(sizeOf(catalogue, { ...FIRST, screen: '4k-portrait' }), [2160, 3840]);
    assert.deepEqual(sizeOf(catalogue, { ...FIRST, screen: OWN, w: 5120, h: 100 }), [5120, 320]);
});

test('the file is named after what is in it', () => {
    assert.equal(fileName(FIRST, 3840, 2160), 'libre-devops-sunset-purple-rainbow-3840x2160.png');
});

test('the choice the page opens with is in the catalogue', () => {
    assert.ok(known(catalogue, FIRST));
    assert.ok(known(catalogue, { ...FIRST, screen: OWN }));
    for (const bad of [null, 'sunset', {}, { ...FIRST, design: 'gone' }, { ...FIRST, ground: 'gone' }, { ...FIRST, mane: 'gone' }, { ...FIRST, screen: 'pixel-11' }]) {
        assert.ok(!known(catalogue, bad), JSON.stringify(bad));
    }
});

test('a first visit starts at the size of the screen it is on', () => {
    assert.equal(firstChoice(catalogue, 2560, 1440).screen, '2k');
    assert.equal(firstChoice(catalogue, 1081, 1919).screen, '1080p-portrait');
    assert.deepEqual(firstChoice(catalogue, 3440, 1440), { ...FIRST, screen: OWN, w: 3440, h: 1440 });
    assert.deepEqual(firstChoice(catalogue, 1179, 2556), { ...FIRST, screen: OWN, w: 1179, h: 2556 });
    assert.deepEqual(firstChoice(catalogue, 200, 300), FIRST);
    assert.deepEqual(firstChoice(catalogue, 10240, 4320), FIRST);
});
