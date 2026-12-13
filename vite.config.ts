import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// worker-ul AR din FLOW Vision (src/vision/ar/tracker.worker.ts) e modul ES
export default defineConfig({ plugins: [react()], worker: { format: 'es' } });
