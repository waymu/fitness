<script lang="ts">
  // The friends' page of a 空き予定 calendar (docs/calendar.md "The friends' page"): umeway/ume's page, its markup and
  // styles ported as they were (index.html, style.css, app.js), read-only, always in Japanese. The banner: 梅田の
  // スケジュール on the wooden sign, the greeting 「{name}、会いたいよ！」 in the bubble (none without a name); the board on
  // paper: ‹ 2027年1月 › (the calendar's months only), the legend (○：参加できる ✕：参加できない ―：未回答), 月…日 and the
  // month on the month's grid lines (土 blue, 日・祝 red, today a yellow ring; a holiday's name in its cell from 560 px),
  // ○ rose and ✕ navy drawn in CSS, then ○ n日・× n日 with 今日 (back to this month), and the month's holidays. The
  // month's colours (avail.ts seaVars; the browser's theme-color too) follow the month shown. `fish` (the fish theme,
  // lib/calendar/fish.ts, its own chunk): the sea over the sand with sky flowers and rising bubbles, the month's two fish
  // either side of the sign, each day's fish in its corner, flowers on the days outside the month; without it, the
  // same page on the month's pale colour.
  import type { CalSync } from '#lib/calendar/sync.svelte.ts';
  import { availCount, availMark, seaOf, seaVars } from '#lib/calendar/avail.ts';
  import { dayCol, shownMonth } from '#lib/calendar/grid.ts';
  import { jpHoliday } from '#lib/calendar/jpHolidays.ts';
  import { calDates } from '#lib/contract/calendar.ts';
  import { t } from '#lib/i18n/index.ts';
  import { dayKey, minuteNow } from '#lib/time/clock.ts';
  import Phrases from '#lib/components/ui/Phrases.svelte';

  type FishKit = typeof import('#lib/calendar/fish.ts');
  let { sync, fish = null }: { sync: CalSync; fish?: FishKit | null } = $props();

  const WEEKDAYS = '月火水木金土日';
  const data = $derived(sync.data);
  const today = $derived(dayKey(minuteNow()));
  let stepped = $state<string | null>(null);
  const month = $derived(shownMonth(data.months, stepped, today));
  const at = $derived(data.months.indexOf(month));
  const label = $derived(`${+month.slice(0, 4)}年${+month.slice(5, 7)}月`);
  const days = $derived(calDates([month]));
  /** The days of the months around it in the first and last weeks (Monday first). */
  const leading = $derived(dayCol(days[0]));
  const trailing = $derived((7 - ((leading + days.length) % 7)) % 7);
  const n = $derived(availCount(data, month));
  const holidays = $derived(days.flatMap((d) => { const h = jpHoliday(d); return h ? [`${+d.slice(8)}日 ${h.ja}`] : []; }).join('・'));
  /** 今日: shown while another month is, today's being one of the calendar's. */
  const thisMonth = $derived(today.slice(0, 7));
  const seeds = $derived(fish?.bannerSeeds(month));

  const word = (v: string) => t(v === 'o' ? 'calboard.mark.o' : v === 'x' ? 'calboard.mark.x' : 'link.ume.none');
  function dayLabel(d: string, v: string): string {
    const h = jpHoliday(d);
    return `${+d.slice(5, 7)}月${+d.slice(8)}日（${WEEKDAYS[dayCol(d)]}）${h ? ` ${h.ja}` : ''}：${word(v)}`;
  }

  // (the browser's bar and the page round the board in the month's colours, as ume's page set them; put back on leaving)
  $effect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]'), root = document.documentElement;
    const was = { theme: meta?.content, bg: root.style.background };
    if (meta) meta.content = seaOf(month)[0];
    root.style.background = fish ? '#f4e3b5' : seaOf(month)[3];
    return () => {
      if (meta && was.theme) meta.content = was.theme;
      root.style.background = was.bg;
    };
  });
</script>

{#snippet flower(i: number)}
  {#if fish}<svg viewBox="0 0 40 40" aria-hidden="true"><g fill="none" stroke={fish.FLOWERS[i % fish.FLOWERS.length]} stroke-width="2.5">
    {#each [0, 72, 144, 216, 288] as a (a)}<ellipse cx="20" cy="9" rx="6" ry="9" transform="rotate({a} 20 20)" />{/each}<circle cx="20" cy="20" r="4" /></g></svg>{/if}
{/snippet}

<div class="page" class:fish={!!fish} style={seaVars(month)} data-cal-board data-cal-type="avail" data-mode="view" data-cal-fish={fish ? month : undefined}>
  {#if fish}
    <div class="sea" aria-hidden="true"></div>
    <div class="bubbles" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span><span></span></div>
  {/if}

  <header class="banner">
    <div class="banner-inner">
      {#if seeds}<img class="banner-fish" src={fish?.fishSrc(seeds[0], false)} alt="" />{/if}
      <div class="banner-center">
        <h1 class="sign">{t('link.avail')}</h1>
        {#if data.opts.to}<p class="speech" data-cal-hi><Phrases text={t('calboard.hi', { name: data.opts.to })} /></p>{/if}
      </div>
      {#if seeds}<img class="banner-fish banner-fish--right" src={fish?.fishSrc(seeds[1], false)} alt="" />{/if}
    </div>
  </header>

  <div class="board">
    <div class="toolbar">
      <div class="month-nav">
        <button type="button" class="pill-btn" aria-label={t('calboard.month.prev')} disabled={at <= 0} data-month-prev onclick={() => (stepped = data.months[at - 1])}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"></path></svg>
        </button>
        <h2 class="month-label" aria-live="polite" data-month={month}>{label}</h2>
        <button type="button" class="pill-btn" aria-label={t('calboard.month.next')} disabled={at >= data.months.length - 1} data-month-next onclick={() => (stepped = data.months[at + 1])}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"></path></svg>
        </button>
      </div>
      <ul class="legend" data-cal-key>
        <li><span class="mark mark--free" aria-hidden="true"></span>：{t('calboard.mark.o')}</li>
        <li><span class="mark mark--busy" aria-hidden="true"></span>：{t('calboard.mark.x')}</li>
        <li><span class="mark mark--none" aria-hidden="true"></span>：{t('link.ume.none')}</li>
      </ul>
    </div>

    <div class="calendar">
      <div class="weekdays" aria-hidden="true">{#each WEEKDAYS as w, i (w)}<span class:sat={i === 5} class:sun={i === 6}>{w}</span>{/each}</div>
      <div class="calendar-grid" data-cal-grid>
        {#each { length: leading } as _, i (i)}<span class="day-blank">{@render flower(i)}</span>{/each}
        {#each days as d (d)}
          {@const v = availMark(data, d)}
          {@const h = jpHoliday(d)}
          {@const col = dayCol(d)}
          <div class="day" class:is-sat={col === 5} class:is-sun={col === 6} class:is-holiday={!!h} class:is-today={d === today} class:is-free={v === 'o'} class:is-busy={v === 'x'}
            role="img" aria-label={dayLabel(d, v)} aria-current={d === today ? 'date' : undefined} data-day={d} data-mark={v === 'o' || v === 'x' ? v : 'none'}>
            <span class="day-num">{+d.slice(8)}</span>
            {#if h}<span class="day-holiday" aria-hidden="true">{h.ja}</span>{/if}
            <span class="mark" aria-hidden="true"></span>
            {#if fish}<img class="day-fish" src={fish.fishSrc(d, true)} alt="" decoding="async" />{/if}
          </div>
        {/each}
        {#each { length: trailing } as _, i (i)}<span class="day-blank">{@render flower(leading + i)}</span>{/each}
      </div>
    </div>

    <div class="board-footer">
      <p class="month-summary" aria-live="polite" data-cal-sum><Phrases text={n.o + n.x ? t('link.ume.sum', { o: n.o, x: n.x }) : t('link.ume.empty')} /></p>
      {#if month !== thisMonth && data.months.includes(thisMonth)}
        <button type="button" class="pill-btn pill-btn--text" data-cal-today onclick={() => (stepped = thisMonth)}>{t('link.ume.today')}</button>
      {/if}
    </div>
    {#if holidays}<p class="month-holidays" data-cal-holidays><Phrases text={t('link.ume.holidays', { list: holidays })} /></p>{/if}
  </div>
  <div class="site-footer"></div>
</div>

<style>
  /* (umeway/ume's style.css, its rules as they were: ume's :root and body are .page here, its fixed sea .sea; the
     app's own body and heading rules, theme.css, undone: ume's page had the browser's) */
  .page {
    --sand: #f4e3b5; --sand-edge: #e2c98a; --paper: #fbf5e6; --paper-edge: #e3d3ab; --wood: #9a6a3c; --wood-dark: #5a3a1e; --sign-text: #fff4d6; --ink: #1b1b1b;
    --navy: #1f3a6b; --text-soft: #5c5040; --red: #d8344a; --blue: #2a56a8; --free: #e8506a; --today: #f5b400; --sat-bg: #eef4ff; --sun-bg: #fff0f2;
    --shadow: 0 6px 18px rgba(31, 58, 107, 0.18);
    --flowers: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Ccircle cx='60' cy='49' r='10'/%3E%3Ccircle cx='70.5' cy='56.6' r='10'/%3E%3Ccircle cx='66.5' cy='68.9' r='10'/%3E%3Ccircle cx='53.5' cy='68.9' r='10'/%3E%3Ccircle cx='49.5' cy='56.6' r='10'/%3E%3Ccircle cx='170' cy='132.3' r='7'/%3E%3Ccircle cx='177.3' cy='137.6' r='7'/%3E%3Ccircle cx='174.5' cy='146.2' r='7'/%3E%3Ccircle cx='165.5' cy='146.2' r='7'/%3E%3Ccircle cx='162.7' cy='137.6' r='7'/%3E%3Ccircle cx='80' cy='176.8' r='12'/%3E%3Ccircle cx='92.6' cy='185.9' r='12'/%3E%3Ccircle cx='87.8' cy='200.7' r='12'/%3E%3Ccircle cx='72.2' cy='200.7' r='12'/%3E%3Ccircle cx='67.4' cy='185.9' r='12'/%3E%3C/svg%3E") 0 0 / 240px 240px;
    position: relative; isolation: isolate; min-height: 100vh; min-height: 100dvh; overflow-x: hidden;
    color: var(--navy); line-height: 1.4; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; background: var(--head-bg);
    font-weight: 400; font-feature-settings: normal; -webkit-font-smoothing: auto; word-break: normal; line-break: auto; overflow-wrap: normal;
    font-family: 'Hiragino Maru Gothic ProN', 'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic', 'Meiryo', 'Noto Sans JP', system-ui, sans-serif;
  }
  .page.fish { background: var(--sand); }
  .page *, .page *::before, .page *::after { box-sizing: border-box; }
  button { font: inherit; touch-action: manipulation; -webkit-tap-highlight-color: transparent; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }

  /* ---- Scenery: fixed sea, sky flowers, bubbles (iOS ignores background-attachment: fixed) */
  .sea { position: fixed; inset: 0; z-index: -2; background: linear-gradient(var(--sea-top), var(--sea-bottom) 60%, var(--sand) 60%); }
  .sea::after { content: ''; position: fixed; inset: 0; background: rgba(255, 255, 255, 0.3); -webkit-mask: var(--flowers); mask: var(--flowers); }
  .bubbles { position: fixed; inset: 0; z-index: -1; pointer-events: none; overflow: hidden; }
  .bubbles span { position: absolute; bottom: -40px; width: 14px; height: 14px; border: 2px solid rgba(255, 255, 255, 0.8); border-radius: 50%; animation: rise 11s linear infinite; }
  .bubbles span:nth-child(1) { left: 6%; }
  .bubbles span:nth-child(2) { left: 18%; width: 22px; height: 22px; animation-delay: 4s; animation-duration: 14s; }
  .bubbles span:nth-child(3) { left: 35%; width: 10px; height: 10px; animation-delay: 7s; }
  .bubbles span:nth-child(4) { left: 62%; width: 18px; height: 18px; animation-delay: 2s; animation-duration: 13s; }
  .bubbles span:nth-child(5) { left: 80%; animation-delay: 6s; }
  .bubbles span:nth-child(6) { left: 92%; width: 24px; height: 24px; animation-delay: 9s; animation-duration: 16s; }

  /* ---- Banner */
  .banner { position: relative; max-width: 760px; margin: 0 auto; padding: max(14px, env(safe-area-inset-top)) max(8px, env(safe-area-inset-right)) 0 max(8px, env(safe-area-inset-left)); }
  .fish .banner::after {
    content: ''; position: absolute; left: 0; right: 0; bottom: 0; z-index: -1; height: 28px; background: var(--sand);
    border-top: 3px solid var(--sand-edge); border-radius: 50% 50% 0 0 / 14px 14px 0 0;
  }
  .banner-inner { display: flex; align-items: flex-end; justify-content: space-between; gap: 4px; }
  .banner-fish { flex: none; display: block; width: clamp(80px, 23vw, 130px); height: auto; aspect-ratio: 132 / 222; transform-origin: 50% 100%; }
  .banner-fish--right { scale: -1 1; }
  .banner-center { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 10px; padding-bottom: 34px; }
  .page:not(.fish) .banner-center { padding-bottom: 18px; }
  .sign {
    font-family: inherit; line-height: inherit; letter-spacing: 0.02em !important;
    margin: 0; padding: 8px 12px; border: 3px solid var(--wood-dark); border-radius: 12px;
    background: repeating-linear-gradient(0deg, transparent 0 9px, rgba(90, 58, 30, 0.25) 9px 11px), var(--wood);
    color: var(--sign-text); font-size: clamp(1rem, 4.6vw, 2rem); font-weight: 800; letter-spacing: 0.02em; white-space: nowrap; text-align: center;
    text-shadow: 2px 2px 0 var(--wood-dark); box-shadow: 3px 4px 0 rgba(90, 58, 30, 0.45); transform: rotate(-2deg);
  }
  .speech {
    position: relative; align-self: flex-start; max-width: 100%; margin: 0; padding: 8px 14px; border: 3px solid var(--ink); border-radius: 18px;
    background: #fff; color: var(--ink); font-size: clamp(0.95rem, 4.2vw, 1.2rem); font-weight: 800; overflow-wrap: anywhere;
  }
  .page:not(.fish) .speech { align-self: center; }
  .fish .speech::before {
    content: ''; position: absolute; left: -10px; bottom: 6px; width: 16px; height: 16px; background: #fff;
    border-left: 3px solid var(--ink); border-bottom: 3px solid var(--ink); transform: rotate(30deg) skewX(-10deg);
  }

  /* ---- Board */
  .board { max-width: 760px; margin: 0 max(6px, env(safe-area-inset-right)) 0 max(6px, env(safe-area-inset-left)); padding: 10px; border: 2px solid var(--paper-edge); border-radius: 20px; background: var(--paper); box-shadow: var(--shadow); }
  @media (min-width: 780px) { .board { margin: 0 auto; } }
  .toolbar { display: flex; flex-direction: column; align-items: center; gap: 8px; margin-bottom: 10px; }
  .month-nav { display: flex; align-items: center; gap: 8px; }
  .month-label { font-family: inherit; font-weight: 700; line-height: inherit; margin: 0; min-width: 7.5em; color: var(--wood-dark); font-size: clamp(1.3rem, 5.5vw, 1.7rem); text-align: center; }
  .pill-btn {
    display: grid; place-items: center; min-width: 44px; min-height: 44px; padding: 0; border: 2px solid var(--paper-edge); border-radius: 14px;
    background: #fff; color: var(--wood-dark); font-weight: 700; cursor: pointer; box-shadow: 0 2px 0 var(--paper-edge);
  }
  .pill-btn:active:not(:disabled) { transform: translateY(2px); box-shadow: none; }
  .pill-btn:disabled { opacity: 0.35; cursor: default; }
  .pill-btn--text { padding: 0 18px; }
  .pill-btn:focus-visible { outline: 3px solid var(--today); outline-offset: 2px; border-radius: 12px; }
  .legend {
    display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 12px; margin: 0; padding: 6px 12px; list-style: none;
    border: 2px solid var(--paper-edge); border-radius: 999px; background: #fff; color: var(--text-soft); font-size: 0.8rem; font-weight: 700;
  }
  .legend li { display: flex; align-items: center; gap: 4px; white-space: nowrap; }
  .legend .mark { width: 18px; height: 18px; }

  /* ---- Calendar grid */
  .calendar { display: grid; gap: 2px; overflow: hidden; border: 2px solid var(--grid-line); border-radius: 14px; background: var(--grid-line); }
  .weekdays, .calendar-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 2px; }
  .weekdays span { padding: 6px 0; background: var(--head-bg); font-weight: 800; text-align: center; }
  .weekdays .sat { color: var(--blue); background: var(--sat-bg); }
  .weekdays .sun { color: var(--red); background: var(--sun-bg); }
  .day, .day-blank { position: relative; width: 100%; min-width: 0; min-height: 68px; aspect-ratio: 1 / 1.1; background: #fff; }
  .day { padding: 0; border: 0; color: var(--navy); }
  .day.is-sat { background: var(--sat-bg); }
  .day.is-sun, .day.is-holiday { background: var(--sun-bg); }
  .day.is-today { box-shadow: inset 0 0 0 3px var(--today); }
  .day-blank { display: grid; place-items: center; }
  .day-blank svg { width: 46%; max-width: 44px; opacity: 0.8; }
  .day-num { position: absolute; top: 3px; left: 5px; font-size: clamp(0.8rem, 3.4vw, 1.05rem); font-weight: 800; }
  .day.is-sat .day-num { color: var(--blue); }
  .day.is-sun .day-num, .day.is-holiday .day-num { color: var(--red); }
  /* (holiday names only fit in cells on wider screens; phones read the list under the calendar) */
  .day-holiday { display: none; position: absolute; top: 22px; left: 3px; right: 2px; overflow: hidden; color: var(--red); font-size: 0.68rem; font-weight: 700; line-height: 1.1; text-align: left; white-space: nowrap; }
  @media (min-width: 560px) { .day-holiday { display: block; } }
  .day-fish { position: absolute; right: 1px; bottom: 0; display: block; width: 56%; height: auto; aspect-ratio: 120 / 136; pointer-events: none; }

  /* ---- ○ / × / — marks (day cells and legend) */
  .mark { position: relative; display: inline-block; width: clamp(16px, 4.6vw, 30px); height: clamp(16px, 4.6vw, 30px); --stroke: clamp(2.5px, 0.8vw, 4px); }
  .day .mark { position: absolute; top: 50%; left: 28%; transform: translate(-50%, -50%); }
  .page:not(.fish) .day .mark { left: 50%; }
  .day.is-free .mark, .mark--free { border: var(--stroke) solid var(--free); border-radius: 50%; }
  .day.is-busy .mark::before, .day.is-busy .mark::after, .mark--busy::before, .mark--busy::after, .mark--none::before {
    content: ''; position: absolute; top: 50%; left: -4%; width: 108%; height: var(--stroke); border-radius: 2px; background: var(--blue); transform: translateY(-50%) rotate(45deg);
  }
  .day.is-busy .mark::after, .mark--busy::after { transform: translateY(-50%) rotate(-45deg); }
  .mark--none::before { background: #b9b2a3; transform: translateY(-50%); }

  /* ---- Under the calendar */
  .board-footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 10px; }
  .month-summary { margin: 0; color: var(--text-soft); font-weight: 700; }
  .month-holidays { margin: 6px 0 0; color: var(--red); font-size: 0.85rem; font-weight: 700; }
  .site-footer { height: calc(28px + env(safe-area-inset-bottom)); }

  @keyframes rise { to { transform: translate(12px, -110vh); } }

  /* ---- Small iPhones (SE / mini) */
  @media (max-width: 380px) {
    .board { padding: 8px 6px; }
    .legend { gap: 2px 8px; padding: 5px 10px; border-radius: 16px; font-size: 0.72rem; }
    .banner-fish { width: 70px; }
    .speech { padding: 6px 10px; font-size: 0.85rem; }
    .day-num { left: 3px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .bubbles { display: none; }
  }
</style>
