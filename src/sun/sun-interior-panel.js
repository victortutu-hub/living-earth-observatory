// INS-04: the detail panel of "Inside the Sun" (the 3D scene and the 2D diagram alike): the facts of one shell
// (sun-interior-facts.js), each sentence with its computation and its source link. DOM only; no three.js.
// It closes with its own button, a click outside (the caller decides what "outside" is) or Esc (the caller: the first Esc
// closes the panel, the next one the scene).

const BOX = 'background:rgba(3,6,13,0.92);color:#e3eef6;border:1px solid rgba(227,238,246,0.18);border-radius:4px;';
const TAG = {
  COMPUTED: 'color:#c4d4e2;border:1px dotted rgba(155,176,196,0.8);',
  OBSERVED: 'color:#67e8f9;border:1px solid rgba(103,232,249,0.4);',
};

/**
 * @param {{ doc: Document, host: HTMLElement, compact: boolean, onClose?: () => void }} options
 * @returns {{ node: HTMLElement, show: (facts: object) => void, hide: () => void, readonly open: boolean, readonly shell: number|null,
 *   contains: (target: unknown) => boolean }}
 */
export function createInteriorPanel({ doc, host, compact, onClose = () => {} }) {
  const node = doc.createElement('aside');
  node.className = 'sun-interior-panel';
  node.setAttribute('role', 'region');
  node.setAttribute('aria-label', 'Details of the selected layer');
  node.hidden = true;
  node.style.cssText = `position:absolute;z-index:2;box-sizing:border-box;overflow:auto;${BOX}`
    + `font:500 ${compact ? '10.5px/1.45' : '11.5px/1.5'} Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:8px 10px 9px;pointer-events:auto;`
    + (compact ? 'left:8px;right:8px;bottom:58px;max-height:46%;' : 'right:14px;top:14px;width:360px;max-height:calc(100% - 96px);');
  host.append(node);
  let shell = null;
  let open = false;

  const el = (tag, css, text) => { const n = doc.createElement(tag); if (css) n.style.cssText = css; if (text !== undefined) n.textContent = text; return n; };
  const sourceLink = (source) => {
    const a = el('a', 'color:#9fd8ff;text-decoration:underline;word-break:break-word;', source.ref);
    a.href = source.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    return a;
  };

  function show(facts) {
    if (!facts) return;
    node.replaceChildren?.();
    if (!node.replaceChildren) node.children.length = 0;
    shell = facts.id;
    node.dataset.shell = String(facts.id);
    const head = el('div', 'display:flex;align-items:center;gap:6px;margin-bottom:6px;');
    const tag = el('span', `display:inline-block;padding:0 4px;font-size:9.5px;line-height:14px;letter-spacing:0.08em;text-transform:uppercase;${TAG[facts.tag] || TAG.COMPUTED}`, facts.tag);
    const name = el('strong', 'font-weight:600;flex:1;', `${facts.id} ${facts.name}`);
    const close = el('button', 'cursor:pointer;border:1px solid rgba(227,238,246,0.35);background:transparent;color:#e3eef6;border-radius:3px;padding:0 6px;font:inherit;line-height:18px;', '×');
    close.type = 'button';
    close.className = 'sun-interior-panel-close';
    close.setAttribute('aria-label', 'Close the details');
    close.addEventListener('click', () => { hide(); onClose(); });
    head.append(tag, name, close);
    node.append(head);
    const rows = el('div', 'display:grid;grid-template-columns:auto 1fr;gap:1px 8px;margin-bottom:6px;');
    facts.rows.forEach(([label, value]) => {
      rows.append(el('span', 'color:#8fa3b5;white-space:nowrap;', label));
      const cell = el('span', 'color:#e3eef6;');
      if (typeof value === 'string') cell.textContent = value; else cell.append(sourceLink(value));
      rows.append(cell);
    });
    node.append(rows);
    facts.sentences.forEach((sentence) => {
      const block = el('div', 'margin-top:6px;padding-top:5px;border-top:1px solid rgba(227,238,246,0.12);');
      block.className = 'sun-interior-fact';
      block.dataset.kind = sentence.kind;
      block.append(el('div', 'color:#f2f7fb;', sentence.text));
      block.append(el('div', 'color:#9fb2c3;font-size:0.9em;', `computed: ${sentence.computation}`));
      const src = el('div', 'color:#9fb2c3;font-size:0.9em;', 'source: ');
      src.append(sourceLink(sentence.source));
      block.append(src);
      node.append(block);
    });
    // INS-06: the textures drawn on this shell: the sentence, its tag and what drives it.
    (facts.textures || []).forEach((texture) => {
      const block = el('div', 'margin-top:6px;padding-top:5px;border-top:1px solid rgba(227,238,246,0.12);');
      block.className = 'sun-interior-texture';
      block.dataset.texture = texture.id;
      const line = el('div', 'color:#f2f7fb;');
      line.append(el('span', `display:inline-block;margin-right:5px;padding:0 4px;font-size:9px;line-height:13px;letter-spacing:0.06em;text-transform:uppercase;${/^SIMULATED/.test(texture.tag) ? 'color:#d8cdfd;border:1px dashed rgba(196,181,253,0.7);' : TAG.COMPUTED}`, texture.tag));
      line.append(el('span', '', `Texture: ${texture.sentence}`));
      block.append(line, el('div', 'color:#9fb2c3;font-size:0.9em;', `driven by ${texture.driver.quantity}: ${texture.driver.formula}`));
      node.append(block);
    });
    node.hidden = false;
    open = true;
  }

  function hide() {
    node.hidden = true;
    open = false;
    shell = null;
    delete node.dataset.shell;
  }

  function contains(target) {
    for (let n = target; n; n = n.parentNode || n.parent || null) if (n === node) return true;
    return false;
  }

  return {
    node, show, hide, contains,
    get open() { return open; },
    get shell() { return shell; },
  };
}
