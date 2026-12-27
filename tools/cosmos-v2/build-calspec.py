"""COS-V2-14: the spectra of very bright stars that Gaia has no spectrum of, from CALSPEC (Space Telescope Science Institute), measured by
the STIS spectrograph of the Hubble Space Telescope. A CALSPEC file joins measured and computed parts; its header says which is which
("Sources for this spectrum"). Only the part measured by STIS is taken, never a model. Averaged over 1 nm on the grid of the Gaia spectra
(336 to 1020 nm, vacuum), from erg s^-1 cm^-2 A^-1 to W m^-2 nm^-1 (x 0.01).
Reads tmp/cos-v2-14/calspec/<file> (from https://archive.stsci.edu/hlsps/reference-atlases/cdbs/current_calspec/), writes
tmp/cos-v2-14/calspec-app/: calspec.bin, calspec.json. Local only, explicitly invoked, not deployed.
Usage: <python with astropy> -I tools/cosmos-v2/build-calspec.py <root of the repository>"""
import json
import re
import sys
import time
from pathlib import Path

import numpy as np
from astropy.io import fits

FORMAT = 'luminomorphism.cosmos-v2-spectra/1'
STARS = {'Sirius': 'sirius_stis_005.fits', 'Vega': 'alpha_lyr_stis_012.fits'}  # Alkaid (eta UMa) is in CALSPEC too, but Gaia DR4 has its spectrum
FIRST, COUNT = 336, 685


def stis_range(header):
    """The wavelengths (A) the header gives to STIS."""
    for line in header['HISTORY']:
        m = re.match(r'\s*(\d+)\s+(\d+)\s+STIS\s', str(line))
        if m:
            return int(m[1]), int(m[2])
    raise ValueError('the header names no part measured by STIS')


def main():
    root = Path(sys.argv[1]).resolve()
    source, out = root / 'tmp/cos-v2-14/calspec', root / 'tmp/cos-v2-14/calspec-app'
    out.mkdir(parents=True, exist_ok=True)
    names = json.loads((root / 'assets/cosmos/cosmos-names.json').read_text(encoding='utf-8'))
    index = {e['name']: e['i'] for e in names['entries'] + names['supplement']['entries']}
    stars, files, chunks = {}, {}, []
    for name, file in STARS.items():
        with fits.open(source / file) as h:
            lo, hi = stis_range(h[0].header)
            d = h[1].data
            w = np.asarray(d['WAVELENGTH'], dtype=float)
            ok = (w >= lo) & (w <= hi) & (d['DATAQUAL'] == 1) & (d['TOTEXP'] > 0)  # an exposure time: observed, not a model
            f, stat, syst = (np.asarray(d[c], dtype=float) for c in ('FLUX', 'STATERROR', 'SYSERROR'))
            flux, error = np.full(COUNT, np.nan, '<f4'), np.full(COUNT, np.nan, '<f4')
            for i in range(COUNT):
                a = (FIRST + i) * 10
                m = ok & (w >= a - 5) & (w < a + 5)
                if a + 5 > hi or not m.any():
                    continue
                n = m.sum()
                flux[i] = f[m].mean() * 0.01
                error[i] = np.hypot(np.sqrt((stat[m] ** 2).sum()) / n, syst[m].mean()) * 0.01  # the systematic part does not average out
            stars[str(index[name])] = len(chunks)
            files[name] = {'file': file, 'measuredNm': [lo / 10, hi / 10], 'used': int(np.isfinite(flux).sum()), 'pedigree': h[0].header['PEDIGREE']}
            chunks.append(np.concatenate([flux, error]).tobytes())
            print(name, files[name], 'flux at 556 nm', flux[556 - FIRST])
    (out / 'calspec.bin').write_bytes(b''.join(chunks))
    meta = {
        'format': FORMAT, 'builtAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'release': 'CALSPEC (STScI)', 'instrument': 'STIS on the Hubble Space Telescope', 'key': 'i of assets/cosmos/cosmos-names.json',
        'label': 'Spectrum (Hubble STIS)', 'measuredBy': 'the Hubble Space Telescope (STIS; CALSPEC)', 'calibration': 'averaged over 1 nm; only the part measured by STIS, not the modelled parts of the file',
        'citation': 'CALSPEC, Space Telescope Science Institute: Bohlin, Hubeny & Rauch 2020, AJ 160, 21. Based on observations made with the NASA/ESA Hubble Space Telescope',
        'source': 'https://archive.stsci.edu/hlsps/reference-atlases/cdbs/current_calspec/', 'files': files,
        'units': 'W m^-2 nm^-1', 'nm': {'from': FIRST, 'step': 1, 'count': COUNT}, 'file': 'calspec.bin', 'recordBytes': COUNT * 8, 'layout': 'flux[count], flux_error[count], Float32 little-endian; NaN: not measured there',
        'count': len(chunks), 'stars': stars,
    }
    (out / 'calspec.json').write_text(json.dumps(meta, indent=1) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
