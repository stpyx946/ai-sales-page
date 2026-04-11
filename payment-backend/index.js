require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { pool, setupSchema } = require('./db');

const app = express();
app.use(cors());
app.use(express.json());

// ========== 辅助函数 ==========
function planToExpiry(planType) {
  const now = new Date();
  switch (planType) {
    case 'daily':
      return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
    case 'monthly':
      return new Date(now.setMonth(now.getMonth() + 1));
    case 'yearly':
      return new Date(now.setFullYear(now.getFullYear() + 1));
    default:
      return null;
  }
}

// ========== 1. 提交付款通知 ==========
// POST /api/submit-payment
app.post('/api/submit-payment', async (req, res) => {
  const { user_id, user_name, plan_type, amount, transaction_id, screenshot_url, remark } = req.body;

  if (!user_id || !plan_type || !amount) {
    return res.status(400).json({ error: '缺少必填字段：user_id, plan_type, amount' });
  }

  const validPlans = ['daily', 'per_use', 'monthly', 'yearly'];
  if (!validPlans.includes(plan_type)) {
    return res.status(400).json({ error: `plan_type 必须是: ${validPlans.join(', ')}` });
  }

  try {
    // 写入 payment_notifications（待审核）
    const insert = await pool.query(
      `INSERT INTO payment_notifications
        (user_id, user_name, plan_type, amount, transaction_id, screenshot_url, remark, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'pending')
       RETURNING id`,
      [user_id, user_name, plan_type, amount, transaction_id || '', screenshot_url || '', remark || '']
    );

    // 同时写入/更新 subscriptions（状态 pending，等 admin 审核）
    const expiresAt = planToExpiry(plan_type);
    await pool.query(
      `INSERT INTO subscriptions (user_id, plan_type, status, amount_paid, transaction_id, expires_at)
       VALUES ($1,$2,'pending',$3,$4,$5)
       ON CONFLICT (user_id) DO UPDATE
         SET plan_type = EXCLUDED.plan_type,
             status = 'pending',
             amount_paid = EXCLUDED.amount_paid,
             transaction_id = EXCLUDED.transaction_id,
             expires_at = EXCLUDED.expires_at,
             updated_at = NOW()`,
      [user_id, plan_type, amount, transaction_id || '', expiresAt]
    );

    res.json({ success: true, notification_id: insert.rows[0].id, message: '提交成功，等待审核' });
  } catch (err) {
    console.error('submit-payment error:', err);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 2. 查询订阅状态 ==========
// GET /api/check/:user_id
app.get('/api/check/:user_id', async (req, res) => {
  const { user_id } = req.params;
  try {
    const { rows } = await pool.query(
      `SELECT user_id, plan_type, status, amount_paid, expires_at, updated_at
       FROM subscriptions WHERE user_id = $1`,
      [user_id]
    );
    if (!rows.length) return res.json({ status: 'none', message: '未找到订阅记录' });

    const sub = rows[0];
    const now = new Date();

    // 自动过期检查
    if (sub.status === 'active' && sub.expires_at && new Date(sub.expires_at) < now) {
      await pool.query(
        `UPDATE subscriptions SET status = 'expired', updated_at = NOW() WHERE user_id = $1`,
        [user_id]
      );
      sub.status = 'expired';
    }

    res.json(sub);
  } catch (err) {
    console.error('check error:', err);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 3. Admin: 列出待审核 ==========
// GET /api/admin/pending
app.get('/api/admin/pending', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM payment_notifications WHERE status = 'pending' ORDER BY created_at DESC`
    );
    res.json(rows);
  } catch (err) {
    console.error('admin/pending error:', err);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 4. Admin: 批准开通 ==========
// POST /api/admin/approve/:id
app.post('/api/admin/approve/:id', async (req, res) => {
  const { id } = req.params;
  try {
    // 读取 payment 记录
    const pRow = await pool.query(`SELECT * FROM payment_notifications WHERE id = $1`, [id]);
    if (!pRow.rows.length) return res.status(404).json({ error: '记录不存在' });
    const payment = pRow.rows[0];

    // 计算到期时间
    const expiresAt = planToExpiry(payment.plan_type);

    // 更新 subscription 为 active
    await pool.query(
      `INSERT INTO subscriptions (user_id, user_name, plan_type, status, amount_paid, transaction_id, expires_at)
       VALUES ($1,$2,$3,'active',$4,$5,$6)
       ON CONFLICT (user_id) DO UPDATE
         SET plan_type = EXCLUDED.plan_type,
             status = 'active',
             amount_paid = EXCLUDED.amount_paid,
             transaction_id = EXCLUDED.transaction_id,
             expires_at = EXCLUDED.expires_at,
             updated_at = NOW()`,
      [payment.user_id, payment.user_name, payment.plan_type, payment.amount, payment.transaction_id, expiresAt]
    );

    // 更新 payment_notifications 状态
    await pool.query(
      `UPDATE payment_notifications SET status = 'approved', reviewed_at = NOW() WHERE id = $1`,
      [id]
    );

    res.json({ success: true, message: `已批准开通 ${payment.plan_type}，到期时间: ${expiresAt}` });
  } catch (err) {
    console.error('approve error:', err);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 5. Admin: 拒绝 ==========
// POST /api/admin/reject/:id
app.post('/api/admin/reject/:id', async (req, res) => {
  const { reason } = req.body;
  try {
    await pool.query(
      `UPDATE payment_notifications SET status = 'rejected', remark = COALESCE(remark || ' | ', '') || $2, reviewed_at = NOW() WHERE id = $1`,
      [id, reason || '审核未通过']
    );
    res.json({ success: true });
  } catch (err) {
    console.error('reject error:', err);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 6. Admin: 所有订阅列表 ==========
// GET /api/admin/subscriptions
app.get('/api/admin/subscriptions', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM subscriptions ORDER BY updated_at DESC LIMIT 100`
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 7. 自动过期任务 ==========
// GET /api/admin/expire-check （可由 cron 触发）
app.get('/api/admin/expire-check', async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE subscriptions SET status = 'expired'
       WHERE status = 'active' AND expires_at < NOW()
       RETURNING user_id, expires_at`
    );
    res.json({ expired_count: result.rowCount, items: result.rows });
  } catch (err) {
    res.status(500).json({ error: '服务器错误' });
  }
});

// ========== 启动 ==========
const PORT = process.env.PORT || 3001;

async function start() {
  await setupSchema();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`✅ Payment backend running on http://0.0.0.0:${PORT}`);
  });
}

start().catch(console.error);
