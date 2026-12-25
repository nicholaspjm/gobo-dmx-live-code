import { defineConfig } from 'vite';

import { docsPages } from './docs-pages.js';
import { offlineFiles } from './offline-files.js';
import { licenceFiles } from './third-party.js';

export default defineConfig({
  base: '/',
  plugins: [licenceFiles(), docsPages(), offlineFiles()],
  server: {
    port: 3000,
    // This computer only unless asked, the same rule the connector follows.
    // Binding 0.0.0.0 would put the dev server, and the source it serves, on
    // every network the machine joins. For a phone or tablet on the LAN,
    // GOBO_LAN=1 npm run dev opens up this and the connector together.
    host: process.env.GOBO_LAN && /^(1|true|yes)$/i.test(process.env.GOBO_LAN) ? true : 'localhost',
  },
  build: {
    target: 'es2022',
    outDir: '../../dist',
    emptyOutDir: true,
  },
  optimizeDeps: {
    include: ['@strudel/core'],
  },
});
