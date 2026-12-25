'use strict';

const crypto = require('node:crypto');
const express = require('express');
const { NameTaken, visible } = require('./store');

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const TOP = 100;
/** The first day of the game. Nobody can have procrastinated in it for longer than since then. */
const LAUNCH = Date.parse(process.env.LAUNCH_DAY || '2026-12-25T00:00:00Z');
/** More than the best app, a full Focus Ramp, every evolution, the best cloak and a long streak give together. */
const SOLS_PER_MINUTE = 250;

/** Must match LeaderboardJson.publicId in the game. */
const publicId = (secret) => crypto.createHash('sha256').update(`weekly-pond:${secret}`).digest('hex').slice(0, 24);

const isSecret = (value) => typeof value === 'string' && /^[A-Za-z0-9-]{16,64}$/.test(value);
const isPublicId = (value) => typeof value === 'string' && /^[0-9a-f]{24}$/.test(value);

/** One line of visible characters, at most 18 of them; null when nothing is left. */
function cleanName(value) {
  if (typeof value !== 'string') return null;
  const name = [...value.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/gu, ' ').trim()].slice(0, 18).join('').trim();
  return name || null;
}

const nameKey = (name) => name.normalize('NFKC').toLowerCase();

const amount = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);

/**
 * The game runs on the player's own phone, so a determined cheat cannot be stopped here. What cannot be true is cut down
 * to what could be: nobody has procrastinated for longer than the game exists.
 */
function plausible({ ms, sols, islands }, now) {
  const age = Math.max(0, now - LAUNCH) + DAY;
  const time = Math.min(ms, age);
  return {
    ms: time,
    sols: Math.min(sols, Math.ceil(time / MINUTE) * SOLS_PER_MINUTE),
    islands: Math.min(islands, Math.ceil(age / (7 * DAY)) + 1),
  };
}

/** A soft brake: so many requests per minute and address. */
function brake(perMinute) {
  const seen = new Map();
  setInterval(() => seen.clear(), MINUTE).unref();
  return (req, res, next) => {
    const count = (seen.get(req.ip) ?? 0) + 1;
    seen.set(req.ip, count);
    if (count > perMinute) return res.status(429).json({ error: 'slow-down' });
    next();
  };
}

/** [store] is a function, because the database may only connect later; it returns null until then. */
function league(store) {
  const router = express.Router();
  router.use(brake(90));
  router.use((req, res, next) => {
    req.store = store();
    if (!req.store) return res.status(503).json({ error: 'database-not-connected' });
    next();
  });

  router.get('/', async (req, res) => {
    const rows = await req.store.top(TOP);
    const me = isPublicId(req.query.me) ? req.query.me : null;
    const answer = { rows };
    // Somebody further down still wants to know where they stand.
    if (me && !rows.some((row) => row.id === me)) {
      const [row, place] = await Promise.all([req.store.find(me), req.store.place(me)]);
      if (row && place) answer.me = { place, row: visible(row) };
    }
    res.json(answer);
  });

  router.post('/', async (req, res) => {
    const { secret } = req.body ?? {};
    const name = cleanName(req.body?.name);
    const numbers = { ms: amount(req.body?.ms), sols: amount(req.body?.sols), islands: amount(req.body?.islands) };
    if (!isSecret(secret) || !name || Object.values(numbers).includes(null)) return res.status(400).json({ error: 'invalid' });
    const id = publicId(secret);
    const row = { id, name, nameKey: nameKey(name), ...plausible(numbers, Date.now()), seenAt: new Date() };
    try {
      await req.store.save(row);
    } catch (error) {
      if (error instanceof NameTaken) return res.status(409).json({ error: 'name-taken' });
      throw error;
    }
    res.json({ row: visible(row) });
  });

  router.post('/leave', async (req, res) => {
    if (!isSecret(req.body?.secret)) return res.status(400).json({ error: 'invalid' });
    res.json({ removed: await req.store.remove(publicId(req.body.secret)) });
  });

  return router;
}

module.exports = { league, publicId, cleanName, plausible, LAUNCH };
