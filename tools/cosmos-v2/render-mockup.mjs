// COS-V2-10: renders a design mockup of docs/design/cosmos-v2/ (*.dc.html: a template of the design canvas, whose support.js is not in
// the repository) into a static page, to capture it next to the app. Local only, explicitly invoked (by tools/cosmos-v2/run-app.mjs).
// What it does: runs the mockup's Component.renderVals(), expands <sc-for list="{{x}}" as="s">…</sc-for> and {{a.b}}, keeps <helmet>'s
// styles in <head>. The web font of the mockup (Google Fonts) is dropped: both the mockup and the app are captured in the system font,
// so no request leaves the machine.
import fs from 'node:fs';
import vm from 'node:vm';

const get = (scope, expr) => expr.split('.').reduce((o, k) => (o == null ? undefined : o[k]), scope);
const fill = (text, scope) => text.replace(/\{\{\s*([\w.$]+)\s*\}\}/g, (_, e) => { const v = get(scope, e); return v === undefined ? '' : String(v); });
/** Expands the sc-for loops (not nested in the mockups) and the {{ }} values. */
export function expand(template, values) {
  const looped = template.replace(/<sc-for\s+list="\{\{\s*([\w.$]+)\s*\}\}"\s+as="(\w+)"[^>]*>([\s\S]*?)<\/sc-for>/g,
    (_, list, as, body) => (get(values, list) ?? []).map((item) => fill(body, { ...values, [as]: item })).join(''));
  return fill(looped, values);
}
/** The values of the mockup's Component (its script, run in a sandbox with a bare DCLogic). */
export function valuesOf(html) {
  const script = html.match(/<script type="text\/x-dc"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!script) return {};
  const ctx = { Math, Number, String, Array, Object, JSON }; vm.createContext(ctx);
  return vm.runInContext(`class DCLogic {}\n${script}\n;new Component().renderVals()`, ctx);
}
/** The static page of a mockup. */
export function renderMockup(html) {
  const body = html.match(/<x-dc>([\s\S]*?)<\/x-dc>/)?.[1] ?? '';
  const helmet = body.match(/<helmet>([\s\S]*?)<\/helmet>/)?.[1] ?? '';
  const head = helmet.replace(/<link[^>]*fonts\.(googleapis|gstatic)\.com[^>]*>\s*/g, '');
  const content = expand(body.replace(/<helmet>[\s\S]*?<\/helmet>/, ''), valuesOf(html));
  const title = html.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? 'mockup';
  return `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>${title} (rendered for COS-V2-10)</title>${head}</head><body>${content}</body></html>\n`;
}

if (process.argv[1] && process.argv[1].endsWith('render-mockup.mjs')) {
  const [from, to] = process.argv.slice(2);
  fs.writeFileSync(to, renderMockup(fs.readFileSync(from, 'utf8')));
  console.log(`written ${to}`);
}
