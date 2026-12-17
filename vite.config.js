import { defineConfig } from 'vite';

// base './' lets the built site run from any folder or subpath.
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 900 } });
