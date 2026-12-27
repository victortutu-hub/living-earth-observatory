"""COS-V2-13: from the kept answers of tools/cosmos-v2/fetch-spectra.mjs (the mean BP/RP spectra of Gaia DR4, coefficients) to absolute flux,
with GaiaXPy, the library of the Gaia consortium (its default grid for DR4: 336 to 1020 nm in steps of 1 nm; its correction of the input on).
Writes tmp/cos-v2-13/spectra-app/: spectra.bin (per star: the flux, then its error, Float32 little-endian) and spectra.json (the stars by
source_id, the grid, the units, the versions). Local only, explicitly invoked, not deployed.
Usage: <python with gaiaxpy> -I tools/cosmos-v2/calibrate-spectra.py <root of the repository>"""
import json
import shutil
import sys
import tempfile
import time
from pathlib import Path

import numpy as np
import gaiaxpy

FORMAT = 'luminomorphism.cosmos-v2-spectra/1'


def main():
    root = Path(sys.argv[1]).resolve()
    source, out = root / 'tmp/cos-v2-13/spectra', root / 'tmp/cos-v2-13/spectra-app'
    out.mkdir(parents=True, exist_ok=True)
    flags = json.loads((source / 'flags.json').read_text(encoding='utf-8'))
    t0, stars, chunks, grid, empty = time.time(), {}, [], None, []
    with tempfile.TemporaryDirectory(dir=root / 'tmp/cos-v2-13') as tmp:
        for f in sorted(source.glob('batch-*')):
            if f.suffix == '.part':
                continue
            is_zip = f.open('rb').read(2) == b'PK'
            named = Path(tmp) / (f.stem + ('.zip' if is_zip else '.csv'))  # the archive answers with a ZIP of one CSV per star; the reader goes by the name
            shutil.copyfile(f, named)
            table, sampling = gaiaxpy.calibrate(str(named), save_file=False, release='dr4', disable_info=True)
            if grid is None:
                grid = np.asarray(sampling, dtype=float)
            if not np.array_equal(grid, sampling):
                raise ValueError(f'{f.name}: another grid')
            for row in table.itertuples(index=False):
                flux, error = np.asarray(row.flux, dtype='<f4'), np.asarray(row.flux_error, dtype='<f4')
                if not np.isfinite(flux).any():
                    empty.append(str(row.source_id))
                    continue
                if str(row.source_id) in stars:
                    raise ValueError(f'{row.source_id} twice')
                stars[str(row.source_id)] = len(chunks)
                chunks.append(np.concatenate([flux, error]).tobytes())
            print(f'{f.name}: {len(table)} spectra, {len(chunks)} in all', flush=True)
    (out / 'spectra.bin').write_bytes(b''.join(chunks))
    meta = {
        'format': FORMAT, 'builtAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'release': 'Gaia DR4', 'product': 'MEAN_SPECTRUM_XP (gaiadr4 mean BP/RP spectra, coefficients), read from the data server of the ESA Gaia Archive',
        'calibration': f'GaiaXPy {gaiaxpy.__version__} calibrate, default grid and correction of the input',
        'citation': 'Montegriffo, P., et al. 2026, Gaia Data Release 4: External calibration of BP/RP low-resolution spectroscopic data (arXiv:2612.03817)',
        'units': 'W m^-2 nm^-1', 'nm': {'from': float(grid[0]), 'step': float(grid[1] - grid[0]), 'count': len(grid)}, 'file': 'spectra.bin', 'recordBytes': len(grid) * 8, 'layout': 'flux[count], flux_error[count], Float32 little-endian; NaN: not measured there',
        'asked': list(flags), 'notInArchive': [i for i, has in flags.items() if not has],
        'bytes': sum(map(len, chunks)), 'count': len(chunks), 'withoutFlux': empty, 'stars': stars,
    }
    (out / 'spectra.json').write_text(json.dumps(meta) + '\n', encoding='utf-8')
    print(f'{len(chunks)} stars, {meta["bytes"] / 1e6:.1f} MB, {time.time() - t0:.0f} s, empty {len(empty)}')


if __name__ == '__main__':
    main()
