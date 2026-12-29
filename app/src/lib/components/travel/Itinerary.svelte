<script lang="ts">
  // 日程's list (docs/design.md §Trips, docs/travel.md "Itinerary"), under the trip's map: every day on one page, each
  // day under its date (● the day's colour, 「2/11（木）」), held at the top of the list while the day scrolls under it;
  // then the day's lines (ledger.ts), every one on the same grid: time | marker | name (its gloss soft) | 「泊」
  // (「未予約」 in bold). The marker is the line's pin on the map (a dot in the day's colour) where it has one, a small
  // ring where it hasn't; a stop's events and a day's plan rows (`sections`) are the grid's soft rows. A tap selects a
  // line (the map rings its pin, or a pinless line's start pin) and opens its details under its events, in time order
  // (its legs' times and words, its notes, sunrise/sunset, Googleマップ last: the time column only goes forward, an
  // earlier time inline in the text); a heading with details (the day's photo and tip, a hike's facts) opens them. The
  // selected line
  // scrolled out of the list's sight is let go (the map follows the scroll again). During the trip the line we're
  // heading to is lit, the ones before it quiet, and the page opens scrolled to it. Its words are in the guide's language
  // (itinerary.ts guideLocale). A day below the lit one (outside the trip, past the first two) is `content-visibility:
  // auto`, never the selected line's. `scroller` is the list's own scrolling box (the heading sticks to its top); the day
  // at its top is `viewDay`; with `reach` (a map over the list follows it) the last day is tall enough to get there.
  import { onMount, tick, untrack } from 'svelte';
  import type { Day, L, Place, Trip } from '#lib/travel/types.ts';
  import { colourOf, guideLocale } from '#lib/travel/itinerary.ts';
  import { i18n, pinLocale, t } from '#lib/i18n/index.ts';
  import Icon from '../ui/Icon.svelte';
  import Phrases from '../ui/Phrases.svelte';
  import Txt from './Txt.svelte';
  import Stats from './Stats.svelte';
  import Links from './Links.svelte';
  import Photo from './Photo.svelte';
  import { ledger, lineOf, nowMark, type Line, type Mark, type Plan } from './ledger.ts';
  import { rowMin } from './when.ts';
  import { dateOn, headDate } from '#lib/i18n/tripDates.ts';
  import { pick } from '#lib/i18n/pair.ts';
  import { fmtKm, fmtM } from '#lib/units.ts';

  interface Props {
    trip: Trip;
    note: Record<string, string> | null;
    now: number;
    scroller: HTMLElement | undefined;
    /** The day whose heading is at the top (the map's day). */
    viewDay?: number;
    /** The selected line's map id (a line's own, or a start pin's: the line its leg folds into shown selected), or
     *  null. The map rings it. */
    selected?: string | null;
    /** Where the page was left (back from another page); null: open on the lit line. */
    at?: number | null;
    /** A hike day's トレイル: its trail pushed as a level (none: the friends' viewer, no button). */
    ontrail?: ((slug: string) => void) | null;
    /** Every day can scroll up to the top (a map follows the day there): the last day at least the list's height. */
    reach?: boolean;
  }
  let { trip, note, now, scroller, viewDay = $bindable(1), selected = $bindable(null), at = null, ontrail = null, reach = false }: Props = $props();

  /** The guide's language (Seattle's: English): every word of the list in it, never a mix of two on a line. */
  const lang = $derived(guideLocale(trip, i18n.locale));
  pinLocale(untrack(() => lang));
  const tr = (key: string, params?: Record<string, string | number>) => t(key, params, lang);
  const all = $derived(ledger(trip));
  const mark: Mark | null = $derived(nowMark(trip, all, now));
  /** The selected line and its day. */
  const sel = $derived(selected ? lineOf(all, selected) : undefined);
  let tipOpen = $state<number | null>(null);
  /** Days never drawn lazily: back where the page was left (`at`), every day down to the last one in sight (all of them
   *  till it is restored: the scroll was kept over their real heights, and a guess above it would move the spot, a few
   *  px more each time, WebKit having no anchoring). */
  let eagerTo = $state(untrack(() => at) === null ? 0 : Infinity);
  /** Days drawn lazily: below the lit one (or past the first two), not the selected line's, nor one down to `eagerTo`. */
  const lazy = (n: number) => n > eagerTo && n !== sel?.day && n > (mark?.day ?? 2);
  /** A text's extra lines (~17 Japanese characters a line in the text column, English twice as many). */
  const wrap = (s: string, h: number) => Math.max(0, Math.ceil((s.length * (lang === 'ja' ? 1 : 0.5)) / 17) - 1) * h;
  /** A lazy day's height before it is first drawn, from what it holds (WebKit has no scroll anchoring: a close guess
   *  keeps the page from jumping as it is drawn): the heading 44 and the card's 4 above it, a line 44, a soft row 26,
   *  a plan's heading 30. */
  const guess = (ls: Line[], ps: Plan[]) =>
    48 +
    ls.reduce((h, l) => h + 44 + wrap(pick(l.name, lang) + pick(l.gloss, lang), 22) + l.subs.length * 26, 0) +
    ps.reduce((h, s) => h + (s.head ? 30 : 0) + s.rows.reduce((k, r) => k + (r.place ? 44 : 26) + wrap(pick(r.name, lang) + pick(r.gloss, lang) + pick(r.note, lang), r.place ? 22 : 20), 0), 0);

  const mapsHref = (name: L, p: Place) => p.link || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pick(name, 'en') + ' ' + pick(trip.title, 'en'))}`;
  const hikeLine = (d: Day) => (d.hike ? `${fmtKm(d.hike.km)} · ${tr('travel.it.gain', { m: fmtM(d.hike.gainM) })} · ${pick(d.hike.time, lang)}` : '');
  /** The heading's details: the day's photo and tip, a hike's facts and trail, its links where no stop has its own. */
  const hasTip = (d: Day) => !!d.note || !!d.hike || !!d.photo || (!!d.links?.length && !onMap(d.n));
  /** Whether any of a day's rows is on the map (each then has its own Googleマップ: the day's links not needed). */
  const onMap = (n: number) => !!all.get(n)?.lines.some((l) => l.place) || !!all.get(n)?.plans.some((p) => p.rows.some((r) => r.place));
  const LEVEL = { mod: 'leaf', hard: '', epic: 'coral' } as const;
  /** Which of a line's details keep their time in the time column: only going forward from the line's and its events'
   *  (a leg's departure, a sunrise or a sunset before a later event: inline in its text instead). */
  function forward(l: Line): boolean[] {
    const min = (t: string | undefined, dd = 0) => {
      const m = rowMin(t);
      return m === null ? -Infinity : m + dd * 1440;
    };
    let at = Math.max(min(l.t, l.dd), ...l.subs.map((s) => min(s.t)));
    return l.more.map((m) => {
      const v = min(m.t);
      if (v === -Infinity || v < at) return false;
      at = v;
      return true;
    });
  }

  /** Scrolls a line to a third down the list (after the layout settles: fonts, then two frames). */
  async function reveal(id: string) {
    await tick();
    await document.fonts?.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const el = scroller?.querySelector<HTMLElement>(`[data-line="${CSS.escape(id)}"]`);
    if (!el || !scroller) return;
    if (reach) floor(); // (a line on the last day: room under it first, as the observer's frame may come after this one)
    const top = scroller.scrollTop + el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientHeight * 0.35;
    scroller.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
  }
  /** A line being brought into view by show(): not let go as out of sight on its way. */
  let going: string | null = null;
  /** A pin tapped on the map (its id: a line's, or a start pin's): its line selected, opened and brought into view. */
  export function show(id: string) {
    selected = id;
    going = id;
    void reveal(lineOf(all, id)?.id ?? id).then(() => {
      if (going === id) going = null;
      track();
    });
  }
  /** A row tapped: `id` selected (null: let go), the row held under the finger (WebKit has no scroll anchoring: an open
   *  line above it closing would move it). A line with no pin of its own is selected by its start pin (the map rings it). */
  async function tap(id: string | null, el: HTMLElement) {
    const y = el.getBoundingClientRect().top;
    selected = id;
    await tick();
    const dy = el.getBoundingClientRect().top - y;
    if (dy && scroller) scroller.scrollTop += dy;
  }

  let raf = 0;
  function track() {
    // (no trip: a popped trip's outro, a scroll's frame or reveal()'s late call after its trip went: each crashed here)
    if (!scroller || !trip) return;
    const box = scroller.getBoundingClientRect();
    const head = scroller.querySelector<HTMLElement>('.dh')?.offsetHeight ?? 0;
    // (a day is at the top once its heading is: the one before, half pushed off over it, no longer)
    let n = trip.days[0]?.n ?? 1;
    for (const s of scroller.querySelectorAll<HTMLElement>('section[data-day]')) {
      if (s.getBoundingClientRect().top <= box.top + head) n = Number(s.dataset.day);
      else break;
    }
    viewDay = n;
    // the selected line out of sight (wholly under the held heading, or below the list): let go
    if (selected && selected !== going) {
      const r = scroller.querySelector('li[data-selected]')?.getBoundingClientRect();
      if (!r || r.bottom <= box.top + head || r.top >= box.bottom) selected = null;
    }
  }
  /** The list's box (its last day's floor, --list-h, written on it: no state, nothing reads it back). */
  let list: HTMLElement | undefined;
  /** The last day at least the scroller's height less what follows it (the guide's foot, the page's, the scroll's own
   *  padding), so every day can scroll up to the top: the map follows the day there (viewDay). */
  function floor() {
    const last = list?.querySelector<HTMLElement>('section[data-day]:last-of-type');
    if (!scroller || !list || !last) return;
    const end = Math.max(...[...scroller.children].map((c) => c.getBoundingClientRect().bottom)) + parseFloat(getComputedStyle(scroller).paddingBottom || '0');
    const after = end - last.getBoundingClientRect().bottom;
    list.style.setProperty('--list-h', `${Math.max(0, Math.floor(scroller.clientHeight - after))}px`);
  }
  $effect(() => {
    const el = scroller;
    if (!el) return;
    const on = () => (cancelAnimationFrame(raf), (raf = requestAnimationFrame(track)));
    el.addEventListener('scroll', on, { passive: true });
    return () => (el.removeEventListener('scroll', on), cancelAnimationFrame(raf));
  });
  $effect(() => {
    const el = scroller;
    if (!el || !reach) return;
    // (the scroller's size, and what's in it, as they change: in a frame, so the floor's own change is no RO loop)
    let f = 0;
    const ro = new ResizeObserver(() => (cancelAnimationFrame(f), (f = requestAnimationFrame(floor))));
    for (const x of [el, ...el.children]) ro.observe(x);
    floor(); // (before onMount's restore of `at` or its reveal)
    return () => (ro.disconnect(), cancelAnimationFrame(f), list?.style.removeProperty('--list-h'));
  });
  onMount(() => {
    const top = untrack(() => at), m = untrack(() => mark);
    if (top !== null)
      void tick().then(() => {
        if (!scroller) return;
        scroller.scrollTop = top;
        track();
        // (the days below the last one in sight lazy again: below it, a guess moves nothing on screen)
        const end = scroller.getBoundingClientRect().bottom;
        eagerTo = Math.max(0, ...[...scroller.querySelectorAll<HTMLElement>('section[data-day]')].filter((x) => x.getBoundingClientRect().top < end).map((x) => Number(x.dataset.day)));
      });
    else if (m) void reveal(m.id).then(track);
  });
</script>

{#snippet gloss(l: L | undefined)}{#if pick(l, lang)}{' '}<span class="gl"><Txt {l} {note} /></span>{/if}{/snippet}
{#snippet gmaps(name: L, p: Place)}
  <p class="row soft"><span class="tx"><a class="act" data-sfx="open" href={mapsHref(name, p)} target="_blank" rel="noopener" aria-label="{tr('travel.it.gmaps')} ({tr('travel.opens')})">{tr('travel.it.gmaps')} <Icon name="external-link" size={13} /></a></span></p>
{/snippet}

<div class="itin guide" data-itinerary={trip.id} bind:this={list}>
  {#each trip.days as d (d.n)}
    {@const ls = all.get(d.n)?.lines ?? []}
    {@const ps = all.get(d.n)?.plans ?? []}
    {@const tip = hasTip(d)}
    <section class="day" class:lazy={lazy(d.n)} data-day={d.n} style:--dc={colourOf(trip, d.n)} style:contain-intrinsic-size={lazy(d.n) ? `auto ${guess(ls, ps)}px` : undefined}>
      <h2 class="dh">
        <svelte:element this={tip ? 'button' : 'span'} type={tip ? 'button' : undefined} class="row hb" data-sfx="page" aria-expanded={tip ? tipOpen === d.n : undefined} data-day-head={d.n} onclick={() => tip && (tipOpen = tipOpen === d.n ? null : d.n)} role={tip ? undefined : 'presentation'}>
          <i class="mk" aria-hidden="true"></i>
          <span class="tx">{headDate(d.date, lang)}</span>
          {#if tip}<span class="chev" aria-hidden="true"></span>{/if}
        </svelte:element>
      </h2>
      {#if tipOpen === d.n || ls.length || ps.length}
        <div class="rows">
          {#if tipOpen === d.n}
            <div class="tip" data-day-tip={d.n}>
              {#if d.photo}<Photo photo={d.photo} />{/if}
              {#if d.note}<p><Txt l={d.note} {note} /></p>{/if}
              {#if d.hike}
                <p class="hike"><Phrases text={hikeLine(d)} /></p>
                <p class="lv"><b class="sticker {LEVEL[d.hike.level]}">{tr(`travel.hike.${d.hike.level}`)}</b><Txt l={d.hike.where} {note} /></p>
                <Stats stats={[{ k: tr('travel.hike.drive'), v: d.hike.drive }, { k: tr('travel.hike.route'), v: d.hike.route }, { k: tr('travel.hike.pass'), v: d.hike.pass }]} {note} />
                {@const trail = d.hike.trail}
                {#if trail && ontrail}
                  <button type="button" class="act" data-sfx="open" data-trail-open={trail} onclick={() => ontrail(trail)}><Icon name="mountain" size={15} />{tr('travel.hike.trail')}</button>
                {/if}
              {/if}
              {#if d.links?.length && !onMap(d.n)}<Links links={d.links} {note} />{/if}
            </div>
          {/if}
          {#if ls.length}
            <ol class="lines">
              {#each ls as l (l.id)}
                {@const lit = mark?.id === l.id}
                {@const past = !lit && !!mark?.past(d.n, l.id)}
                {@const can = l.more.length > 0 || !!l.place || l.subs.some((s) => s.note)}
                {@const on = sel?.id === l.id}
                <li class="line" class:lit class:past class:on data-line={l.id} data-selected={on ? '' : undefined} data-now={lit ? mark?.state : undefined} aria-current={lit ? 'time' : undefined}>
                  <svelte:element this={can ? 'button' : 'div'} type={can ? 'button' : undefined} class="row ln" class:dd={!!l.dd} data-sfx="page" aria-expanded={can ? on : undefined} onclick={(e: MouseEvent) => can && tap(on ? null : l.place ? l.id : (l.from[0] ?? l.id), e.currentTarget as HTMLElement)} role={can ? undefined : 'presentation'}>
                    <span class="t">{#if l.dd}<small>{tr(l.dd < 0 ? 'travel.ddEve' : 'travel.ddNext', { d: dateOn(d.date, l.dd, lang) })}</small>{/if}{l.t}</span>
                    <i class="mk" class:pin={!!l.place} class:off={!l.place} aria-hidden="true"></i>
                    <span class="tx"><span class="nm"><Txt l={l.name} {note} /></span>{@render gloss(l.gloss)}</span>
                    {#if l.kind === 'stay'}<span class="bed" data-stay>{tr('travel.it.stay')}{#if !l.booked}<b data-unbooked>{tr('travel.it.unbooked')}</b>{/if}</span>{/if}
                  </svelte:element>
                  {#each l.subs as s (s.row)}
                    <div class="row soft sub">
                      <span class="t">{s.t}</span><i class="mk" aria-hidden="true"></i>
                      <span class="tx"><span class="nm"><Txt l={s.name} {note} /></span>{@render gloss(s.gloss)}{#if s.note && on}<span class="nt"><Txt l={s.note} {note} /></span>{/if}</span>
                    </div>
                  {/each}
                  {#if on}
                    {@const fwd = forward(l)}
                    <div class="more" data-more={l.id}>
                      {#each l.more as m, i (i)}
                        <p class="row soft">{#if m.t && fwd[i]}<span class="t">{m.t}</span>{/if}<span class="tx">{#if m.t && !fwd[i]}<span class="lt">{m.t}</span>{' '}{/if}{#if m.text}<Txt l={m.text} {note} />{/if}{#if m.text && m.note}<br />{/if}{#if m.note}<Txt l={m.note} {note} />{/if}</span></p>
                      {/each}
                      {#if l.place}{@render gmaps(l.name, l.place)}{/if}
                    </div>
                  {/if}
                </li>
              {/each}
            </ol>
          {/if}
          {#each ps as s, i (i)}
            <div class="sec">
              {#if s.head}<h3 class="row sh"><span class="tx"><Txt l={s.head} {note} /></span></h3>{/if}
              <ul class="bul">
                {#each s.rows as r, j (j)}
                  {#if r.id && r.place}
                    <!-- (a plan row on the map: a line, as a row stop's) -->
                    {@const id = r.id}
                    {@const on = sel?.id === id}
                    <li class="line plan" class:on data-line={id} data-selected={on ? '' : undefined}>
                      <button type="button" class="row ln" data-sfx="page" aria-expanded={on} onclick={(e) => tap(on ? null : id, e.currentTarget)}>
                        {#if r.t}<span class="t">{r.t}</span>{/if}<i class="mk pin" aria-hidden="true"></i>
                        <span class="tx"><span class="nm"><Txt l={r.name} {note} /></span>{@render gloss(r.gloss)}{@render gloss(r.note)}</span>
                      </button>
                      {#if on}<div class="more" data-more={id}>{@render gmaps(r.name, r.place)}</div>{/if}
                    </li>
                  {:else}
                    <li class="row soft">
                      {#if r.t}<span class="t">{r.t}</span>{/if}<i class="mk" aria-hidden="true"></i>
                      <span class="tx"><span class="nm"><Txt l={r.name} {note} /></span>{@render gloss(r.gloss)}{@render gloss(r.note)}</span>
                    </li>
                  {/if}
                {/each}
              </ul>
            </div>
          {/each}
        </div>
      {/if}
    </section>
  {/each}
  {#if trip.foot}<p class="foot"><Txt l={trip.foot} {note} /></p>{/if}
</div>

<style>
  /* every row one grid: time | marker | text | tag, edge to edge of its day's card (a band's colour reaches its sides) */
  .itin { --side: 8px; --pad: 12px; --tc: 44px; --mc: 16px; --lh: 22px; }
  .row { display: grid; grid-template-columns: var(--tc) var(--mc) minmax(0, 1fr) auto; column-gap: 8px; align-items: start; margin: 0; padding: 0 var(--pad); }
  .t { grid-column: 1; text-align: right; font: 600 var(--fs-s)/var(--lh) var(--font-num); font-variant-numeric: tabular-nums; color: var(--text-soft); white-space: nowrap; }
  .t small { display: block; font: 700 var(--fs-s)/16px var(--font-ui); }
  .mk { grid-column: 2; height: var(--lh); display: grid; place-items: center; }
  .tx { grid-column: 3; min-width: 0; }
  .bed { grid-column: 4; font: 400 var(--fs-s)/var(--lh) var(--font-body); color: var(--text-soft); white-space: nowrap; }
  .bed b { margin-left: 6px; font-weight: 700; color: var(--c-ink); }

  /* the marker: the line's pin (the map's dot: the day's colour, a card-white rim), a small ring off the map, a soft
     row's speck; the selected line's the map's ring (whole/style.ts at ~0.7: a bigger dot, its rim, in a disc of its
     colour with a solid edge) */
  .mk::before, .mk::after { grid-area: 1 / 1; border-radius: 50%; }
  .mk::before { content: ''; z-index: 1; width: 4px; height: 4px; background: var(--text-soft); opacity: .55; }
  .mk.off::before { width: 8px; height: 8px; box-sizing: border-box; border: 1.5px solid var(--text-soft); background: none; opacity: .8; }
  .mk.pin::before { width: 10px; height: 10px; background: var(--dc); opacity: 1; box-shadow: 0 0 0 2px var(--card); }
  .past .ln .mk::before { opacity: .45; }
  .on .ln .mk.pin::before { width: 12px; height: 12px; opacity: 1; }
  .on .ln .mk.pin::after { content: ''; width: 22px; height: 22px; box-sizing: border-box; border: 1.5px solid color-mix(in srgb, var(--dc) 90%, transparent); background: color-mix(in srgb, var(--dc) 22%, transparent); }
  .on .ln .mk.off::before { width: 11px; height: 11px; border: 2px solid var(--c-ink); opacity: 1; }

  /* a day: its date held at the top of the list while it scrolls (opaque, on the page's tan), at the foot of its 44px
     (the room above it the gap from the day before), its dot on the markers' axis, bigger; then its rows on a light card
     (the dense card's skin: --card, --r-row, the small lip), a band clipped to its corners */
  .day.lazy { content-visibility: auto; }
  .rows { margin: 4px var(--side) 0; background: var(--card); border-radius: var(--r-row); box-shadow: var(--sh-lip-s); overflow: clip; }
  /* (the last day tall enough to reach the top: floor()) */
  .day:last-of-type { min-height: var(--list-h, 0px); }
  .dh { position: sticky; top: 0; z-index: 2; margin: 0; background: var(--surface); font: inherit; }
  .hb { width: 100%; min-height: 44px; align-items: end; padding: 0 calc(var(--side) + var(--pad)) 4px; border: 0; background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; -webkit-tap-highlight-color: transparent; }
  span.hb { cursor: default; }
  .hb .mk::before { width: 12px; height: 12px; background: var(--dc); opacity: 1; }
  .hb .tx { font: 700 var(--fs-body)/var(--lh) var(--font-num); color: var(--c-ink); }
  .hb .chev { grid-column: 4; align-self: end; margin-bottom: 2px; }

  .tip { padding: 10px var(--pad); display: grid; gap: 6px; font: 400 var(--fs-s)/1.5 var(--font-body); color: var(--text-soft); }
  .tip p { margin: 0; }
  .lv { display: flex; align-items: center; gap: 8px; }
  .lv .sticker { text-shadow: none; }

  /* a line: 44px to tap, its name in the body size, its gloss soft and smaller */
  .lines, .bul { list-style: none; margin: 0; padding: 0; }
  .ln { width: 100%; min-height: 44px; padding-block: 11px; border: 0; background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; -webkit-tap-highlight-color: transparent; }
  .ln:active { background: var(--hl); }
  div.ln { cursor: default; }
  div.ln:active { background: none; }
  .ln.dd > :not(.t) { margin-top: 16px; }
  .ln .tx { font: 500 var(--fs-body)/var(--lh) var(--font-body); }
  .gl { font: 400 var(--fs-s)/1 var(--font-body); color: var(--text-soft); }
  .lt { font: 600 var(--fs-s)/1 var(--font-num); font-variant-numeric: tabular-nums; }
  /* the grid's soft rows: a stop's events, a day's plan, a line's details (smaller and soft; an event's or a plan's name
     in ink, so its gloss after it reads apart) */
  .soft { --lh: 20px; padding-block: 3px; font: 400 var(--fs-s)/var(--lh) var(--font-body); color: var(--text-soft); }
  .soft .nm { color: var(--text); }
  .sub:last-child { padding-bottom: 8px; }
  .nt { display: block; }
  .sh { padding-top: 8px; padding-bottom: 2px; font: 700 var(--fs-s)/20px var(--font-ui); color: var(--text-soft); }
  .bul:last-child { padding-bottom: 4px; }
  .sec:first-child .sh { padding-top: 6px; }
  .sec:first-child .bul:first-child { padding-top: 4px; }
  .sec:last-child .bul { padding-bottom: 8px; }

  /* a hairline between lines (the dense lists' stitch colour, solid, in from the card's sides), never between a line and
     its own events and details (one group), nor at a band's edge; one over a plan after the lines, under the day's
     details */
  .line, .sec, .lines { position: relative; }
  :is(.lines > .line + .line, .lines + .sec, .sec + .sec, .tip + .lines, .tip + .sec)::before {
    content: ''; position: absolute; top: 0; left: var(--pad); right: var(--pad); border-top: 1px solid var(--stitch); pointer-events: none;
  }
  :is(.lit, .on) + .line::before, .line:is(.lit, .on)::before { content: none; }

  /* gone by: quiet; the line we're heading to: one yuzu band; the selected one: its day's colour, a wash and an edge */
  .past .nm, .past .ln .t { color: var(--text-soft); font-weight: 400; }
  .lit { background: color-mix(in srgb, var(--c-yuzu) 45%, var(--card)); }
  .lit .ln .t { color: var(--c-ink); }
  .lit .ln .nm { font-weight: 700; }
  .lit .ln:active { background: none; }
  /* (the edge darkened toward ink: ≥ 3:1 on the wash and on the yuzu for every day's colour) */
  .on { background: color-mix(in srgb, var(--dc) 12%, var(--card)); box-shadow: inset 3px 0 0 color-mix(in srgb, var(--dc) 70%, var(--c-ink)); }
  .on.lit { background: color-mix(in srgb, var(--c-yuzu) 45%, var(--card)); }
  .on .ln .nm { color: var(--text); }

  .more { padding-bottom: 8px; }
  .act { display: inline-flex; align-items: center; gap: 4px; min-height: 44px; padding: 0; border: 0; background: none; font: 700 var(--fs-s)/1 var(--font-ui); color: var(--leaf-text); text-decoration: none; cursor: pointer; }
  .foot { margin: 16px var(--pad) 0; text-align: center; font-size: var(--fs-s); color: var(--text-soft); }
</style>
