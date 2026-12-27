import release from './src/game-version.json';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { cloudflare } from '@cloudflare/vite-plugin';

export default defineConfig({
  plugins: [react(), cloudflare(), {
    name: 'game-version',
    async writeBundle(options, bundle) {
      if (process.env.INTERNAL_ONLY !== '1' || !bundle['index.html'] || !options.dir) return;
      const { appendFile } = await import('node:fs/promises');
      await appendFile(options.dir + '/.assetsignore', '\ndownloads/**\n.well-known/**\n');
    },
    enforce: 'post',
    generateBundle(_, bundle) {
      const page = bundle['index.html'];
      if (page?.type !== 'asset') return;
      const build = String(page.source).match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1];
      if (!build) this.error('Missing game entry in index.html');
      this.emitFile({ type: 'asset', fileName: 'game-version.json',
        source: JSON.stringify({ ...release, build }) });
    },
  }],
  server: {
    port: 5173,
    strictPort: false,
  },
});
