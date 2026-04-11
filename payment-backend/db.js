const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

async function setupSchema() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS subscriptions (
        id          SERIAL PRIMARY KEY,
        user_id     VARCHAR(64)  NOT NULL UNIQUE,
        user_name   VARCHAR(128),
        plan_type   VARCHAR(32)  NOT NULL,
        status      VARCHAR(32)  NOT NULL DEFAULT 'pending',
        amount_paid DECIMAL(10,2),
        transaction_id VARCHAR(128),
        paid_at     TIMESTAMP,
        expires_at  TIMESTAMP,
        created_at  TIMESTAMP DEFAULT NOW(),
        updated_at  TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS payment_notifications (
        id          SERIAL PRIMARY KEY,
        user_id     VARCHAR(64),
        plan_type   VARCHAR(32),
        amount      DECIMAL(10,2),
        transaction_id VARCHAR(128),
        screenshot_url TEXT,
        remark      TEXT,
        status      VARCHAR(32) DEFAULT 'received',
        reviewed_at TIMESTAMP,
        reviewed_by VARCHAR(64),
        created_at  TIMESTAMP DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_subs_user ON subscriptions(user_id);
      CREATE INDEX IF NOT EXISTS idx_subs_status_expires ON subscriptions(status, expires_at);
      CREATE INDEX IF NOT EXISTS idx_payments_status ON payment_notifications(status);
    `);
    console.log('✅ Schema setup complete');
  } finally {
    client.release();
  }
}

module.exports = { pool, setupSchema };
