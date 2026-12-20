const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const pool = new Pool({
  ...(process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL } : {
    host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME || 'chat_lite', user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
  }),
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  max: 10, idleTimeoutMillis: 30000,
});
pool.on('connect', (client) => client.query("SET client_encoding TO 'UTF8'"));
const query = (text, params) => pool.query(text, params);
async function migrate() {
  await query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
}
module.exports = { pool, query, migrate };
