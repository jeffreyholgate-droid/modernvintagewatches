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
      define: { 'import.meta.env.VITE_MVW_ENQUIRY_ONLY': JSON.stringify(enquiry ? '1' : '0') },
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      plugins: [react()],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
