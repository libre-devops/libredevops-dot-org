// The wallpaper maker's sums: which drawing a screen takes, the part of it the screen shows, and the
// drawing, a background and a set of colours put together as one SVG. The art is drawn by the Python
// in wallpapers/, and `just wallpapers` writes it to public/assets/wallpapers/. No React and no DOM
// in here, so the tests run it as it is.

/** `desktop` is the wide drawing. `phone` is the tall one, which portrait monitors use too. */
export type Layout = 'desktop' | 'phone';

export interface Design {
    id: string;
    name: string;
    /** What the design shows, for the preview's label. */
    alt: string;
}

export interface Ground {
    id: string;
    name: string;
    /** The set of colours that goes with this background. */
    mane: string;
    /** The colours a drawing asks for by name: `edge`, `sky1`, `sun0`. */
    colours: Record<string, string>;
    /** The backdrop for each layout, as SVG with its colours already in. */
    back: Record<Layout, string>;
}

/** A set of colours. The data calls it a mane. */
export interface Mane {
    id: string;
    name: string;
    /** `c0`, `c1` and so on in a drawing. */
    colours: string[];
    /** `h0` and `h1` in a drawing. */
    horn: [string, string];
}

export interface Screen {
    id: string;
    name: string;
    width: number;
    height: number;
}

export interface Catalogue {
    /** How far a drawing carries on past its left and right edges, for screens wider than it. */
    bleed: number;
    layouts: Record<Layout, { width: number; height: number }>;
    designs: Design[];
    grounds: Ground[];
    manes: Mane[];
    screens: Screen[];
}

/** One design in one layout, as SVG with its colours left open as `@name@`. */
export interface Drawing {
    defs: string;
    body: string;
}

/** What the visitor picked. `screen` is the id of a screen in the catalogue, or `own`. */
export interface Choice {
    design: string;
    ground: string;
    mane: string;
    screen: string;
    /** The size typed for `own`, as typed. `sizeOf` brings it within the limits. */
    w: number;
    h: number;
}

export const OWN = 'own';
export const SMALLEST = 320;
export const LARGEST = 7680;
export const FIRST: Choice = { design: 'sunset', ground: 'purple', mane: 'rainbow', screen: '4k', w: 3440, h: 1440 };

/** A typed size as a whole number of pixels within the limits. */
export function fit(value: unknown): number {
    return Math.min(LARGEST, Math.max(SMALLEST, Math.round(Number(value)) || SMALLEST));
}

/** The width and height a choice comes out at. */
export function sizeOf(catalogue: Catalogue, choice: Choice): [number, number] {
    const screen = catalogue.screens.find((s) => s.id === choice.screen);
    return screen ? [screen.width, screen.height] : [fit(choice.w), fit(choice.h)];
}

/** A screen taller than it is wide takes the tall drawing. */
export function layoutFor(width: number, height: number): Layout {
    return height > width ? 'phone' : 'desktop';
}

/**
 * The part of a drawing that a screen of this shape shows: x, y, width and height, for a viewBox.
 * The same sum as view() in wallpapers/art.py.
 */
export function frame(catalogue: Catalogue, layout: Layout, width: number, height: number): [number, number, number, number] {
    const { width: w, height: h } = catalogue.layouts[layout];
    const shown = (h * width) / height;
    const widest = w + 2 * catalogue.bleed;
    if (shown > widest) {
        // Wider than the art: lose some of the top and bottom.
        const tall = (widest * height) / width;
        return [-catalogue.bleed, (h - tall) / 2, widest, tall];
    }
    return [layout === 'phone' || shown >= w ? (w - shown) / 2 : 0, 0, shown, h];
}

/** Every colour a drawing can ask for by name, for one background and one set of colours. */
export function colours(ground: Ground, mane: Mane): Record<string, string> {
    const names: Record<string, string> = { ...ground.colours, h0: mane.horn[0], h1: mane.horn[1] };
    mane.colours.forEach((colour, i) => { names[`c${i}`] = colour; });
    return names;
}

/** One wallpaper as an SVG string, `width` by `height` pixels. `drawing` is the one for `layoutFor` that size. */
export function compose(catalogue: Catalogue, drawing: Drawing, ground: Ground, mane: Mane, width: number, height: number): string {
    const layout = layoutFor(width, height);
    const names = colours(ground, mane);
    const fill = (text: string) => text.replace(/@(\w+)@/g, (_, name: string) => {
        if (!(name in names)) throw new Error(`The drawing asks for a colour called ${name}, and there is none.`);
        return names[name];
    });
    const box = frame(catalogue, layout, width, height).join(' ');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${box}">${ground.back[layout]}<defs>${fill(drawing.defs)}</defs>${fill(drawing.body)}</svg>`;
}

/** The name a wallpaper is saved under. */
export function fileName(choice: Pick<Choice, 'design' | 'ground' | 'mane'>, width: number, height: number): string {
    return `libre-devops-${choice.design}-${choice.ground}-${choice.mane}-${width}x${height}.png`;
}

/** Whether a kept choice still names things the catalogue has. */
export function known(catalogue: Catalogue, saved: unknown): saved is Partial<Choice> {
    if (!saved || typeof saved !== 'object') return false;
    const { design, ground, mane, screen } = saved as Partial<Choice>;
    const has = (list: { id: string }[], id: unknown) => list.some((x) => x.id === id);
    return has(catalogue.designs, design) && has(catalogue.grounds, ground) && has(catalogue.manes, mane) && (screen === OWN || has(catalogue.screens, screen));
}

/**
 * The choice a first visit starts with: the screen the page is on, where the catalogue has it or its
 * size is one the maker draws. `width` and `height` are in real pixels.
 */
export function firstChoice(catalogue: Catalogue, width: number, height: number): Choice {
    const match = catalogue.screens.find((s) => Math.abs(s.width - width) < 5 && Math.abs(s.height - height) < 5);
    if (match) return { ...FIRST, screen: match.id };
    if (Math.min(width, height) >= SMALLEST && Math.max(width, height) <= LARGEST) return { ...FIRST, screen: OWN, w: width, h: height };
    return FIRST;
}
