import type { FastifyPluginAsync } from 'fastify';
import { legalRulesResponse } from '../legal/rules.js';

/** GET /legal/rules (API.md v1.2) — static seed table, any logged-in user. */
export const legalRoutes: FastifyPluginAsync = async (app) => {
  app.get('/legal/rules', async () => legalRulesResponse());
};
