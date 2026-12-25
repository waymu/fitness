<script lang="ts">
  // A ずかん page (docs/design.md "Zukan"): every entry of one kind in the game's order, the official icon (lazy) and the
  // name for the ones either of us has found, a silhouette and ？？？ for the rest; the fossils' dinosaurs each as a set
  // under its name with its pieces found (「Tレックス 2/3」). The page's head (its count, then the picked entry) is pinned
  // while the grid scrolls under it; a tap on a found one shows it there, the grid staying where it was scrolled:
  // the icon, the name, when and who found it first, how many we've had (「×12」, each of us too) and (fish, bugs, sea
  // creatures) NH's catch line. カタログ and レシピ (a balloon's presents, ~1,800 and ~130 entries) load their names with
  // the page, and the grid is built a slice per frame (as the むらびと picker), each tile's icon loading as it nears view.
  // Every found tile shows its count.
  import OfficialArt from '../characters/OfficialArt.svelte';
  import { progressive } from '#lib/ui-state/progressive.svelte.ts';
  import Avatar from '../characters/Avatar.svelte';
  import type { Who } from '#lib/types.ts';
  import { i18n, t } from '#lib/i18n/index.ts';
  import '#lib/i18n/catch.ts'; // the entries' names (their own catalog, out of the island's first load)
  import { loadCatalogNames } from '#lib/i18n/catalog.ts';
  import { md } from '#lib/i18n/format.ts';
  import { findKey, type FirstFind } from '#lib/model/finds.ts';
  import { countOf, type Totals } from '#lib/model/tally.ts';
  import { GUEST } from '#lib/config/rules.ts';
  import { bare } from '#lib/world/critterBits.ts';
  import { entries, groups, isPresentKind, type Entry, type ZukanKind } from './zukan.ts';
  import Phrases from '#lib/components/ui/Phrases.svelte';
  import LoadError from '#lib/components/ui/LoadError.svelte';

  interface Props {
    kind: ZukanKind;
    finds: Map<string, FirstFind>;
    /** How many of each we've had (the day tallies). */
    counts: Totals;
    /** Me first: the order the counts are shown in (the guest last, once it has found anything). */
    order: readonly Who[];
    names: Record<Who, string>;
    villagers: Record<Who, string | null>;
  }
  let { kind, finds, counts, order, names, villagers }: Props = $props();

  const list = $derived(entries(kind));
  const runs = $derived(groups(kind));
  const found = $derived(list.filter((e) => finds.has(findKey(kind, e.id))).length);
  const times = (id: string, person?: Who) => countOf(counts, findKey(kind, id), finds.has(findKey(kind, id)), person);
  /** Who found an entry first, as its line says it (the guest with its tag: 「ゆき（ゲスト）」). */
  const finder = (w: Who) => (w === 'G' && names.G !== GUEST.villager ? t('zukan.guestName', { name: names.G }) : names[w]);
  /** How many of this page each of us found first (the head's summary: NH's museum plaque per donor). */
  const firsts = $derived.by(() => {
    const n: Record<Who, number> = { A: 0, B: 0, G: 0 };
    for (const e of list) {
      const f = finds.get(findKey(kind, e.id));
      if (f) n[f.person]++;
    }
    return n;
  });

  /** The catalogue's names (their own chunk, the language on screen); the other kinds' come with catch.ts. */
  let namesIn = $state<string | null>(null);
  /** The names' chunk failed (offline before it was kept): LoadError and もう一度, never nameless tiles alone. */
  let namesFailed = $state(false);
  let namesTry = $state(0);
  $effect(() => {
    const locale = i18n.locale;
    void namesTry;
    if (!isPresentKind(kind)) return;
    let live = true;
    namesFailed = false;
    void loadCatalogNames(locale).then(() => live && (namesIn = locale), () => live && (namesFailed = true));
    return () => void (live = false);
  });
  const named = $derived(!isPresentKind(kind) || namesIn === i18n.locale);

  // The grid is built a slice per frame (1,800 tiles at once is a long task on a phone): the first screenful at once,
  // then 120 more each frame (a new kind starts over).
  const slice = progressive(() => list.length, () => kind, 60, 120);
  /** Each run's first entry's place in the page (for the slice built so far). */
  const starts = $derived(runs.reduce<number[]>((a, _r, i) => [...a, i ? a[i - 1] + runs[i - 1].entries.length : 0], []));
  let pick = $state<Entry | null>(null);
  let line = $state('');
  /** The catch line runs past its two lines (measured as it shows: taller with its clamp lifted a moment; its
   *  scrollHeight no longer tells, as WebKit's standard line-clamp, 627.1.12 on, lays nothing out past the clamp), and
   *  whether it's opened to the full text. */
  let long = $state(false);
  let more = $state(false);
  const measure = (el: HTMLElement) => {
    const shown = el.clientHeight;
    el.style.setProperty('-webkit-line-clamp', 'none');
    el.style.setProperty('line-clamp', 'none');
    if (el.scrollHeight > shown + 1) long = true;
    el.style.removeProperty('-webkit-line-clamp');
    el.style.removeProperty('line-clamp');
  };

  async function open(e: Entry) {
    pick = e;
    line = '';
    long = more = false;
    if (kind !== 'fish' && kind !== 'bug' && kind !== 'sea') return;
    const { CATCH_LINES } = await import('#lib/world/catchLines.ts');
    if (pick?.id !== e.id) return;
    const l = CATCH_LINES[e.id as keyof typeof CATCH_LINES]?.[i18n.locale === 'en' ? 1 : 0] ?? '';
    line = l.replace('<Player>', '');
  }
</script>

<!-- The page fills the level: the head holds still while the grid scrolls in its own scroller under it (as the むらびと
     picker; the sheet's body holds still on this level, ZukanSheet's .fill). -->
<div class="zpage">
  <div class="zpin">
    <section class="card zhead" data-zukan-head>
      <div class="top">
        <h3 class="card-title">{t(`zukan.kind.${kind}`)}</h3>
        <b class="money" class:all={found === list.length}>{found === list.length ? t('zukan.complete') : t('zukan.count', { n: found, total: list.length })}</b>
      </div>
      {#if found && order.length > 2}
        <!-- who found how many of this page first (once the guest has found anything: three people share it) -->
        <span class="each firsts" data-zukan-firsts>
          {#each order as p (p)}
            <span class="one" data-zukan-first={p}><Avatar worn person={p} villager={villagers[p]} size={18} />{firsts[p]}</span>
          {/each}
        </span>
      {/if}
      {#if pick}
        {@const f = finds.get(findKey(kind, pick.id))}
        {#if f}
          <div class="zdetail" data-zukan-detail={pick.id}>
            <span class="big"><OfficialArt key={pick.art} size={48} /></span>
            <div class="txt">
              <b class="nm">{bare(t(pick.name))} <span class="times" data-zukan-times>{t('zukan.times', { n: times(pick.id) })}</span></b>
              <span class="who"><Avatar worn person={f.person} villager={villagers[f.person]} size={20} />{t('zukan.foundBy', { date: md(f.date), name: finder(f.person) })}</span>
              <span class="each">
                {#each order as p (p)}
                  <span class="one" data-zukan-person={p}><Avatar worn person={p} villager={villagers[p]} size={18} />{t('zukan.personTimes', { name: names[p], n: countOf(counts, findKey(kind, pick.id), false, p) })}</span>
                {/each}
              </span>
              {#if line && long}
                <!-- a long catch line shows two lines and NH's ▼; a tap opens the rest (and closes it again) (clamped on a
                     span: WebKit's -webkit-line-clamp never takes on a <button>, which showed the whole line under its ▼) -->
                <button type="button" class="line more" class:open={more} aria-expanded={more} data-sfx="tick" onclick={() => (more = !more)}><span class="clamp">{line}</span></button>
              {:else if line}
                <p class="line clamp" {@attach measure}>{line}</p>
              {/if}
            </div>
          </div>
        {/if}
      {:else if !found}
        <p class="hint"><Phrases text={t(isPresentKind(kind) ? 'zukan.hintPresent' : 'zukan.hint')} /></p>
      {/if}
    </section>
  </div>

  <div class="zscroll sheet-scroll" data-zukan-grid>
    {#if namesFailed && !named}<LoadError data-zukan-names-failed onretry={() => namesTry++} />{/if}
    {#each runs as run, i (i)}
      {@const built = run.entries.slice(0, Math.max(0, slice.limit - starts[i]))}
      {#if built.length}
      {#if run.name}
        {@const n = run.entries.filter((e) => finds.has(findKey(kind, e.id))).length}
        <h4 class="set" data-set={run.name.slice(run.name.lastIndexOf('.') + 1)}>
          <span>{t(run.name)}</span><b class="money" class:all={n === run.entries.length}>{t('zukan.count', { n, total: run.entries.length })}</b>
        </h4>
      {/if}
      <ul class="grid">
        {#each built as e (e.id)}
          {@const f = finds.has(findKey(kind, e.id))}
          <li>
            {#if f}
              <button type="button" class="tile press" class:on={pick?.id === e.id} data-sfx="tick" data-entry={e.id} aria-label={named ? bare(t(e.name)) : ''} onclick={() => open(e)}>
                <OfficialArt key={e.art} size={40} />
                <span class="nm">{named ? bare(t(e.name)) : ''}</span>
                <b class="n" data-times>{t('zukan.times', { n: times(e.id) })}</b>
              </button>
            {:else}
              <span class="tile unknown" data-entry={e.id} aria-label={t('zukan.unknown')}>
                <span class="sil"><OfficialArt key={e.art} size={40} /></span>
                <span class="nm">{t('zukan.unknown')}</span>
              </span>
            {/if}
          </li>
        {/each}
      </ul>
      {/if}
    {/each}
  </div>
</div>

<style>
  /* Fills the level: the head holds still, the grid scrolls under it to the screen's bottom edge (its bottom padding is
     the panel body's, home indicator included). */
  .zpage { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .zpin { flex: none; position: relative; z-index: 1; }
  /* tiles scrolling up fade out under the head instead of being cut at a hard edge */
  .zpin::after {
    content: ''; position: absolute; left: -8px; right: -8px; top: 100%; height: 12px; pointer-events: none;
    background: linear-gradient(var(--surface), transparent);
  }
  .zhead { display: grid; gap: 8px; padding: 10px 14px; }
  .top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
  .top b { font-size: var(--fs-body); white-space: nowrap; }
  .all { color: var(--leaf-text); }
  .hint { margin: 0; color: var(--text-soft); font-weight: 700; font-size: var(--fs-s); line-height: 1.5; }
  .zdetail { display: flex; gap: 10px; align-items: center; padding-top: 8px; border-top: 1.5px dashed var(--stitch); }
  .big { flex: none; line-height: 0; }
  .txt { flex: 1; display: grid; gap: 2px; min-width: 0; }
  .zdetail .nm { font-size: var(--fs-body); line-height: 1.3; }
  .who { display: flex; align-items: center; gap: 6px; color: var(--text-soft); font-size: var(--fs-s); font-weight: 700; }
  .times { color: var(--text-soft); font-size: var(--fs-s); white-space: nowrap; }
  .each { display: flex; flex-wrap: wrap; gap: 2px 12px; color: var(--text-soft); font-size: var(--fs-s); font-weight: 700; }
  .one { display: inline-flex; align-items: center; gap: 4px; }
  /* the catch line: two lines at most until opened */
  .line { margin: 2px 0 0; font-size: var(--fs-s); font-weight: 700; line-height: 1.5; white-space: pre-line; }
  .clamp { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
  .open .clamp { display: block; -webkit-line-clamp: none; line-clamp: none; }
  .more {
    display: block; appearance: none; border: 0; background: none; color: inherit; font-family: inherit; text-align: left; cursor: pointer;
    position: relative; width: 100%; padding: 0 18px 0 0; border-radius: 8px;
  }
  /* NH's ▼ (more to read) at the end of the second line, turned up once opened */
  .more::after {
    content: ''; position: absolute; right: 4px; bottom: 6px; border: 5px solid transparent; border-top: 7px solid var(--text-soft); border-bottom: 0;
  }
  .more.open::after { transform: rotate(180deg); }
  .more:active { background: color-mix(in srgb, var(--text) 8%, transparent); }
  /* The grid's own scroller. It bleeds 8px past the side padding (into the panel body's) so lips are not clipped. */
  .zscroll {
    margin: 0 -8px; padding: 10px 8px var(--body-pad); display: flex; flex-direction: column; gap: 12px;
  }
  .zscroll > :global(.load-error) { flex: none; }
  .set { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin: 6px 4px -2px; font-size: var(--fs-body); }
  .set b { font-size: var(--fs-s); }
  .grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(68px, 1fr)); gap: 8px; }
  .tile {
    position: relative; appearance: none; border: 0; font: inherit; color: inherit; width: 100%; min-height: 84px; padding: 6px 2px 4px; border-radius: 14px;
    display: grid; justify-items: center; align-content: start; gap: 2px; background: var(--card); box-shadow: var(--sh-lip); line-height: 0;
  }
  button.tile { cursor: pointer; box-shadow: var(--sh-ctl); }
  .tile.on { background: var(--ctl-sel); color: var(--c-ink); }
  .tile .nm { font-size: var(--fs-xs); font-weight: 700; line-height: 1.25; text-align: center; overflow-wrap: anywhere; word-break: keep-all; }
  /* the count, NH's 「×12」, in the tile's corner */
  .tile .n { position: absolute; top: 4px; right: 6px; font-size: var(--fs-xs); line-height: 1; color: var(--text-soft); }
  .unknown { opacity: .9; }
  .unknown .nm { color: var(--text-soft); }
  /* a silhouette: the official icon, all one shade */
  .sil { line-height: 0; filter: brightness(0); opacity: .22; }
</style>
