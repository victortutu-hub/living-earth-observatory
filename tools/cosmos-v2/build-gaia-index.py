"""COS-V2-14: the Gaia DR4 numbers of the level set in order, to find a star without a name by its number: gaia-index.bin (12 bytes a star: source_id
uint64, its number k in the level set uint32, little-endian, by source_id) and gaia-index-top.bin (every EVERY-th source_id, uint64): the page
reads the small one once, then EVERY records of the large one by their range. From tmp/cos-v2-06/tiles-check.bin. Local only, explicitly invoked.
Usage: <python with numpy> -I tools/cosmos-v2/build-gaia-index.py <root of the repository>"""
import json
import sys
from pathlib import Path

import numpy as np

EVERY = 1024
root = Path(sys.argv[1]).resolve()
out = root / 'tmp/cos-v2-14/gaia-index'
out.mkdir(parents=True, exist_ok=True)
index = json.loads((root / 'tmp/cos-v2-06/index.json').read_text(encoding='utf-8'))
ids = np.fromfile(root / 'tmp/cos-v2-06/tiles-check.bin', dtype='<i8', count=index['counts']['stars']).astype('<u8')  # the source_id of every star come first in that file
order = np.argsort(ids, kind='stable')
order = order[ids[order] > 0]  # 0: a star not from Gaia
table = np.empty(len(order), dtype=[('id', '<u8'), ('k', '<u4')])
table['id'], table['k'] = ids[order], order
if (np.diff(table['id'].astype(object)[:1000]) <= 0).any() or (table['id'][1:] <= table['id'][:-1]).any():
    raise ValueError('the numbers are not each once')
table.tofile(out / 'gaia-index.bin')
table['id'][::EVERY].tofile(out / 'gaia-index-top.bin')
meta = {'format': 'luminomorphism.cosmos-v2-gaia-index/1', 'levelsBuiltAt': index['builtAt'], 'count': len(table), 'every': EVERY, 'recordBytes': 12, 'file': 'gaia-index.bin', 'top': 'gaia-index-top.bin'}
(out / 'gaia-index.json').write_text(json.dumps(meta, indent=1) + '\n', encoding='utf-8')
print(meta)
