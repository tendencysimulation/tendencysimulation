import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    {
      name: 'social-image-origin',
      transformIndexHtml(html) {
        const origin = process.env.PUBLIC_ORIGIN;
        if (!origin) return html;
        const url = new URL(origin);
        if (url.protocol !== 'https:') throw new Error('PUBLIC_ORIGIN must be HTTPS.');
        return html.replaceAll('https://tendencysimulation.vercel.app/', url.origin + '/');
      },
    },
  ],
  server: { proxy: { '/api': 'http://127.0.0.1:8000' } },
});
