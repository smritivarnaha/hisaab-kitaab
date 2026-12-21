import { VercelRequest, VercelResponse } from '@vercel/node';
import { neon } from '@neondatabase/serverless';

function getDb() {
  const connectionString =
    process.env.POSTGRES_URL ||
    process.env.DATABASE_URL ||
    process.env.NEON_DATABASE_URL ||
    process.env.POSTGRES_URL_NON_POOLING;

  if (!connectionString) {
    throw new Error('Database connection string is missing. Please set POSTGRES_URL in environment variables.');
  }

  return neon(connectionString);
}

let tableInitialized = false;

async function ensureTable(sql: ReturnType<typeof neon>) {
  if (tableInitialized) return;
  try {
    await sql`
      CREATE TABLE IF NOT EXISTS ai_memory (
        "id" TEXT PRIMARY KEY,
        "memoryJson" TEXT NOT NULL,
        "updatedAt" BIGINT NOT NULL,
        "userId" TEXT NOT NULL DEFAULT 'nandini'
      )
    `;
    // Safely migrate legacy ai_memory tables that were created without "id" / "memoryJson" / "updatedAt" / "userId"
    await sql`ALTER TABLE ai_memory ADD COLUMN IF NOT EXISTS "id" TEXT`;
    await sql`ALTER TABLE ai_memory ADD COLUMN IF NOT EXISTS "memoryJson" TEXT`;
    await sql`ALTER TABLE ai_memory ADD COLUMN IF NOT EXISTS "updatedAt" BIGINT`;
    await sql`ALTER TABLE ai_memory ADD COLUMN IF NOT EXISTS "userId" TEXT DEFAULT 'nandini'`;
    await sql`CREATE INDEX IF NOT EXISTS idx_memory_user ON ai_memory ("userId")`;
    tableInitialized = true;
  } catch (err) {
    console.warn('ai_memory ensureTable warning:', err);
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-User-Id');
  if (req.method === 'OPTIONS') return res.status(200).end();

  let sql: any;
  try {
    sql = getDb();
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }

  try {
    if (!tableInitialized) {
      await ensureTable(sql);
    }

    const userId = String(req.query.userId || req.headers['x-user-id'] || 'nandini').toLowerCase().trim();
    const memoryId = 'memory_' + userId;

    if (req.method === 'GET') {
      const rows: any = await sql`
        SELECT * FROM ai_memory
        WHERE "userId" = ${userId} OR "id" = ${memoryId}
        ORDER BY "updatedAt" DESC NULLS LAST
        LIMIT 1
      `;
      if (!rows.length) return res.status(200).json(null);
      const raw = rows[0].memoryJson ?? rows[0].memory ?? rows[0].data ?? null;
      if (!raw) return res.status(200).json(null);
      if (typeof raw === 'object') return res.status(200).json(raw);
      try {
        return res.status(200).json(JSON.parse(String(raw)));
      } catch {
        return res.status(200).json(null);
      }
    }

    if (req.method === 'POST') {
      const body = req.body;
      if (!body) return res.status(400).json({ error: 'Missing memory payload' });

      const jsonStr = JSON.stringify(body);
      const now = Date.now();

      const existing: any = await sql`
        SELECT "userId", "id" FROM ai_memory
        WHERE "userId" = ${userId} OR "id" = ${memoryId}
        LIMIT 1
      `;

      if (existing.length > 0) {
        await sql`
          UPDATE ai_memory
          SET "memoryJson" = ${jsonStr},
              "updatedAt" = ${now},
              "id" = ${memoryId},
              "userId" = ${userId}
          WHERE "userId" = ${userId} OR "id" = ${memoryId}
        `;
      } else {
        await sql`
          INSERT INTO ai_memory ("id", "memoryJson", "updatedAt", "userId")
          VALUES (${memoryId}, ${jsonStr}, ${now}, ${userId})
        `;
      }
      return res.status(200).json({ success: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err: any) {
    console.error('Memory API error:', err);
    return res.status(500).json({ error: err.message });
  }
}
