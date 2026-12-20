const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const cloudinary = require('cloudinary').v2;
const { nanoid } = require('nanoid');
const { query } = require('../../db');
const { getSocketIo } = require('../../server');

const io = getSocketIo();
const saltRounds = Math.max(10, Number(process.env.SALT_WORK_FACTOR || 10));
if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET, secure: true });
const userFields = 'id, email, nickname, token, email_verified AS "emailVerified", avatar_url AS "urlAvatar", is_online AS "isOnline"';
function canonicalRoomId(roomId) { if (!roomId || roomId === 'undefined' || roomId === 'null') return null; const value = String(roomId); if (value.length < 2) return value; const half = Math.floor(value.length / 2); const reverse = value.slice(half) + value.slice(0, half); return value < reverse ? value : reverse; }
function mapMessage(row) {
  const legacyImage = !row.image_url && /\.(jpe?g|png|gif|svg|webp)(?:[?#]|$)/i.test(row.text || '');
  return { id: row.id, text: legacyImage ? '' : row.text, imageUrl: row.image_url || (legacyImage ? row.text : null), date: row.created_at.toLocaleTimeString(), day: row.created_at.toLocaleDateString(), nickname: row.nickname };
}
async function createUser({ email, password, nickname }) {
  const hash = await bcrypt.hash(password, saltRounds);
  const verificationToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(verificationToken).digest('hex');
  const r = await query(`INSERT INTO users (email, password_hash, nickname, email_verified, verification_token_hash, verification_expires_at) VALUES ($1, $2, $3, FALSE, $4, NOW() + INTERVAL '24 hours') RETURNING ${userFields}`, [email.trim().toLowerCase(), hash, nickname.trim(), tokenHash]);
  return { ...r.rows[0], verificationToken };
}
async function refreshUnverifiedUser({ email, password, nickname }) {
  const hash = await bcrypt.hash(password, saltRounds);
  const verificationToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(verificationToken).digest('hex');
  const r = await query(`UPDATE users SET password_hash = $1, nickname = $2, email_verified = FALSE, verification_token_hash = $3, verification_expires_at = NOW() + INTERVAL '24 hours' WHERE email = $4 AND email_verified = FALSE RETURNING ${userFields}`, [hash, nickname.trim(), tokenHash, email.trim().toLowerCase()]);
  if (!r.rows[0]) return null;
  return { ...r.rows[0], verificationToken };
}
async function renewVerificationToken(email) {
  const verificationToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(verificationToken).digest('hex');
  const r = await query(`UPDATE users SET verification_token_hash = $1, verification_expires_at = NOW() + INTERVAL '24 hours' WHERE email = $2 AND email_verified = FALSE RETURNING email, nickname`, [tokenHash, email.trim().toLowerCase()]);
  if (!r.rows[0]) return null;
  return { ...r.rows[0], verificationToken };
}
async function markEmailVerified(email) {
  await query('UPDATE users SET email_verified = TRUE, verification_token_hash = NULL, verification_expires_at = NULL WHERE email = $1', [email.trim().toLowerCase()]);
}
async function deleteUnverifiedUser(email) {
  await query('DELETE FROM users WHERE email = $1 AND email_verified = FALSE', [email.trim().toLowerCase()]);
}
async function verifyEmailToken(token) {
  const tokenHash = crypto.createHash('sha256').update(String(token || '')).digest('hex');
  const r = await query(`UPDATE users SET email_verified = TRUE, verification_token_hash = NULL, verification_expires_at = NULL WHERE verification_token_hash = $1 AND verification_expires_at > NOW() RETURNING id, email, nickname`, [tokenHash]);
  return r.rows[0] || null;
}
async function findUserByEmail(email) { const r = await query(`SELECT ${userFields}, password_hash FROM users WHERE email = $1`, [String(email).trim().toLowerCase()]); return r.rows[0] || null; }
async function findUserByToken(token) { const r = await query(`SELECT ${userFields} FROM users WHERE token = $1`, [token]); return r.rows[0] || null; }
async function findUserById(id) { const r = await query(`SELECT ${userFields} FROM users WHERE id = $1`, [id]); return r.rows[0] || null; }
async function updateUserToken(id, token) { await query('UPDATE users SET token = $1::text, is_online = ($1::text IS NOT NULL) WHERE id = $2::uuid', [token, id]); }
async function setOnline(id, online) { await query('UPDATE users SET is_online = $1 WHERE id = $2', [Boolean(online), id]); }
async function updateNickname(id, nickname) {
  const value = String(nickname || '').trim();
  if (!value) throw Object.assign(new Error('Nickname is required'), { status: 400 });
  const r = await query('UPDATE users SET nickname = $1 WHERE id = $2 RETURNING nickname', [value, id]);
  if (!r.rows[0]) throw Object.assign(new Error('User not found'), { status: 404 });
  await query('UPDATE messages SET nickname = $1 WHERE sender_id = $2', [value, id]);
  return r.rows[0].nickname;
}
async function getUsers() { const r = await query('SELECT id AS "_id", nickname, is_online AS "isOnline", avatar_url AS "urlAvatar" FROM users ORDER BY nickname'); return r.rows; }
async function getMessages() { const r = await query('SELECT id, text, image_url, created_at, nickname FROM messages WHERE room_id IS NULL ORDER BY created_at'); return r.rows.map(mapMessage); }
async function fetchMessages() { return { messages: await getMessages() }; }
async function sendMessage(nickname, text, id, roomId, senderId, imageUrl = null) { const r = await query(`INSERT INTO messages (id, room_id, sender_id, nickname, text, image_url) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO UPDATE SET text = EXCLUDED.text RETURNING id, text, image_url, created_at, nickname`, [id || nanoid(), canonicalRoomId(roomId), senderId || null, nickname, text || '', imageUrl]); if (roomId) io.to(String(roomId)).emit('privateMessage:fromServer', canonicalRoomId(roomId), nickname); else io.emit('message:fromServer'); return mapMessage(r.rows[0]); }
async function deleteMessage(id, roomId, userId) { await query('DELETE FROM messages WHERE id = $1 AND sender_id = $2 AND room_id IS NOT DISTINCT FROM $3', [id, userId, canonicalRoomId(roomId)]); if (roomId) io.to(String(roomId)).emit('privateDeleteMessage:fromServer', roomId); else io.emit('DeletingMessage'); }
async function updateMessage(id, text, roomId, userId) { await query('UPDATE messages SET text = $1 WHERE id = $2 AND sender_id = $4 AND room_id IS NOT DISTINCT FROM $3', [text, id, canonicalRoomId(roomId), userId]); if (roomId) io.to(String(roomId)).emit('privateEditMessage:fromServer', roomId); else io.emit('User edit message'); }
async function fetchPrivateHistory(roomId) { const canonical = canonicalRoomId(roomId); if (!canonical) return null; const r = await query('SELECT id, text, image_url, created_at, nickname FROM messages WHERE room_id = $1 ORDER BY created_at', [canonical]); return { _id: canonical, messages: r.rows.map(mapMessage) }; }
async function uploadToCloudinary(filePath, folder) {
  if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) return cloudinary.uploader.upload(filePath, { folder });
  const fileName = `local-${nanoid()}${path.extname(filePath).toLowerCase()}`;
  const target = path.join(process.cwd(), 'tmp', fileName);
  await fs.copyFile(filePath, target);
  return { secure_url: `${process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`}/uploads/${encodeURIComponent(fileName)}` };
}
async function cloudAvatar(userId, filePath) { const uploaded = await uploadToCloudinary(filePath, 'Avatars'); await query('UPDATE users SET avatar_url = $1 WHERE id = $2', [uploaded.secure_url, userId]); return uploaded.secure_url; }
async function uploadImg(userId, filePath, nickname, roomId, caption = '') { const uploaded = await uploadToCloudinary(filePath, `files/${userId}`); return sendMessage(nickname, caption, nanoid(), roomId, userId, uploaded.secure_url); }
module.exports = { createUser, refreshUnverifiedUser, renewVerificationToken, markEmailVerified, deleteUnverifiedUser, verifyEmailToken, findUserByEmail, findUserByToken, findUserById, updateUserToken, setOnline, updateNickname, getUsers, getMessages, fetchMessages, sendMessage, deleteMessage, updateMessage, fetchPrivateHistory, cloudAvatar, uploadImg };
