import {
  createDb,
  profileBillVotes,
  readBill,
  readBills,
  readBillSummaries,
  type Db,
} from '@veria/db';
import { bulletinSchema } from '@veria/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';

export function registerBillRoutes(app: FastifyInstance, databaseUrl: string | undefined) {
  async function serve<T>(reply: FastifyReply, read: (db: Db) => Promise<T>) {
    if (!databaseUrl)
      return reply.status(503).send({ error: 'El registro legislativo no está disponible.' });
    const { db, sql } = createDb(databaseUrl);
    try {
      const result = await read(db);
      return result ?? reply.status(404).send({ error: 'Proyecto sin registro en VerIA.' });
    } finally {
      await sql.end({ timeout: 5 });
    }
  }

  app.get('/proyectos', (_request, reply) => serve(reply, readBillSummaries));
  app.get('/proyectos/:bulletin', (request, reply) => {
    const params = z.object({ bulletin: bulletinSchema }).safeParse(request.params);
    if (!params.success) return reply.status(400).send({ error: 'Boletín inválido.' });
    return serve(reply, (db) => readBill(db, params.data.bulletin));
  });
  app.get('/politicos/:id/votaciones', (request, reply) => {
    const params = z.object({ id: z.string().uuid() }).safeParse(request.params);
    if (!params.success) return reply.status(400).send({ error: 'Identificador inválido.' });
    return serve(reply, async (db) =>
      profileBillVotes(await readBills(db), (ballot) => ballot.personId === params.data.id),
    );
  });
  app.get('/partidos/:code/votaciones', (request, reply) => {
    const params = z
      .object({ code: z.string().regex(/^[A-Z0-9-]{1,20}$/) })
      .safeParse(request.params);
    if (!params.success) return reply.status(400).send({ error: 'Partido inválido.' });
    return serve(reply, async (db) =>
      profileBillVotes(await readBills(db), (ballot) => ballot.partyCode === params.data.code),
    );
  });
}
