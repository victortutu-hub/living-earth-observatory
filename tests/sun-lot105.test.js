// LOT 105: the Living Sun image credits are final (the official acknowledgement wording), text only. No provisional mark
// is left in the footer, the C2 status or the sources panel; NOAA/SWPC credits unchanged. No network.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SOURCE_DEFINITIONS } from '../src/config/source-registry.js';
import { coronaMessage } from '../src/sun/sun-app.js';

const text = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const SDO = 'Courtesy of NASA/SDO and the AIA, EVE, and HMI science teams. Images via the Helioviewer Project (helioviewer.org)';
const LASCO = 'LASCO C2: courtesy of the SOHO/LASCO consortium. SOHO is a project of international cooperation between ESA and NASA. Images via the Helioviewer Project (helioviewer.org)';

describe('LOT 105: final credits', () => {
  it('the registry carries the official wording; the page adds the final full stop', () => {
    expect(SOURCE_DEFINITIONS.helioviewerSdo.credit).toBe(SDO);
    expect(SOURCE_DEFINITIONS.helioviewerLasco.credit).toBe(LASCO);
    for (const id of ['helioviewerSdo', 'helioviewerLasco']) {
      expect(SOURCE_DEFINITIONS[id].creditStatus).toMatch(/^final \(official acknowledgement wording/);
      expect(SOURCE_DEFINITIONS[id].credit).not.toMatch(/\.$/);
    }
  });

  it('NOAA/SWPC credits are unchanged', () => {
    for (const id of Object.keys(SOURCE_DEFINITIONS).filter((k) => /NOAA/.test(SOURCE_DEFINITIONS[k].credit || ''))) {
      expect(SOURCE_DEFINITIONS[id].credit).toBe('NOAA / NWS Space Weather Prediction Center');
      expect(SOURCE_DEFINITIONS[id].creditStatus).toBe('public domain; credit kept');
    }
    expect(text('src/sun/space-weather-panel.js')).toContain('Data: NOAA / NWS Space Weather Prediction Center (public domain, US Government). Times are UTC.');
  });

  it('the footer (still and time-lapse) ends the SDO credit with a full stop, with no provisional mark', () => {
    const app = text('src/sun/sun-app.js');
    expect(app).not.toMatch(/provisional|provizoriu/i);
    expect(app).toMatch(/· \$\{credit\}\.\$\{still \? coronaFooter\(still\.image\.observedAt\) : ''\}`/);
    expect(app.match(/· \$\{SOURCE_DEFINITIONS\.helioviewerSdo\.credit\}\.(`|`\s)/g)).toHaveLength(2);
    // the sources panel: '<credit>. Credit status: <status>. <licence>'
    expect(app).toMatch(/text\.textContent = source\.credit \? `\$\{source\.credit\}\. Credit status: \$\{source\.creditStatus\}\. \$\{source\.license\}` : source\.license;/);
  });

  it('the C2 credit only in the C2 status, i.e. with the layer on and shown; never "..": ', () => {
    const base = { on: true, error: null, image: { id: '1', observedAt: '2026-12-11T12:00:34.000Z' }, far: false, headerError: null, tiles: 4, shown: true, sdo: '2026-12-11T12:30:10.000Z', sdoLabel: 'AIA 171 Å', sceneMs: Date.parse('2026-12-11T12:30:00Z') };
    expect(coronaMessage(base).text.endsWith(` · ${LASCO}.`)).toBe(true);
    expect(coronaMessage(base).text).not.toContain('..');
    for (const other of [{ shown: false }, { image: null }, { error: 'x' }, { headerError: 'x' }]) expect(coronaMessage({ ...base, ...other }).text).not.toContain('courtesy');
  });
});
