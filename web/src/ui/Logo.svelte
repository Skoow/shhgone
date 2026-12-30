<!-- Marque (scripts/gen-logo.mjs) et nom, à la couleur du texte. -->
<span class="logo" role="img" aria-label="Shhgone" translate="no">
  <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
    <circle cx="50" cy="50" r="50" fill="currentColor" />
    <g transform="translate(24 24) scale(.52)">
      <path d="M77 22H37.5a14 14 0 0 0 0 28h25a14 14 0 0 1 0 28H47" fill="none" stroke="var(--bg)" stroke-width="13" stroke-linecap="round" stroke-linejoin="round" />
      <circle cx="23.5" cy="78" r="6" fill="var(--bg)" />
    </g>
  </svg>
  <span aria-hidden="true">Shhgone</span>
</span>

<style>
  .logo {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    color: var(--text);
    font-size: 1.3125rem;
    font-weight: 660;
    letter-spacing: -0.03em;
    line-height: 1;
  }
  svg {
    display: block;
    width: 32px;
    height: 32px;
  }
  /* Couleurs forcées : Chromium ne les applique pas dans le SVG. */
  @media (forced-colors: active) {
    svg {
      --bg: Canvas;
      color: CanvasText;
    }
  }
</style>
