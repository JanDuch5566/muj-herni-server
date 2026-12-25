'use strict';

const crypto = require('node:crypto');
const express = require('express');

/**
 * What the older games still ask for: Procrastination Fire (its market and its board) and Weekly Procrastination 1.0.
 * Same addresses, same answers as before. Delete this file and its line in server.js once nobody plays them any more.
 */

const WEEK = 7 * 24 * 60 * 60 * 1000;

const EVENTS = [
  ['tiktok_ban_global', 'TikTok Ban Wave', 'Regulators crackdown on short-form video apps. TikTok disabled. Earnings x2.5 for Social/Video apps.', 2.5, ['social', 'video'], 'com.zhiliaoapp.musically'],
  ['instagram_collapse', 'Instagram Outage', 'Servers down worldwide. Instagram blocked. Earnings x1.8 for Social apps.', 1.8, ['social'], 'com.instagram.android'],
  ['youtube_algorithm', 'YouTube Algorithm Surge', 'Recommended feed goes haywire. Hours lost in autoplay. Earnings x3.0 for Video/Entertainment.', 3.0, ['video', 'entertainment']],
  ['doomscroll_festival', 'Doomscroll Festival', 'Global news cycle spirals. Everyone glued to their phone. Earnings x2.0 for Social/News.', 2.0, ['social', 'news']],
  ['reddit_ama', 'Reddit AMA Frenzy', 'Celebrity AMA sparks mass procrastination event. Earnings x1.5 for Entertainment.', 1.5, ['entertainment']],
].map(([id, name, description, priceModifier, affectedCategories, disabledApp]) => ({ id, name, description, priceModifier, durationMinutes: 20, affectedCategories, ...(disabledApp && { disabledApp }) }));

const UPGRADES = ['doomscroll_mastery', 'one_more_episode', 'infinite_feed', 'just_five_more_minutes', 'ad_tolerance', 'twitchy_thumb'];

const gaussian = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

/** [board] returns the old collection, or null while there is no database. */
function legacy(board) {
  const router = express.Router();
  let memory = [];

  let turn = 0;
  let event = { ...EVENTS[0], triggeredAt: Date.now() };
  setInterval(() => {
    turn = (turn + 1) % EVENTS.length;
    event = { ...EVENTS[turn], triggeredAt: Date.now() };
  }, 20 * 60 * 1000).unref();

  let upgrades = UPGRADES.map((id) => ({ id, efficiency: 1 }));
  let cycleStartedAt = Date.now();
  function drift() {
    cycleStartedAt = Date.now();
    upgrades = upgrades.map(({ id, efficiency: old }) => {
      const moved = old + gaussian() * 0.1;
      const efficiency = clamp(moved + (1 - moved) * 0.05, 0.3, 2);
      const rating = efficiency >= 1.4 ? 'HOT' : efficiency >= 1.1 ? 'GOOD' : efficiency >= 0.8 ? 'FAIR' : efficiency >= 0.5 ? 'POOR' : 'TERRIBLE';
      const trend = efficiency > old + 0.05 ? 'RISING' : efficiency < old - 0.05 ? 'FALLING' : 'STABLE';
      return { id, efficiency: +efficiency.toFixed(4), rating, priceMultiplier: +clamp(1 + (efficiency - 1) * 0.5, 0.5, 3).toFixed(4), trend };
    });
  }
  drift();
  setInterval(drift, 60 * 60 * 1000).unref();

  async function tidy() {
    const cutoff = Date.now() - WEEK;
    memory = memory.filter((row) => row.lastUpdate >= cutoff);
    await board()?.deleteMany({ lastUpdate: { $lt: cutoff } });
  }
  setInterval(() => tidy().catch((error) => console.error('[legacy] tidy', error.message)), 6 * 60 * 60 * 1000).unref();

  router.get('/market/events', (_req, res) => res.json([event]));
  router.get('/market/upgrades', (_req, res) => res.json(upgrades.map((upgrade) => ({ ...upgrade, cycleStartedAt }))));

  router.get('/leaderboard', async (_req, res) => {
    const rows = board();
    if (rows) return res.json(await rows.find({}, { projection: { _id: 0 } }).sort({ prestige: -1, embers: -1, level: -1 }).limit(50).toArray());
    res.json([...memory].sort((a, b) => b.prestige - a.prestige || b.embers - a.embers || b.level - a.level).slice(0, 50));
  });

  router.post('/leaderboard/ping', async (req, res) => {
    const userId = req.body?.userId;
    if (typeof userId !== 'string' || !userId) return res.status(400).json({ error: 'userId is required' });
    const rows = board();
    const mine = memory.find((row) => row.userId === userId);
    if (mine) mine.lastUpdate = Date.now();
    const found = rows ? (await rows.updateOne({ userId }, { $set: { lastUpdate: Date.now() } })).matchedCount > 0 : Boolean(mine);
    if (!found) return res.status(404).json({ error: 'User not found' });
    res.json({ success: true });
  });

  router.post('/leaderboard', async (req, res) => {
    const { displayName, userId, level, totalScrollTimeMs, embers, prestige } = req.body ?? {};
    if (typeof displayName !== 'string' || !displayName.trim()) return res.status(400).json({ error: 'Display name is required' });
    const number = (value, otherwise) => (Number.isFinite(value) ? value : otherwise);
    const entry = {
      userId: typeof userId === 'string' && userId ? userId : crypto.randomUUID(),
      displayName: displayName.slice(0, 40),
      level: number(level, 1),
      totalScrollTimeMs: number(totalScrollTimeMs, 0),
      embers: number(embers, 0),
      prestige: number(prestige, 0),
      lastUpdate: Date.now(),
    };
    const rows = board();
    const taken = rows
      ? await rows.findOne({ displayName: entry.displayName, userId: { $ne: entry.userId } })
      : memory.find((row) => row.displayName === entry.displayName && row.userId !== entry.userId);
    if (taken) return res.status(400).json({ error: 'This display name is already taken by another device.' });
    if (rows) await rows.updateOne({ userId: entry.userId }, { $set: entry }, { upsert: true });
    else memory = [...memory.filter((row) => row.userId !== entry.userId), entry];
    res.status(201).json(entry);
  });

  return router;
}

module.exports = { legacy };
