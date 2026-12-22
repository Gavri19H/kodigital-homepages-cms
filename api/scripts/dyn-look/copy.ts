// CR-S6-1 (draw-api §10): `npm run looks:copy`, the "Copy look from a page" runner: forwards to scripts/looks-copy/copy.ts with the same arguments.
import { cli } from '../looks-copy/copy'; cli(process.argv.slice(2));
