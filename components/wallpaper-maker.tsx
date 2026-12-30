'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import {
    type Catalogue, type Choice, compose, type Drawing, fileName, FIRST, firstChoice, known, LARGEST, type Layout, layoutFor, OWN, sizeOf, SMALLEST,
} from '@/lib/wallpapers';

import styles from './wallpaper-maker.module.css';

const ART = '/assets/wallpapers';
const KEY = 'ldo-wallpaper';

type Picked = Pick<Choice, 'design' | 'ground' | 'mane'>;
type Job = [pick: Picked, width: number, height: number, canvas: HTMLCanvasElement];

const drawings = new Map<string, Promise<Drawing>>();

/** One drawing with its colours still open. Fetched once for each design and layout. */
function drawing(design: string, layout: Layout): Promise<Drawing> {
    const name = `${design}-${layout}`;
    let wanted = drawings.get(name);
    if (!wanted) {
        wanted = fetch(`${ART}/${name}.json`).then((res) => {
            if (!res.ok) throw new Error(`${name}: ${res.status}`);
            return res.json() as Promise<Drawing>;
        });
        wanted.catch(() => drawings.delete(name)); // so that picking it again tries again
        drawings.set(name, wanted);
    }
    return wanted;
}

/** Draws one wallpaper onto a canvas, `width` by `height` pixels. `wanted` says whether it still is. */
async function draw(catalogue: Catalogue, pick: Picked, width: number, height: number, target: HTMLCanvasElement, wanted = () => true) {
    const ground = catalogue.grounds.find((g) => g.id === pick.ground);
    const mane = catalogue.manes.find((m) => m.id === pick.mane);
    if (!ground || !mane) throw new Error('not in the catalogue');
    const svg = compose(catalogue, await drawing(pick.design, layoutFor(width, height)), ground, mane, width, height);
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const image = new Image();
    try {
        image.src = url;
        await image.decode();
        if (!wanted()) return target;
        target.width = width;
        target.height = height;
        target.getContext('2d')?.drawImage(image, 0, 0, width, height);
    } finally {
        URL.revokeObjectURL(url);
    }
    return target;
}

/** Fills canvases one after the other, so the page stays quick while they appear. Returns how to stop. */
function fillIn(catalogue: Catalogue, jobs: Job[]): () => void {
    let going = true;
    void (async () => {
        for (const [pick, width, height, canvas] of jobs) {
            if (!going) return;
            try {
                await draw(catalogue, pick, width, height, canvas, () => going);
            } catch {
                return;
            }
            await new Promise(requestAnimationFrame);
        }
    })();
    return () => { going = false; };
}

/** The wallpaper maker: a design, a background, a set of colours and a screen, saved as a PNG of that size. */
export function WallpaperMaker() {
    const [loaded, setLoaded] = useState<{ catalogue: Catalogue; start: Choice }>();
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let here = true;
        fetch(`${ART}/catalogue.json`)
            .then((res) => {
                if (!res.ok) throw new Error(String(res.status));
                return res.json() as Promise<Catalogue>;
            })
            .then((catalogue) => {
                if (!here) return;
                let saved: unknown = null;
                try {
                    saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
                } catch {
                    // Nothing is kept in this browser, so it is a first visit every time.
                }
                const dpr = window.devicePixelRatio || 1;
                const start = known(catalogue, saved)
                    ? { ...FIRST, ...saved }
                    : firstChoice(catalogue, Math.round(window.screen.width * dpr), Math.round(window.screen.height * dpr));
                setLoaded({ catalogue, start });
            })
            .catch(() => { if (here) setFailed(true); });
        return () => { here = false; };
    }, []);

    if (loaded) return <Maker catalogue={loaded.catalogue} start={loaded.start} />;
    return (
        <div className={styles.maker}>
            <div className={styles.stage}>
                <p role="status">{failed ? 'The art did not load. Reload the page to try again.' : 'Loading the art'}</p>
            </div>
        </div>
    );
}

function Maker({ catalogue, start }: { catalogue: Catalogue; start: Choice }) {
    const [choice, setChoice] = useState(start);
    const [note, setNote] = useState('');
    const [saving, setSaving] = useState(false);
    const [seen, setSeen] = useState(false);
    const maker = useRef<HTMLDivElement>(null);
    const stage = useRef<HTMLDivElement>(null);
    const view = useRef<HTMLCanvasElement>(null);
    const strip = useRef<HTMLDivElement>(null);
    const own = useRef<HTMLDivElement>(null);
    const grid = useRef<HTMLDivElement>(null);
    const turn = useRef(0);

    const [width, height] = sizeOf(catalogue, choice);
    const tall = height > width;
    const { design: designId, ground: groundId, mane: maneId } = choice;
    const design = catalogue.designs.find((d) => d.id === designId) ?? catalogue.designs[0];
    const ground = catalogue.grounds.find((g) => g.id === groundId) ?? catalogue.grounds[0];
    const mane = catalogue.manes.find((m) => m.id === maneId) ?? catalogue.manes[0];

    const set = useCallback((change: Partial<Choice>) => {
        setChoice((now) => ({ ...now, ...change }));
        setNote('');
    }, []);

    // Remembers the last choice.
    useEffect(() => {
        try {
            localStorage.setItem(KEY, JSON.stringify(choice));
        } catch {
            // Nothing is kept in this browser. The maker works the same.
        }
    }, [choice]);

    // The large preview, drawn again when the choice or the size of the window changes.
    useEffect(() => {
        const preview = async () => {
            const box = stage.current;
            const canvas = view.current;
            if (!box || !canvas) return;
            const mine = ++turn.current;
            const room = box.getBoundingClientRect();
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            const scale = Math.min(room.width / width, room.height / height, 1) * dpr;
            box.dataset.busy = 'true';
            try {
                const spare = await draw(catalogue, { design: designId, ground: groundId, mane: maneId }, Math.round(width * scale), Math.round(height * scale), document.createElement('canvas'));
                if (mine !== turn.current) return;
                canvas.width = spare.width;
                canvas.height = spare.height;
                canvas.style.width = `${spare.width / dpr}px`;
                canvas.getContext('2d')?.drawImage(spare, 0, 0);
            } catch {
                if (mine === turn.current) setNote('That design did not load. Check your connection, then pick it again.');
            }
            if (mine === turn.current) delete box.dataset.busy;
        };
        void preview();
        let wait: ReturnType<typeof setTimeout>;
        const resized = () => {
            clearTimeout(wait);
            wait = setTimeout(preview, 200);
        };
        window.addEventListener('resize', resized);
        return () => {
            turn.current += 1;
            clearTimeout(wait);
            window.removeEventListener('resize', resized);
        };
    }, [catalogue, designId, groundId, maneId, width, height]);

    // Every design in the background and colours picked, on the buttons that pick a design.
    useEffect(() => {
        const canvases = [...(strip.current?.querySelectorAll('canvas') ?? [])];
        return fillIn(catalogue, catalogue.designs.map((d, i) => [{ design: d.id, ground: groundId, mane: maneId }, 180, 120, canvases[i]]));
    }, [catalogue, groundId, maneId]);

    // The size typed is taken when the box is left or Enter is pressed, not at every key.
    useEffect(() => {
        const box = own.current;
        if (!box) return;
        const typed = () => {
            const [w, h] = [...box.querySelectorAll('input')].map((input) => Number(input.value));
            set({ w, h });
        };
        box.addEventListener('change', typed);
        return () => box.removeEventListener('change', typed);
    }, [set]);

    // The grid of every version waits until it is scrolled near.
    useEffect(() => {
        if (!grid.current) return;
        const watch = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                setSeen(true);
                watch.disconnect();
            }
        }, { rootMargin: '300px' });
        watch.observe(grid.current);
        return () => watch.disconnect();
    }, []);

    useEffect(() => {
        if (!seen) return;
        const canvases = [...(grid.current?.querySelectorAll('canvas') ?? [])];
        const [w, h] = tall ? [180, 400] : [270, 180];
        const picks = catalogue.grounds.flatMap((g) => catalogue.manes.map((m) => ({ design: designId, ground: g.id, mane: m.id })));
        return fillIn(catalogue, picks.map((pick, i) => [pick, w, h, canvases[i]]));
    }, [catalogue, seen, designId, tall]);

    async function save() {
        const pick = { design: designId, ground: groundId, mane: maneId };
        setSaving(true);
        setNote('Drawing it at full size.');
        try {
            const canvas = await draw(catalogue, pick, width, height, document.createElement('canvas'));
            const data = await new Promise<Blob>((yes, no) => canvas.toBlob((blob) => (blob ? yes(blob) : no(new Error('empty'))), 'image/png'));
            const name = fileName(pick, width, height);
            const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(data), download: name });
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
            setNote(`Saved ${name}`);
        } catch {
            setNote('It did not save. Pick a smaller screen, then try again.');
        }
        setSaving(false);
    }

    function surprise() {
        const any = (list: { id: string }[]) => list[Math.floor(Math.random() * list.length)].id;
        set({ design: any(catalogue.designs), ground: any(catalogue.grounds), mane: any(catalogue.manes) });
    }

    function pickVersion(groundPicked: string, manePicked: string) {
        set({ ground: groundPicked, mane: manePicked });
        const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        maker.current?.scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
    }

    const versions = catalogue.grounds.length * catalogue.manes.length;
    return (
        <>
            <div className={styles.maker} ref={maker}>
                <div className={styles.stage} ref={stage} style={{ aspectRatio: tall ? '4 / 5' : `${width} / ${height}` }}>
                    <canvas ref={view} width={1200} height={800} role="img" aria-label={`${design.alt}. ${ground.name}, ${mane.name}.`} />
                </div>
                <div className={styles.panel}>
                    <fieldset>
                        <legend>Design <span>{design.name}</span></legend>
                        <div className={styles.designs} ref={strip}>
                            {catalogue.designs.map((d) => (
                                <button key={d.id} type="button" title={d.name} aria-label={d.name} aria-pressed={d.id === designId} onClick={() => set({ design: d.id })}>
                                    <canvas width={180} height={120} />
                                </button>
                            ))}
                        </div>
                    </fieldset>
                    <fieldset>
                        <legend>Background <span>{ground.name}</span></legend>
                        <div className={styles.grounds}>
                            {catalogue.grounds.map((g) => (
                                <button
                                    key={g.id}
                                    type="button"
                                    title={g.name}
                                    aria-label={g.name}
                                    aria-pressed={g.id === groundId}
                                    style={{ background: `linear-gradient(135deg, ${g.colours.edge} 30%, ${g.colours.sky1} 55%, ${g.colours.sky2})` }}
                                    onClick={() => set({ ground: g.id })}
                                />
                            ))}
                        </div>
                    </fieldset>
                    <fieldset>
                        <legend>Colours <span>{mane.name}</span></legend>
                        <div className={styles.manes}>
                            {catalogue.manes.map((m) => (
                                <button
                                    key={m.id}
                                    type="button"
                                    title={m.name}
                                    aria-label={m.name}
                                    aria-pressed={m.id === maneId}
                                    style={{ background: `linear-gradient(90deg, ${m.colours.join(', ')})` }}
                                    onClick={() => set({ mane: m.id })}
                                />
                            ))}
                        </div>
                    </fieldset>
                    <div className={styles.field}>
                        <label htmlFor="wallpaper-screen">Screen</label>
                        <select id="wallpaper-screen" value={choice.screen} onChange={(e) => set({ screen: e.target.value })}>
                            {catalogue.screens.map((s) => (
                                <option key={s.id} value={s.id}>{`${s.name}, ${s.width} x ${s.height}`}</option>
                            ))}
                            <option value={OWN}>My own size</option>
                        </select>
                        <div className={styles.own} ref={own} hidden={choice.screen !== OWN}>
                            <input type="number" inputMode="numeric" min={SMALLEST} max={LARGEST} aria-label="Width in pixels" defaultValue={start.w} />
                            <span aria-hidden="true">x</span>
                            <input type="number" inputMode="numeric" min={SMALLEST} max={LARGEST} aria-label="Height in pixels" defaultValue={start.h} />
                        </div>
                    </div>
                    <div className={styles.actions}>
                        <button type="button" className={styles.save} disabled={saving} onClick={save}>{`Download ${width} x ${height}`}</button>
                        <button type="button" className={styles.mix} onClick={surprise}>Surprise me</button>
                    </div>
                    <p className={styles.note} role="status">{note}</p>
                </div>
            </div>
            <section className={styles.all} aria-labelledby="wallpaper-versions">
                <h2 id="wallpaper-versions">{`Every version of ${design.name}`}</h2>
                <p>{`All ${versions}. Pick one to see it large.`}</p>
                <div className={styles.grid} ref={grid} data-tall={tall || undefined}>
                    {catalogue.grounds.flatMap((g) => catalogue.manes.map((m) => (
                        <button key={`${g.id}-${m.id}`} type="button" aria-pressed={g.id === groundId && m.id === maneId} onClick={() => pickVersion(g.id, m.id)}>
                            <canvas width={270} height={180} />
                            {`${g.name}, ${m.name.toLowerCase()}`}
                        </button>
                    )))}
                </div>
            </section>
        </>
    );
}
