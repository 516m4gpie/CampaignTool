/// <reference types="vitest/config" />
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

export function createLocalMapsMiddleware(referencesDir: string) {
  const resolvedRoot = path.resolve(referencesDir);

  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.method !== 'GET' || !req.url) {
      next();
      return;
    }

    let requestUrl: URL;
    try {
      requestUrl = new URL(req.url, 'http://localhost');
    } catch {
      res.statusCode = 400;
      res.end('Malformed request URL');
      return;
    }

    if (requestUrl.pathname === '/__local-maps/list') {
      const maps = collectReferenceImages(resolvedRoot);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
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
      if (!mimeType) {
        res.statusCode = 404;
        res.end('Map image not found');
        return;
      }

      let realRoot: string;
      let realCandidate: string;
      let stat: fs.Stats;
      try {
        realRoot = fs.realpathSync(resolvedRoot);
        realCandidate = fs.realpathSync(candidate);
        stat = fs.statSync(realCandidate);
      } catch {
        res.statusCode = 404;
        res.end('Map image not found');
        return;
      }

      if (!realCandidate.startsWith(realRoot + path.sep)) {
        res.statusCode = 403;
        res.end('Forbidden');
        return;
      }

      if (!stat.isFile()) {
        res.statusCode = 404;
        res.end('Map image not found');
        return;
      }

      res.statusCode = 200;
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (ext === '.svg') {
        res.setHeader('Content-Security-Policy', 'sandbox');
      }
      const stream = fs.createReadStream(realCandidate);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.statusCode = 500;
          res.end('Failed to read map image');
        } else {
          res.destroy();
        }
      });
      stream.pipe(res);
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

export default defineConfig(({ mode }) => ({
  base: mode === 'pages' ? '/CampaignTool/' : '/',
  // Pages serves only bundled assets. Never copy loose files into the published site.
  publicDir: mode === 'pages' ? false : 'public',
  plugins: [react(), mode !== 'pages' && localReferenceMapsPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
    // Keep the two preview origins (and their autosaves) separate.
    port: mode === 'pages' ? 4174 : 4173,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('/node_modules/react/') ||
            id.includes('/node_modules/react-dom/') ||
            id.includes('/node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }
          if (id.includes('/src/simulation/') || id.includes('/src/politics/')) {
            return 'sim-core';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    // Reuse the simulation modules across pure tests. DOM suites get fresh globals.
    maxWorkers: 2,
    projects: [
      {
        extends: true,
        test: {
          name: 'core',
          include: ['tests/**/*.test.{ts,tsx}'],
          exclude: ['tests/ui/**'],
          isolate: false,
        },
      },
      {
        extends: true,
        test: {
          name: 'ui',
          environment: 'happy-dom',
          include: ['tests/ui/**/*.test.{ts,tsx}'],
        },
      },
    ],
  },
}));
