import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode,command }) => {
    const enquiry = mode === 'enquiries';
    if (command === 'build' && process.env.VERCEL_ENV === 'production' && !enquiry) {
      throw new Error('Use the reviewed build:enquiries output. This source build includes the private test checkout.');
    }
    return {
      // Keep staff-only studio assets out of the customer enquiry release.
      publicDir: enquiry ? false : 'public',
      // Static reviews get only the validated fields passed by the release builder.
      ...(enquiry ? {envPrefix:'MVW_ENQUIRY_PUBLIC_'} : {}),
      define: { 'import.meta.env.VITE_MVW_ENQUIRY_ONLY': JSON.stringify(enquiry ? '1' : '0') },
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      plugins: [react(), enquiry && {
        name:'mvw-local-type',
        transformIndexHtml:{order:'pre',handler(html:string){
          return html.replace(/<link rel="stylesheet" href="https:\/\/(?:fonts\.googleapis\.com|cdnjs\.cloudflare\.com)\/[^"]+">/g,'');
        }},
      }],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
