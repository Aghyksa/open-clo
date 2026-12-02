import { build } from 'vite';
await build({ configFile: false, publicDir: false, logLevel: 'warn', ssr: { noExternal: true }, build: { ssr: 'src/utils/projectData.ts', outDir: 'dist-server',
  rollupOptions: { output: { entryFileNames: 'projectData.mjs' } } } });
