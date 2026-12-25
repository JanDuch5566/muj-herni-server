'use strict';

/**
 * Where the league is kept. Both stores do the same; the one in memory forgets everything on a restart and is only good
 * for tests and for a first look.
 *
 * A row: { id, name, nameKey, ms, sols, islands, seenAt }. The player's secret is never stored, only its hash (the id),
 * so nobody can take over a row by reading the database or the public list.
 */

class NameTaken extends Error {}

const DAY = 24 * 60 * 60 * 1000;
/** Players who have not opened the game or sent a sign of life for this long are forgotten. */
const KEEP_DAYS = 30;

const visible = ({ id, _id, name, ms, sols, islands }) => ({ id: id ?? _id, name, ms, sols, islands });

class MemoryStore {
  rows = new Map();

  #fresh() {
    const limit = Date.now() - KEEP_DAYS * DAY;
    for (const [id, row] of this.rows) if (row.seenAt.getTime() < limit) this.rows.delete(id);
    return [...this.rows.values()].sort((a, b) => b.ms - a.ms || b.sols - a.sols);
  }

  async find(id) { return this.rows.get(id) ?? null; }

  async save(row) {
    for (const other of this.rows.values()) if (other.nameKey === row.nameKey && other.id !== row.id) throw new NameTaken();
    this.rows.set(row.id, row);
  }

  async top(count) { return this.#fresh().slice(0, count).map(visible); }

  async place(id) {
    const at = this.#fresh().findIndex((row) => row.id === id);
    return at < 0 ? null : at + 1;
  }

  async remove(id) { return this.rows.delete(id); }
  async count() { return this.rows.size; }
}

class MongoStore {
  constructor(collection) { this.rows = collection; }

  async prepare() {
    await this.rows.createIndex({ nameKey: 1 }, { unique: true });
    await this.rows.createIndex({ ms: -1, sols: -1 });
    // MongoDB itself throws out the rows that nobody has touched for a while.
    await this.rows.createIndex({ seenAt: 1 }, { expireAfterSeconds: (KEEP_DAYS * DAY) / 1000 });
  }

  async find(id) { return this.rows.findOne({ _id: id }); }

  async save({ id, ...row }) {
    try {
      await this.rows.updateOne({ _id: id }, { $set: row }, { upsert: true });
    } catch (error) {
      if (error.code === 11000 && error.keyPattern?.nameKey) throw new NameTaken();
      throw error;
    }
  }

  async top(count) {
    return (await this.rows.find().sort({ ms: -1, sols: -1 }).limit(count).toArray()).map(visible);
  }

  async place(id) {
    const row = await this.find(id);
    if (!row) return null;
    const better = await this.rows.countDocuments({ $or: [{ ms: { $gt: row.ms } }, { ms: row.ms, sols: { $gt: row.sols } }] });
    return better + 1;
  }

  async remove(id) { return (await this.rows.deleteOne({ _id: id })).deletedCount > 0; }
  async count() { return this.rows.estimatedDocumentCount(); }
}

module.exports = { MemoryStore, MongoStore, NameTaken, visible };
