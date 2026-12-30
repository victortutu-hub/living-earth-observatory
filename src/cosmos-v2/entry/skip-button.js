// COS-V2-22: "Skip", the same button on the first page and on the Cosmos page. NOT DEPLOYED.
export function skipButton(doc, go) {
  const b = doc.createElement('button'); b.type = 'button'; b.id = 'cosmosEntrySkip'; b.textContent = 'Skip'; b.setAttribute('aria-label', 'Skip the entrance to Living Cosmos');
  b.style.cssText = 'position:fixed;z-index:1010;top:max(14px,env(safe-area-inset-top));right:max(14px,env(safe-area-inset-right));min-width:64px;height:44px;padding:0 18px;border:1px solid rgba(238,241,255,.22);border-radius:22px;background:rgba(5,6,14,.66);color:#eef1ff;font:400 13px/1 Inter,system-ui,sans-serif;letter-spacing:0;cursor:pointer';
  b.addEventListener('click', go); return b;
}
