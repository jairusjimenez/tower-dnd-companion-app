import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import type { ServerContext } from '../actions/types';

export function registerHealthRoutes(app: FastifyInstance, ctx: ServerContext): void {
  app.get('/health', async (_req, reply) => {
    const state = ctx.repo.getState();
    let dataDirWritable = false;
    try {
      fs.accessSync(ctx.config.dataDir, fs.constants.W_OK);
      dataDirWritable = true;
    } catch {
      dataDirWritable = false;
    }
    return reply.code(200).send({
      ok: true,
      status: state.session.status,
      sseClients: ctx.sseHub.getClientCount(),
      uptimeSec: Math.round(process.uptime()),
      geminiConfigured: Boolean((process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim()),
      dataDirWritable,
    });
  });
}
