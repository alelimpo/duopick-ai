/** Fake in-memory di D1 (node:sqlite) e KV per i test, senza Miniflare. */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

type Val = string | number | bigint | null | Uint8Array;
const norm = (v: unknown): Val => (v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : (v as Val));

class Stmt {
  constructor(private db: DatabaseSync, private sql: string, private params: Val[] = []) {}
  bind(...p: unknown[]) {
    return new Stmt(this.db, this.sql, p.map(norm));
  }
  private conv(row: Record<string, unknown> | undefined) {
    if (!row) return null;
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) o[k] = typeof v === "bigint" ? Number(v) : v;
    return o;
  }
  async first<T>(col?: string): Promise<T | null> {
    const r = this.conv(this.db.prepare(this.sql).get(...this.params) as Record<string, unknown> | undefined);
    if (!r) return null;
    return (col ? r[col] : r) as T;
  }
  async all<T>() {
    const rows = (this.db.prepare(this.sql).all(...this.params) as Record<string, unknown>[]).map((r) => this.conv(r));
    return { results: rows as T[], success: true, meta: {} };
  }
  async run() {
    const isReturning = /\breturning\b/i.test(this.sql);
    if (isReturning) {
      const rows = this.db.prepare(this.sql).all(...this.params);
      return { success: true, results: rows, meta: { changes: rows.length } };
    }
    const r = this.db.prepare(this.sql).run(...this.params);
    return { success: true, results: [], meta: { changes: Number(r.changes) } };
  }
}

export function fakeD1(): D1Database & { raw: DatabaseSync } {
  const db = new DatabaseSync(":memory:");
  const dir = join(import.meta.dirname, "..", "migrations");
  for (const f of readdirSync(dir).filter((f: string) => f.endsWith(".sql")).sort()) db.exec(readFileSync(join(dir, f), "utf8"));
  return {
    raw: db,
    prepare: (sql: string) => new Stmt(db, sql),
    batch: async (stmts: Stmt[]) => Promise.all(stmts.map((s) => s.run())),
    exec: async (sql: string) => {
      db.exec(sql);
      return { count: 0, duration: 0 };
    },
  } as unknown as D1Database & { raw: DatabaseSync };
}

export function fakeKV(): KVNamespace & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    get: async (k: string, type?: string | { type?: string }) => {
      const v = store.get(k);
      if (v === undefined) return null;
      const t = typeof type === "string" ? type : type?.type;
      return t === "json" ? JSON.parse(v) : v;
    },
    put: async (k: string, v: string) => {
      store.set(k, v);
    },
    delete: async (k: string) => {
      store.delete(k);
    },
  } as unknown as KVNamespace & { store: Map<string, string> };
}

export function fakeCtx() {
  const pending: Promise<unknown>[] = [];
  return {
    ctx: { waitUntil: (p: Promise<unknown>) => pending.push(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext,
    flush: () => Promise.allSettled(pending),
  };
}
