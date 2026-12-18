import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { handleChatApi, handleLocalSidecarProxy } from './src/brain/llmRelay';

function companionApiPlugin(rootDir: string): Plugin {
  const attachApi = (middlewares: Connect.Server) => {
    middlewares.use((req, res, next) => {
      const route = req.url?.split('?')[0] ?? '';
      if (route === '/api/chat') {
        void handleChatApi(rootDir, req, res);
        return;
      }
      if (route.startsWith('/api/local/')) {
        void handleLocalSidecarProxy(rootDir, req, res);
        return;
      }
      next();
    });
  };
  return {
    name: 'companion-brain-api',
    configureServer(server) {
      attachApi(server.middlewares);
    },
    configurePreviewServer(server) {
      attachApi(server.middlewares);
    },
  };
}

function mediapipeWasmPlugin(): Plugin {
  const rootDir = path.dirname(fileURLToPath(import.meta.url));
  const wasmDir = path.join(rootDir, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
  const prefix = '/mediapipe/wasm/';

  const attachMiddleware = (middlewares: Connect.Server) => {
    middlewares.use((req, res, next) => {
      if (!req.url?.startsWith(prefix)) {
        next();
        return;
      }
      const fileName = path.basename(req.url.split('?')[0]);
      const fullPath = path.join(wasmDir, fileName);
      if (!fullPath.startsWith(wasmDir) || !fs.existsSync(fullPath)) {
        next();
        return;
      }
      res.setHeader(
        'Content-Type',
        fileName.endsWith('.wasm') ? 'application/wasm' : 'application/javascript; charset=utf-8',
      );
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      res.end(fs.readFileSync(fullPath));
    });
  };

  return {
    name: 'mediapipe-wasm-local',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
    writeBundle(options) {
      if (!fs.existsSync(wasmDir)) return;
      const outDir = path.join(options.dir ?? 'dist', 'mediapipe', 'wasm');
      fs.mkdirSync(outDir, { recursive: true });
      for (const file of fs.readdirSync(wasmDir)) {
        fs.copyFileSync(path.join(wasmDir, file), path.join(outDir, file));
      }
    },
  };
}

export default defineConfig(() => {
  const rootDir = path.dirname(fileURLToPath(import.meta.url));
  return {
    plugins: [react(), mediapipeWasmPlugin(), companionApiPlugin(rootDir)],
  };
});
