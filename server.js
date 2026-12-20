require('dotenv').config();
const express = require('express');
const cors = require('cors');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const { migrate, pool } = require('./db');

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use('/uploads', express.static(path.join(process.cwd(), 'tmp')));
const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:3001')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
const corsOptions = {
  credentials: true,
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error(`CORS origin is not allowed: ${origin}`));
  },
};
app.use(cors(corsOptions));

const server = http.createServer(app);
const io = new Server(server, { transports: ['polling', 'websocket'], cors: corsOptions });
io.on('connection', (socket) => {
  socket.broadcast.emit('user:join', socket.id);
  socket.on('typing', (data) => socket.broadcast.emit('userTyping', data));
  socket.on('stopTyping', () => socket.broadcast.emit('userStoppedTyping'));
  socket.on('connect to room', (roomId) => socket.join(String(roomId)));
});
function getSocketIo() { return io; }
module.exports = { getSocketIo, io };

const { userApi } = require('./api/userApi');
app.use('/', userApi);
app.get('/', (_, res) => res.json({
  status: 'ok',
  service: 'chat-lite-backend',
  message: 'Backend is running. Use the frontend application or API routes.',
  health: '/health',
}));
app.get('/health', (_, res) => res.json({ status: 'ok' }));
app.use((err, _, res, __) => {
  console.error(err);
  const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : (err.status || 500);
  const message = err.code === 'LIMIT_FILE_SIZE' ? 'Image is too large (maximum 10 MB)' : (err.message || 'Internal server error');
  res.status(status).json({ status: 'fail', code: status, message });
});

const port = Number(process.env.PORT || 3000);
async function start() {
  await migrate();
  server.listen(port, () => console.log(`Listening on http://localhost:${port}`));
}
if (require.main === module) start().catch((error) => { console.error('Database startup failed:', error.message); process.exitCode = 1; });
process.on('SIGTERM', async () => { await pool.end(); process.exit(0); });
