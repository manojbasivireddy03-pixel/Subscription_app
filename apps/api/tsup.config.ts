import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { server: 'src/server.ts' },
  format: ['esm'],
  target: 'node20',
  platform: 'node',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: false,
  // The contract is a TypeScript-source workspace package, so it has to be compiled into the bundle.
  noExternal: ['@fsm/contract'],
});
