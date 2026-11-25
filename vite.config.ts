import { defineConfig, type Plugin } from 'vite';

/** The homepage hero is JS-rendered: HTML → entry chunk → dynamic import of the
 *  gallery chunk → first paint. Declaring the gallery chunk (and its static
 *  imports) as modulepreload in the HTML starts those fetches in parallel with
 *  the entry instead of one serial round-trip later. */
function preloadHomeChunk(): Plugin {
  let tags: { tag: string; attrs: Record<string, string>; injectTo: 'head-prepend' | 'head' }[] = [];
  return {
    name: 'preload-home-chunk',
    apply: 'build',
    generateBundle(_options, bundle) {
      const chunks = new Map(
        Object.entries(bundle).flatMap(([file, item]) => (item.type === 'chunk' ? [[file, item] as const] : [])),
      );
      const home = [...chunks].find(([file]) => file.includes('gallery'));
      if (!home) return;
      const seen = new Set<string>();
      const queue = [home[0]];
      while (queue.length) {
        const file = queue.pop()!;
        if (seen.has(file)) continue;
        const chunk = chunks.get(file);
        // The entry chunk is already modulepreloaded by Vite's own HTML transform.
        if (chunk?.isEntry) continue;
        seen.add(file);
        if (chunk) queue.push(...chunk.imports.filter((i) => chunks.has(i)));
      }
      tags = [...seen].map((file) => ({
        tag: 'link',
        attrs: { rel: 'modulepreload', href: `/${file}` },
        injectTo: 'head' as const,
      }));
    },
    transformIndexHtml: {
      order: 'post',
      handler: () => tags,
    },
  };
}

export default defineConfig({
  root: 'web',
  server: { proxy: { '/api': process.env.IDEA_HUB_API_ORIGIN || 'http://127.0.0.1:8787' } },
  build: { outDir: 'dist', emptyOutDir: true },
  plugins: [preloadHomeChunk()],
});
