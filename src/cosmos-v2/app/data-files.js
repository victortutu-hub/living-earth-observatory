// COS-V2-15: the files of the data, under names that hold the hash of their content (docs/cosmos-v2-loading.md). A small list, files.json, asked for
// again at every visit, says which file is which; the files themselves never change, so the browser keeps them. NOT DEPLOYED (Living Cosmos v2).
//
// Never a new list with an old file: everything a visit reads comes from one list (its `build`). If a file of it is gone or has another length, the
// list is read again, once: the same build, the file is asked for once more past the cache; another build before anything was used, that one is
// taken; another build later, or a second failure, is said (DataChanged, or the error).
import { RangeRefused, fetchRange } from '../engine/range-fetch.js';

export const FILES_FORMAT = 'luminomorphism.cosmos-v2-files/1';
export class DataChanged extends Error { constructor() { super('the data of this page were renewed meanwhile: load the page again'); this.name = 'DataChanged'; } }

/** gzip -> the bytes before it; bytes that are not gzip (a server that unpacked them itself) as they are. */
export async function unpack(buffer) {
  const b = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength)); if (b[0] !== 0x1f || b[1] !== 0x8b) return buffer;
  if (typeof DecompressionStream === 'undefined') throw new Error('this browser cannot unpack the data (it is older than 2023): update it');
  return new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

/**
 * base: the folder (URL); read(url, type, fetchOptions) -> data: a whole file through the shared request runtime. Returns { ready(), whole(name), json(name),
 * range(name, start, end), get(key, url, type, options) (the getter of session.js and star-source.js, by the last part of the address), ranges }.
 * ranges: null until the server has answered one, then true or false; when false no other range is asked for. onRefused(): told once.
 */
export function createDataFiles({ base, read, range = fetchRange, onRefused = () => {}, now = () => performance.now() }) {
  let list = null; let used = false; let again = null; let refused = null; const kept = new Map(); const times = [];
  const load = async (cache) => { const l = await read(new URL('files.json', base), 'json', { cache }); if (l?.format !== FILES_FORMAT) throw new Error(`the list of the data: format ${l?.format}, expected ${FILES_FORMAT}`); return l; };
  const ready = () => { list ??= load('no-cache'); list.catch(() => { list = null; }); return list; };
  const entry = (l, name) => { const e = l.files[name]; if (!e) throw new Error(`${name} is not in the list of the data`); return e; };
  /** Runs one(entry, retried); after a mismatch reads the list again, once for the page, and tries once more. */
  async function from(name, one) {
    const l = await ready(); try { const out = await one(entry(l, name), false); used = true; return out; } catch (e) {
      if (e instanceof RangeRefused || !(e.mismatch || [404, 410, 416].includes(e.status))) throw e;
      const mine = await ready(); if (mine.build === l.build) { again ??= load('reload'); const fresh = await again; if (fresh.build !== l.build) { if (used) throw new DataChanged(); list = Promise.resolve(fresh); } }
      else if (used) throw new DataChanged();
      try { const out = await one(entry(await ready(), name), true); used = true; return out; } catch (e2) { throw Object.assign(new Error(`${name}: ${e2.message}`), { status: e2.status }); }
    }
  }
  /** COS-V2-24: a file may be kept in parts (files.json: parts [{ file, bytes }], in order; the archives of the launch stay small): the same range, asked of the part or the parts that hold it. */
  async function cut(e, start, end, options) {
    if (!e.parts) return range(new URL(e.file, base), start, end, options); const got = []; let at = 0;
    for (const p of e.parts) { const a = Math.max(start, at); const b = Math.min(end, at + p.bytes); if (a < b) got.push(await range(new URL(p.file, base), a - at, b - at, options)); at += p.bytes; }
    if (got.length === 1) return got[0]; const out = new Uint8Array(end - start); let n = 0; for (const g of got) { out.set(new Uint8Array(g), n); n += g.byteLength; } return out.buffer;
  }
  const statusOf = (e) => e.status ?? e.cause?.status;
  const early = new Map(); // COS-V2-22: asked for ahead, each given to the first who asks for it
  async function whole(name) {
    if (early.has(name)) { const p = early.get(name); early.delete(name); return p; } if (kept.has(name)) return kept.get(name);
    const p = from(name, async (e, retried) => {
      let packed; try { packed = await read(new URL(e.file, base), 'arrayBuffer', retried ? { cache: 'reload' } : {}); } catch (x) { throw Object.assign(new Error(x.message), { status: statusOf(x) }); }
      const t0 = now(); let out; try { out = e.raw === undefined ? packed : await unpack(packed); } catch (x) { throw Object.assign(new Error(`cannot be unpacked (${x.message})`), { mismatch: typeof DecompressionStream !== 'undefined' }); }
      times.push({ name, bytes: packed.byteLength, raw: out.byteLength, ms: now() - t0 }); if (out.byteLength !== (e.raw ?? e.bytes)) throw Object.assign(new Error(`${out.byteLength} bytes instead of ${e.raw ?? e.bytes}`), { mismatch: true }); return out;
    });
    kept.set(name, p); const drop = () => { kept.delete(name); }; p.then(drop, drop); return p; // two asking at once share one request; the browser's cache keeps the file
  }
  const files = {
    ready, whole, times, /** COS-V2-22: files wanted soon, asked for now, in this order; one that fails is asked for again by whoever needs it. */
    ahead(names) { for (const name of names) { if (early.has(name) || kept.has(name)) continue; const p = whole(name); early.set(name, p); p.catch(() => { if (early.get(name) === p) early.delete(name); }); } }, json: async (name) => JSON.parse(new TextDecoder().decode(await whole(name))),
    get ranges() { return refused === null ? null : !refused; },
    async range(name, start, end) {
      if (refused) throw new RangeRefused(name);
      try { const out = await from(name, (e, retried) => { if (end > e.bytes) throw new Error(`${name}: asked for bytes past its end`); return cut(e, start, end, retried ? { cache: 'reload' } : {}); }); refused = false; return out; } catch (e) {
        if (e instanceof RangeRefused) { const first = refused !== true; refused = true; if (first) onRefused(e); } throw e;
      }
    },
    /** (key, url, responseType, fetchOptions) -> data, as the getter of session.js: the address says which file, wherever it was before. */
    async get(key, url, type, options = {}) {
      const name = decodeURIComponent(url.pathname.split('/').pop()); const l = await ready(); if (!l.files[name]) return read(url, type, options);
      const m = /^bytes=(\d+)-(\d+)$/.exec(options.headers?.Range ?? ''); if (m) return files.range(name, Number(m[1]), Number(m[2]) + 1); return type === 'json' ? files.json(name) : files.whole(name);
    },
  };
  return files;
}
