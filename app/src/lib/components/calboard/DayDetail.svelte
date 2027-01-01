<script lang="ts">
  // A day's detail (docs/calendar.md "The board"): a paper sheet titled 1月11日（月）成人の日 (✕ only: no ‹ in its bar),
  // ‹ 前の日 · 次の日 › (every chosen day in turn), with a name 自分： ○ △ ✕ 消す for my mark that day, then everyone's
  // name under ○ / △ / ✕ / 未入力 with each count, as the kit's tags (NameChips), none folded (30 fit one scroll); mine
  // outlined. The marks drawn (Mark).
  import { markOf, type CalData, type CalMark } from '#lib/contract/calendar.ts';
  import { t } from '#lib/i18n/index.ts';
  import Icon from '#lib/components/ui/Icon.svelte';
  import Sheet from '#lib/components/ui/Sheet.svelte';
  import Mark from './Mark.svelte';
  import NameChips from './NameChips.svelte';

  interface Props {
    open: boolean;
    date: string;
    dates: readonly string[];
    data: CalData;
    me: string | null;
    title: string;
    onset: (v: CalMark | '') => void;
    ongo: (date: string) => void;
  }
  let { open = $bindable(), date, dates, data, me, title, onset, ongo }: Props = $props();
  const i = $derived(dates.indexOf(date));
  const KINDS = ['o', 'a', 'x', 'none'] as const;
  const groups = $derived(KINDS.map((k) => ({ k, names: data.members.filter((m) => (markOf(data, m.id, date) || 'none') === k) })));
  const mine = $derived(markOf(data, me, date));
  const MARKS = ['o', 'a', 'x'] as const;
  /** ← → (↑ ↓) in the radio group: the next mark set, focused. */
  function arrow(e: KeyboardEvent) {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const v = MARKS[(MARKS.indexOf(mine || 'o') + (mine ? step : 0) + MARKS.length) % MARKS.length];
    onset(v);
    (e.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-cal-set="${v}"]`)?.focus();
  }
  const head = (k: (typeof KINDS)[number]) => (k === 'none' ? t('calboard.none') : t(`calboard.mark.${k}`));
</script>

<Sheet bind:open {title} name="cal-day">
  <div class="dd" data-cal-detail={date}>
    <div class="go">
      <button type="button" class="disc pill" aria-disabled={i <= 0 || undefined} data-cal-prev data-sfx="tick" onclick={() => i > 0 && ongo(dates[i - 1])}><Icon name="back" size={20} /><span>{t('calboard.prev')}</span></button>
      <button type="button" class="disc pill" aria-disabled={i >= dates.length - 1 || undefined} data-cal-next data-sfx="tick" onclick={() => i < dates.length - 1 && ongo(dates[i + 1])}><span>{t('calboard.next')}</span><Icon name="chevron-right" size={20} /></button>
    </div>
    {#if me}
      <div class="mine">
        <span id="cal-mine" aria-hidden="true">{t('calboard.mine')}</span>
        <!-- (one of three: a radio group, the arrows moving it; 消す a plain button beside it) -->
        <div class="marks" role="radiogroup" aria-labelledby="cal-mine" tabindex="-1" onkeydown={arrow}>
          {#each MARKS as v (v)}
            <button type="button" class="chip big" role="radio" aria-checked={mine === v} tabindex={(mine || 'o') === v ? 0 : -1} aria-label={t(`calboard.mark.${v}`)} data-cal-set={v} data-m={v} data-sfx="tick" onclick={() => onset(v)}><Mark {v} /></button>
          {/each}
        </div>
        <button type="button" class="chip big clear" aria-disabled={!mine || undefined} data-cal-set="clear" data-sfx="tick" onclick={() => mine && onset('')}>{t('calboard.fill.clear')}</button>
      </div>
    {/if}
    {#each groups as g (g.k)}
      {#if g.names.length}
        <section data-cal-group={g.k}>
          <h4>{#if g.k !== 'none'}<Mark v={g.k} />{/if}{head(g.k)} <small>{g.names.length}</small></h4>
          <NameChips names={g.names} {me} />
        </section>
      {/if}
    {/each}
  </div>
</Sheet>

<style>
  .dd { display: grid; gap: 14px; padding-bottom: 4px; }
  .go { display: flex; justify-content: space-between; gap: 8px; }
  .go .disc { gap: 2px; padding: 0 14px 0 10px; font: 700 var(--fs-s)/1 var(--font-ui); }
  .go .disc:last-child { padding: 0 10px 0 14px; }
  .mine { display: flex; align-items: center; gap: 6px; }
  .mine span { flex: none; margin-inline-end: 4px; font: 700 var(--fs-body)/1 var(--font-ui); }
  .marks { flex: 3; min-width: 0; display: flex; gap: 6px; }
  .mine .chip { flex: 1; min-width: 0; padding: 0 6px; font-size: 20px; }
  .mine .clear { font-size: var(--fs-body); }
  .mine [data-m='o'] { color: var(--leaf-text); }
  .mine [data-m='a'] { color: var(--gold-text); }
  section { display: grid; gap: 8px; }
  h4 { margin: 0; display: flex; align-items: center; gap: 6px; font: 700 var(--fs-body)/1.2 var(--font-ui); }
  h4 small { font: 600 var(--fs-s)/1 var(--font-num); color: var(--text-soft); }
  [data-cal-group='o'] h4 { color: var(--leaf-text); }
</style>
