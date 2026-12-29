<script lang="ts">
  // The fish theme's scenery behind a calendar link's page (docs/calendar.md "The friends' page"; umeway/ume's style.css):
  // the sea over the sand, fixed to the screen (iOS ignores background-attachment: fixed), sky flowers in it and six
  // rising bubbles (none with reduced motion). Its colours the page's: `--sea-top`, `--sea-bottom` (avail.ts seaVars)
  // and `--sand`; the page isolates itself (its own stacking context) so the sea sits under it, never under the site.
</script>

<div class="sea" aria-hidden="true"></div>
<div class="bubbles" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span><span></span></div>

<style>
  .sea {
    --flowers: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Ccircle cx='60' cy='49' r='10'/%3E%3Ccircle cx='70.5' cy='56.6' r='10'/%3E%3Ccircle cx='66.5' cy='68.9' r='10'/%3E%3Ccircle cx='53.5' cy='68.9' r='10'/%3E%3Ccircle cx='49.5' cy='56.6' r='10'/%3E%3Ccircle cx='170' cy='132.3' r='7'/%3E%3Ccircle cx='177.3' cy='137.6' r='7'/%3E%3Ccircle cx='174.5' cy='146.2' r='7'/%3E%3Ccircle cx='165.5' cy='146.2' r='7'/%3E%3Ccircle cx='162.7' cy='137.6' r='7'/%3E%3Ccircle cx='80' cy='176.8' r='12'/%3E%3Ccircle cx='92.6' cy='185.9' r='12'/%3E%3Ccircle cx='87.8' cy='200.7' r='12'/%3E%3Ccircle cx='72.2' cy='200.7' r='12'/%3E%3Ccircle cx='67.4' cy='185.9' r='12'/%3E%3C/svg%3E") 0 0 / 240px 240px;
    position: fixed; inset: 0; z-index: -2; background: linear-gradient(var(--sea-top), var(--sea-bottom) 60%, var(--sand) 60%);
  }
  .sea::after { content: ''; position: fixed; inset: 0; background: rgba(255, 255, 255, 0.3); -webkit-mask: var(--flowers); mask: var(--flowers); }
  .bubbles { position: fixed; inset: 0; z-index: -1; pointer-events: none; overflow: hidden; }
  .bubbles span { position: absolute; bottom: -40px; box-sizing: border-box; width: 14px; height: 14px; border: 2px solid rgba(255, 255, 255, 0.8); border-radius: 50%; animation: rise 11s linear infinite; }
  .bubbles span:nth-child(1) { left: 6%; }
  .bubbles span:nth-child(2) { left: 18%; width: 22px; height: 22px; animation-delay: 4s; animation-duration: 14s; }
  .bubbles span:nth-child(3) { left: 35%; width: 10px; height: 10px; animation-delay: 7s; }
  .bubbles span:nth-child(4) { left: 62%; width: 18px; height: 18px; animation-delay: 2s; animation-duration: 13s; }
  .bubbles span:nth-child(5) { left: 80%; animation-delay: 6s; }
  .bubbles span:nth-child(6) { left: 92%; width: 24px; height: 24px; animation-delay: 9s; animation-duration: 16s; }
  @keyframes rise { to { transform: translate(12px, -110vh); } }
  @media (prefers-reduced-motion: reduce) {
    .bubbles { display: none; }
  }
</style>
