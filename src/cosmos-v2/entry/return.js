// COS-V2-22: Living Cosmos inside the first page (?embedded=atlas): the way back, and the memory of the graphics card given back before the frame goes. NOT DEPLOYED.
import { MESSAGE } from './entry-path.js';
/** release(): stops the drawing and frees what it holds on the graphics card. */
export function addReturn({ release }) {
  const tell = (step) => parent.postMessage({ type: MESSAGE, step }, location.origin); const caps = document.querySelector('#cv2Head .cv2-caps'); const b = document.createElement('button'); b.id = 'cv2Return'; b.type = 'button'; b.className = 'cv2-pill'; b.setAttribute('aria-label', 'Return to the Orbital Atlas'); b.textContent = '← Orbital Atlas'; b.addEventListener('click', () => tell('return'));
  const style = document.createElement('style'); style.textContent = '#cv2Head .cv2-caps { display: flex; align-items: center; gap: 14px; margin-top: -14px; } #cv2Return { pointer-events: auto; background: rgba(5, 6, 14, 0.66); text-transform: none; letter-spacing: 0; white-space: nowrap; } @media (max-width: 899px) { #cv2Head { left: calc(12px + var(--sl)); } #cv2Head .cv2-caps { margin-top: 0; font-size: 0; gap: 0; } #cv2Return { font-size: 13px; padding: 0 14px; } }';
  document.head.append(style); caps.prepend(b);
  addEventListener('message', async (e) => { if (e.origin !== location.origin || e.source !== parent || e.data?.type !== MESSAGE || e.data.step !== 'leave') return; try { await release(); } finally { tell('left'); } }); tell('open');
}
