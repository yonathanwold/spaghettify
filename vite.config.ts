import { defineConfig } from 'vite';

// Relative base so the same build works on GitHub Pages, a custom domain or a subfolder.
export default defineConfig({ base: './', build: { target: 'es2022' } });
