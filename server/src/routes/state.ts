import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { ServerContext } from '../actions/types';
import { resolveRequestSession } from '../auth/session';
import { filterStateForRole } from '../store/filterState';
import { migrateGameState } from '../store/jsonStore';

const UPLOAD_FILENAME_RE = /^[a-f0-9]{16,64}\.(png|jpg|jpeg|webp|gif)$/;
const MAX_IMPORT_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_IMPORT_BODY_BYTES = 64 * 1024 * 1024;

export function registerStateRoutes(app: FastifyInstance, ctx: ServerContext): void {
  const { config, repo, sseHub } = ctx;

  app.get('/api/state', async (req, reply) => {
    const session = resolveRequestSession(req, config);
    if (!session) {
      return reply.code(401).send({ ok: false, error: 'Authentication required.' });
    }
    const state = repo.getState();
    return reply.code(200).send(filterStateForRole(state, session.role, session.characterId));
  });

  app.get('/api/admin/export-backup', async (req, reply) => {
    const session = resolveRequestSession(req, config);
    if (!session) {
      return reply.code(401).send({ ok: false, error: 'Authentication required.' });
    }
    if (session.role !== 'dm') {
      return reply.code(403).send({ ok: false, error: 'DM privileges required.' });
    }

    const state = repo.getState();
    const uploads: Record<string, string> = {};
    const uploadsDir = path.join(config.dataDir, 'uploads');
    if (fs.existsSync(uploadsDir)) {
      const entries = fs.readdirSync(uploadsDir);
      for (const name of entries) {
        const lower = name.toLowerCase();
        if (!UPLOAD_FILENAME_RE.test(lower)) continue;
        const fullPath = path.join(uploadsDir, name);
        try {
          const stat = fs.statSync(fullPath);
          if (!stat.isFile()) continue;
          uploads[lower] = fs.readFileSync(fullPath).toString('base64');
        } catch {
          // Skip unreadable files
        }
      }
    }

    const stamp = new Date().toISOString().slice(0, 10);
    reply.header('Content-Type', 'application/json; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="tower-vtt-backup-${stamp}.json"`);
    reply.header('Cache-Control', 'no-store');
    return reply.code(200).send({
      version: 1,
      exportedAt: new Date().toISOString(),
      state,
      uploads,
    });
  });

  app.post('/api/admin/import-backup', { bodyLimit: MAX_IMPORT_BODY_BYTES }, async (req, reply) => {
    const session = resolveRequestSession(req, config);
    if (!session) {
      return reply.code(401).send({ ok: false, error: 'Authentication required.' });
    }
    if (session.role !== 'dm') {
      return reply.code(403).send({ ok: false, error: 'DM privileges required.' });
    }

    const body = req.body as Record<string, unknown> | null | undefined;
    if (!body || typeof body !== 'object') {
      return reply.code(400).send({ ok: false, error: 'Invalid backup payload.' });
    }

    const isBundle = 'state' in body && body.state && typeof body.state === 'object';
    const rawState = (isBundle ? body.state : body) as Record<string, unknown>;
    if (!rawState || typeof rawState !== 'object' || !rawState.characters || !rawState.map || !rawState.deities || !rawState.grimoire) {
      return reply.code(400).send({
        ok: false,
        error: 'Backup file is missing required campaign data (characters, map, deities, grimoire).',
      });
    }

    const rawUploads = isBundle && body.uploads && typeof body.uploads === 'object'
      ? (body.uploads as Record<string, unknown>)
      : {};

    const decodedUploads: Array<{ filename: string; buf: Buffer }> = [];
    for (const [rawName, rawB64] of Object.entries(rawUploads)) {
      const filename = rawName.toLowerCase();
      if (!UPLOAD_FILENAME_RE.test(filename)) {
        return reply.code(400).send({ ok: false, error: `Invalid upload filename in backup: ${rawName}` });
      }
      if (typeof rawB64 !== 'string') {
        return reply.code(400).send({ ok: false, error: `Invalid upload data for ${rawName}` });
      }
      const buf = Buffer.from(rawB64, 'base64');
      if (buf.length > MAX_IMPORT_UPLOAD_BYTES) {
        return reply.code(400).send({ ok: false, error: `Upload ${rawName} exceeds 10 MB limit.` });
      }
      decodedUploads.push({ filename, buf });
    }

    repo.createBackupIfExists?.();

    if (decodedUploads.length > 0) {
      const uploadsDir = path.join(config.dataDir, 'uploads');
      fs.mkdirSync(uploadsDir, { recursive: true });
      for (const { filename, buf } of decodedUploads) {
        fs.writeFileSync(path.join(uploadsDir, filename), buf);
      }
    }

    const migrated = migrateGameState(rawState);
    repo.save(migrated);
    sseHub.broadcast('state');

    return reply.code(200).send({
      ok: true,
      restored: {
        characters: Object.keys(migrated.characters || {}).length,
        accounts: Object.keys(migrated.playerAccounts || {}).length,
        uploads: decodedUploads.length,
        sessionNumber: migrated.currentSessionNumber || 1,
      },
    });
  });

  app.get('/api/events', async (req, reply) => {
    const session = resolveRequestSession(req, config);
    if (!session) {
      return reply.code(401).send({ ok: false, error: 'Authentication required.' });
    }

    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    reply.raw.flushHeaders?.();
    reply.raw.write('retry: 3000\n\n');

    const detach = sseHub.addClient({
      raw: reply.raw,
      role: session.role,
      characterId: session.characterId,
    });
    req.raw.on('close', detach);
  });
}
