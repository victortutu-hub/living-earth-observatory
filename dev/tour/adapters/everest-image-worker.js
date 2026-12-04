// LOT 71: the 10 m bands (B04/B03/B02) of the pass the page already chose, composed off the main thread with the page's own
// client and stretch (src/himalaya/sentinel-client.js, level 0 of the COGs). One job per worker.
// `warm` (the pre-flight) downloads and keeps the composed image of this pass in Cache Storage (one entry); the run only reads
// it: 53 MB more during the clip would hold back the page's own 20 m image.
import { createSentinelClient } from '../../../src/himalaya/sentinel-client.js';

const STORE = 'lumi-tour-everest-10m';

async function kept(url) {
  const hit = await (await caches.open(STORE)).match(url);
  if (!hit) return null;
  return { ...JSON.parse(hit.headers.get('x-image')), rgba: new Uint8ClampedArray(await hit.arrayBuffer()) };
}
async function keep(url, { rgba, ...rest }) {
  await caches.delete(STORE);
  const body = new Blob([rgba], { type: 'application/octet-stream' });
  await (await caches.open(STORE)).put(url, new Response(body, { headers: { 'x-image': JSON.stringify(rest) } }));
}

self.onmessage = async ({ data: { peak, meta, pass, warm } }) => {
  try {
    const url = new URL(`./everest-10m/${encodeURIComponent(pass.datetime)}`, self.location.href).href; // a key, not a file
    let image = await kept(url);
    let requests = 0;
    if (!image) {
      if (!warm) throw new Error('10 m image not prepared by a pre-flight');
      const client = createSentinelClient({ storage: null });
      image = await client.image(peak, meta, pass, 0);
      requests = client.requests;
      await keep(url, image);
    }
    self.postMessage({ ok: true, requests, image }, [image.rgba.buffer]);
  } catch (error) {
    self.postMessage({ ok: false, error: String(error?.message || error) });
  }
};
