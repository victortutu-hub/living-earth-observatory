// LOT 106: vendor/ matches vendor/MANIFEST.json byte for byte (as tests/lib-vendor.test.js does for lib/).
// vendor/basis/ is the Basis Universal transcoder of three@0.160.0; its own version is unknown and the manifest says so.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const VENDOR = new URL('../vendor/', import.meta.url);
const manifest = JSON.parse(fs.readFileSync(new URL('MANIFEST.json', VENDOR), 'utf8'));
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const listFiles = (dir, base = '') => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listFiles(path.join(dir, e.name), `${base}${e.name}/`) : [`${base}${e.name}`]));

describe('LOT 106: vendor/ matches vendor/MANIFEST.json', () => {
  const listed = manifest.packages.flatMap((p) => p.files);

  it('every file in vendor/ is in the manifest with its size and sha256, and nothing listed is missing', () => {
    const onDisk = listFiles(fileURLToPath(VENDOR)).filter((f) => f !== 'MANIFEST.json').sort();
    expect(onDisk).toEqual(listed.map((f) => f.path).sort());
    for (const f of listed) {
      const buf = fs.readFileSync(new URL(f.path, VENDOR));
      expect([f.path, buf.length, sha256(buf)]).toEqual([f.path, f.bytes, f.sha256]);
    }
  });

  it('the Basis transcoder: both files, licence Apache-2.0, provenance three@0.160.0, version unknown with its reason', () => {
    const [basis] = manifest.packages;
    expect(basis.files.map((f) => f.path)).toEqual(['basis/basis_transcoder.js', 'basis/basis_transcoder.wasm']);
    expect(basis.license).toBe('Apache-2.0');
    expect(basis.tarball).toBe('https://registry.npmjs.org/three/-/three-0.160.0.tgz');
    expect(basis.integrity).toMatch(/^sha512-[A-Za-z0-9+/]{86}==$/);
    expect(basis.version).toBe('unknown'); // not invented: neither file states one
    expect(basis.versionReason.length).toBeGreaterThan(40);
    for (const f of basis.files) expect(f.source).toBe(`tarball:package/examples/jsm/libs/${f.path}`);
  });

  it('the files still carry no version or licence text (if one appears, the manifest must be revisited)', () => {
    const js = fs.readFileSync(new URL('basis/basis_transcoder.js', VENDOR), 'utf8');
    expect(js.startsWith('\nvar BASIS = (function() {')).toBe(true);
    expect(js).not.toMatch(/apache|copyright|@license/i);
  });

  it('the page code loads the transcoder from ./vendor/basis/', () => {
    const support = fs.readFileSync(new URL('../src/earth/ktx2-support.js', import.meta.url), 'utf8');
    expect(support).toContain("const TRANSCODER_PATH = './vendor/basis/';");
  });
});
