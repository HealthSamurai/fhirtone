import { test, expect } from 'bun:test';
import { Database } from 'bun:sqlite';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import SofJs from '../servers/sof-js/server';

test('sof-js tracks committed chunks on partial failure and removes only the requested SQLite row', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sof-cleanup-'));
  try {
    const server = new SofJs();
    server.db = join(dir, 'data.sqlite');
    const file = join(dir, 'data.ndjson');
    const seen: string[] = [];
    server.onImportWrite = (type, id) => seen.push(`${type}/${id}`);
    writeFileSync(file, Array.from({ length: 500 }, (_, i) => JSON.stringify({ resourceType: 'Patient', id: String(i) })).join('\n') + '\n{}');
    await expect(server.import([file])).rejects.toThrow('FHIR id');
    expect(seen.length).toBe(500);
    expect(seen[0]).toBe('Patient/0');
    await server.cleanupResource('Patient', '0');
    const db = new Database(server.db);
    try {
      expect(db.query('SELECT id FROM patient WHERE id = ?').get('0')).toBeNull();
      expect(db.query('SELECT count(*) AS n FROM patient').get()).toEqual({ n: 499 });
    } finally { db.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
