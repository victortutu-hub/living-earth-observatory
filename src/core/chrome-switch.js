// LOT 60: the clean frame of the manifest tour (perfApi setChrome, used only by dev/tour/ through ?tour=1 on a local
// host). 'none' hides the page's own interface (panels, bars) with an inline visibility, so only the scene remains;
// the tour's caption carries the provenance meanwhile. 'default' restores every element exactly as it was. Labels in
// the scene (e.g. the Himalaya summit labels) are a separate group, kept only when asked. Nothing persists
// (no storage); in normal use nothing calls it.
export const CHROME_MODES = Object.freeze(['none', 'default']);

/** groups: { ui: () => Element[], labels?: () => Element[] }; onChange(state) after each switch. */
export function createChromeSwitch(groups, { onChange = () => {} } = {}) {
  const saved = new Map();
  let state = Object.freeze({ mode: 'default', labels: true });

  const hide = (el) => {
    if (!el?.style) return;
    if (!saved.has(el)) saved.set(el, el.style.visibility);
    el.style.visibility = 'hidden';
  };
  const restoreAll = () => {
    for (const [el, value] of saved) el.style.visibility = value;
    saved.clear();
  };

  return Object.freeze({
    set(mode, { labels = false } = {}) {
      if (!CHROME_MODES.includes(mode)) throw new TypeError(`unknown chrome mode: ${mode}`);
      restoreAll();
      if (mode === 'none') {
        for (const el of groups.ui()) hide(el);
        if (!labels) for (const el of groups.labels?.() || []) hide(el);
      }
      state = Object.freeze({ mode, labels: mode === 'default' ? true : Boolean(labels) });
      onChange(state);
      return state;
    },
    get state() { return state; },
  });
}
