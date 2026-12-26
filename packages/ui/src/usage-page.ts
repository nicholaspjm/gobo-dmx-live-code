/**
 * The one script on the pages under /docs/ and /download/: it counts the visit,
 * how long it was and a download, as docs/privacy.md says. The pages work the
 * same without it.
 */

import { APP_VERSION } from '@gobo/core/connector-version';
import { startUsage } from './usage-live.js';

startUsage(document.body.dataset.page ?? 'docs', APP_VERSION);
