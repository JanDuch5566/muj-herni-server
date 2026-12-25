'use strict';

const crypto = require('node:crypto');
const express = require('express');
const { MongoClient } = require('mongodb');
const { league } = require('./league');
const { legacy } = require('./legacy');
const { MemoryStore, MongoStore } = require('./store');

/**
 * Settings, all of them environment variables:
 *   MONGODB_URI   where the league is kept; without it everything is forgotten on every restart
 *   ADMIN_TOKEN   at least 16 characters; without it nobody can remove other people's rows
 *   PORT          set by the host
 */

function createApp({ store, oldBoard = () => null, status = () => ({}), adminToken = '' }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use(express.json({ limit: '4kb' }));

  app.get('/', (_req, res) => res.type('text/plain').send('Ribbit.'));
  app.get('/status', async (_req, res) => {
    const now = store();
    res.json({ status: 'active', serverTime: Date.now(), ...status(), players: now ? await now.count() : null });
  });

  app.use('/api/v2/league', league(store));

  // For names that should not be there. The id is in the public list.
  app.delete('/api/v2/admin/league/:id', async (req, res) => {
    const given = crypto.createHash('sha256').update(String(req.get('x-admin-token') ?? '')).digest();
    const wanted = crypto.createHash('sha256').update(adminToken).digest();
    if (adminToken.length < 16 || !crypto.timingSafeEqual(given, wanted)) return res.status(403).json({ error: 'forbidden' });
    const now = store();
    if (!now) return res.status(503).json({ error: 'database-not-connected' });
    res.json({ removed: await now.remove(req.params.id) });
  });

  app.use('/api/v1', legacy(oldBoard));

  app.use((_req, res) => res.status(404).json({ error: 'not-found' }));
  // Four parameters make it an error handler. Details stay in the log.
  app.use((error, _req, res, _next) => {
    if (error.status && error.status < 500) return res.status(error.status).json({ error: 'invalid' });
    console.error('[error]', error);
    res.status(500).json({ error: 'server' });
  });
  return app;
}

/** Keeps trying: a database that is paused, or an address that is not allowed yet, may be fixed while we are running. */
async function connect(uri, found, failed) {
  for (;;) {
    let client;
    try {
      client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 });
      await client.connect();
      const store = new MongoStore(client.db('weekly_procrastination').collection('league'));
      await store.prepare();
      const old = client.db('emberscroll').collection('leaderboard');
      // Only makes it faster; whatever is wrong with the old collection must not stop the new league.
      await old.createIndex({ userId: 1 }, { unique: true }).catch((error) => console.error('[legacy]', error.message));
      return found(client, store, old);
    } catch (error) {
      failed(error);
      await client?.close().catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 15_000));
    }
  }
}

function hint(error) {
  if (/bad auth|authentication failed/i.test(error.message)) return 'wrong user name or password in MONGODB_URI';
  if (/ENOTFOUND|querySrv/i.test(error.message)) return 'the address in MONGODB_URI does not exist';
  if (/not authorized|not allowed to do action/i.test(error.message)) return 'the database user may not write; give it "Read and write to any database" in Atlas';
  if (error.name === 'MongoParseError' || error.name === 'MongoAPIError' || error.code === 'ERR_INVALID_URL') return 'MONGODB_URI is not a valid connection string';
  return 'no answer; is 0.0.0.0/0 allowed under Network Access in Atlas, and is the cluster running?';
}

function main() {
  const uri = (process.env.MONGODB_URI ?? '').trim();
  let store = uri ? null : new MemoryStore();
  let oldBoard = null;
  let db = uri ? 'connecting' : 'memory';
  let problem = uri ? undefined : 'MONGODB_URI is not set, everything is forgotten on every restart';
  if (uri) {
    connect(uri, (_client, ready, old) => {
      store = ready;
      oldBoard = old;
      db = 'mongodb';
      problem = undefined;
      console.log('[db] connected');
    }, (error) => {
      problem = hint(error);
      // The message of a parse error may quote the address, and with it the password.
      console.error('[db]', error.name, '-', problem);
    });
  } else {
    console.warn('[db]', problem);
  }
  const app = createApp({ store: () => store, oldBoard: () => oldBoard, status: () => ({ db, ...(problem && { problem }) }), adminToken: process.env.ADMIN_TOKEN ?? '' });
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`Listening on ${port}`));
}

if (require.main === module) main();

module.exports = { createApp };
