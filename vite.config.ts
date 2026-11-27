import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const IMAGE_MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
};

interface LocalMapEntry {
  name: string;
  url: string;
}

function collectReferenceImages(baseDir: string, relDir = ''): LocalMapEntry[] {
  const currentDir = path.join(baseDir, relDir);
  if (!fs.existsSync(currentDir)) {
    return [];
  }

  const results: LocalMapEntry[] = [];
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const relPath = relDir ? `${relDir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      results.push(...collectReferenceImages(baseDir, relPath));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (ext in IMAGE_MIME_TYPES) {
        results.push({
          name: relPath,
          url: `/__local-maps/${relPath.split('/').map(encodeURIComponent).join('/')}`,
        });
      }
    }
  }

  return results.sort((a, b) => a.name.localeCompare(b.name));
}

function createLocalMapsMiddleware(referencesDir: string) {
  const resolvedRoot = path.resolve(referencesDir);

  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.method !== 'GET' || !req.url) {
      next();
      return;
    }

    const requestUrl = new URL(req.url, 'http://localhost');

    if (requestUrl.pathname === '/__local-maps/list') {
      const maps = collectReferenceImages(resolvedRoot);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ maps }));
      return;
    }

    if (requestUrl.pathname.startsWith('/__local-maps/')) {
      const rawRelative = requestUrl.pathname.slice('/__local-maps/'.length);
      let decodedRelative: string;
      try {
        decodedRelative = rawRelative
          .split('/')
          .map((segment) => decodeURIComponent(segment))
          .join(path.sep);
      } catch {
        res.statusCode = 400;
        res.end('Invalid path encoding');
        return;
      }

      const candidate = path.resolve(resolvedRoot, decodedRelative);
      if (!candidate.startsWith(resolvedRoot + path.sep)) {
        res.statusCode = 403;
        res.end('Forbidden');
        return;
      }

      const ext = path.extname(candidate).toLowerCase();
      const mimeType = IMAGE_MIME_TYPES[ext];
      if (!mimeType || !fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
        res.statusCode = 404;
        res.end('Map image not found');
        return;
      }

      res.statusCode = 200;
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Cache-Control', 'no-cache');
      fs.createReadStream(candidate).pipe(res);
      return;
    }

    next();
  };
}

function localReferenceMapsPlugin(): Plugin {
  const referencesDir = path.resolve(process.cwd(), 'references');
  return {
    name: 'c1028-local-reference-maps',
    configureServer(server) {
      server.middlewares.use(createLocalMapsMiddleware(referencesDir));
    },
    configurePreviewServer(server) {
      server.middlewares.use(createLocalMapsMiddleware(referencesDir));
    },
  };
}

export default defineConfig({
  plugins: [react(), localReferenceMapsPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
