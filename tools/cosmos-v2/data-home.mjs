// COS-V2-26: the data of Living Cosmos have one public place, and the page in the repository is the public one: it asks for them there. They are not in git; on this machine they are the builds in tmp/, and the local
// servers (tools/dev-server.mjs, launch-server.mjs) answer that place from them.
import fs from 'node:fs';
import path from 'node:path';

/** Where the data are on the site: PUBLISHED in src/cosmos-v2/app/config.js, and the preload of living-cosmos.html. */
export const DATA_HOME = 'assets/cosmos-v2/';
/** The folders of DATA_HOME and the builds they come from, each with its own files.json. */
export const DATA_FOLDERS = Object.freeze({ stars: 'tmp/cos-v2-15/data', constellations: 'tmp/cos-v2-16/data', diagram: 'tmp/cos-v2-17/data', sky: 'tmp/cos-v2-19/data', names: 'tmp/cos-v2-20/data' });
/** Where a file of DATA_HOME stands under root on this machine, or null: a path of anything else, or a folder that has the data in their public place (an unpacked copy of the site). */
export function localData(root, rel) {
  if (!rel.startsWith(DATA_HOME) || fs.existsSync(path.join(root, DATA_HOME))) return null; const rest = rel.slice(DATA_HOME.length); if (rest === 'NOTICE.txt') return 'NOTICE.md'; /* there: its part about these data */
  const [folder, ...name] = rest.split('/'); return Object.hasOwn(DATA_FOLDERS, folder) && name.length === 1 && name[0] ? `${DATA_FOLDERS[folder]}/${name[0]}` : null;
}
