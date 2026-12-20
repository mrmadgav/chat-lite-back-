const { userService } = require('../../services/userService');
const jwt = require('jsonwebtoken');
const fs = require('fs/promises');
const io = require('../../server').getSocketIo();
const { sendVerificationEmail } = require('../../services/emailService');

const fail = (res, status, message) => res.status(status).json({ status: 'error', code: status, message });
function input(req, name) { return typeof req.body[name] === 'string' ? req.body[name].trim() : ''; }
function emailVerificationRequired() { return process.env.REQUIRE_EMAIL_VERIFICATION !== 'false'; }

async function createUser(req, res, next) {
  try {
    const email = input(req, 'email'); const password = input(req, 'password'); const nickname = input(req, 'nickname');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || !nickname || password.length < 8) return fail(res, 400, 'Valid email, nickname and password (minimum 8 characters) are required');
    const normalizedEmail = email.toLowerCase();
    const existing = await userService.findUserByEmail(normalizedEmail);
    if (existing && existing.emailVerified) return fail(res, 409, 'Email or nickname is already in use');
    const user = existing
      ? await userService.refreshUnverifiedUser({ email: normalizedEmail, password, nickname })
      : await userService.createUser({ email: normalizedEmail, password, nickname });
    if (!emailVerificationRequired()) {
      await userService.markEmailVerified(user.email);
      const code = existing ? 200 : 201;
      return res.status(code).json({ status: 'success', code, data: { email: user.email, nickname: user.nickname, message: 'Registration successful. You can log in now' } });
    }
    try {
      await sendVerificationEmail({ email: user.email, nickname: user.nickname, token: user.verificationToken });
    } catch (mailError) {
      console.error('[registration] verification email failed:', mailError.code || mailError.message);
      if (!existing) await userService.deleteUnverifiedUser(normalizedEmail);
      const message = mailError.code === 'RESEND_API_ERROR'
        ? 'The email service is not ready for external recipients. The administrator must verify a sending domain in Resend'
        : mailError.code === 'SENDGRID_API_ERROR'
          ? 'The email service rejected the message. The administrator must verify the sender address in SendGrid'
        : 'The confirmation email could not be sent. Please try again later';
      return fail(res, 503, message);
    }
    const code = existing ? 200 : 201;
    res.status(code).json({ status: 'success', code, data: { email: user.email, nickname: user.nickname, message: 'Confirmation email sent. Check your inbox and spam folder' } });
  } catch (error) { if (error.code === '23505') return fail(res, 409, 'Email or nickname is already in use'); next(error); }
}
async function login(req, res, next) {
  try {
    const user = await userService.findUserByEmail(input(req, 'email'));
    if (emailVerificationRequired() && user && !user.emailVerified) return fail(res, 403, 'Email is not verified. Check your inbox for the confirmation link');
    const valid = user && await require('bcryptjs').compare(input(req, 'password'), user.password_hash);
    if (!valid) return fail(res, 401, 'Email or password is wrong');
    const token = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: '8h' });
    await userService.updateUserToken(user.id, token); await userService.setOnline(user.id, true); io.emit('user:login', user.nickname);
    res.json({ status: 'Success', code: 200, data: { token, userId: user.id, email: user.email, nickname: user.nickname } });
  } catch (error) { next(error); }
}
async function resendVerification(req, res, next) {
  try {
    if (!emailVerificationRequired()) return res.json({ status: 'success', code: 200, data: { message: 'Email verification is disabled in study mode' } });
    const email = input(req, 'email').toLowerCase();
    const user = await userService.renewVerificationToken(email);
    if (user) await sendVerificationEmail({ email: user.email, nickname: user.nickname, token: user.verificationToken });
    res.json({ status: 'success', code: 200, data: { message: 'If the account exists and is not verified, a new confirmation email has been sent' } });
  } catch (error) { console.error('[verification] resend failed:', error.code || error.message); res.status(503).json({ status: 'error', code: 503, message: 'The confirmation email could not be sent. Please try again later' }); }
}
async function verifyEmail(req, res, next) {
  try {
    const user = await userService.verifyEmailToken(req.query.token);
    const appUrl = (process.env.CLIENT_APP_URL || 'http://localhost:3002').replace(/\/$/, '');
    if (!user) return res.redirect(`${appUrl}/login?verified=0`);
    return res.redirect(`${appUrl}/login?verified=1`);
  } catch (error) { return next(error); }
}
async function logout(req, res, next) { try { await userService.updateUserToken(req.user.id, null); await userService.setOnline(req.user.id, false); io.emit('user:logout'); res.json({ status: 'success', code: 200, data: 'Logout successful' }); } catch (e) { next(e); } }
async function getMessages(req, res, next) { try { res.json({ status: 'success', code: 200, data: await userService.getMessages(req.user.id) }); } catch (e) { next(e); } }
async function getUsers(req, res, next) { try { res.json({ status: 'success', code: 200, data: await userService.getUsers() }); } catch (e) { next(e); } }
async function sendMessage(req, res, next) { try { const text = input(req, 'text'); if (!text) return fail(res, 400, 'Message text is required'); const result = await userService.sendMessage(req.user.nickname, text, input(req, 'id'), input(req, 'roomId'), req.user.id); res.json({ status: 'success', code: 200, data: { 'message have sent': result } }); } catch (e) { next(e); } }
async function findUserByToken(req, res) { res.json({ status: 'success', code: 200, data: { _id: req.user.id, nickname: req.user.nickname, urlAvatar: req.user.urlAvatar } }); }
async function updateNickname(req, res, next) { try { const nickname = await userService.updateNickname(req.user.id, input(req, 'nickname')); res.json({ status: 'success', code: 200, data: { nickname } }); } catch (e) { if (e.code === '23505') return fail(res, 409, 'Nickname is already in use'); next(e); } }
async function fetchMessages(req, res, next) { try { res.json({ status: 'success', code: 200, data: await userService.fetchMessages() }); } catch (e) { next(e); } }
async function deleteMessage(req, res, next) { try { await userService.deleteMessage(input(req, 'id'), input(req, 'roomId'), req.user.id); res.json({ status: 'success', code: 200 }); } catch (e) { next(e); } }
async function updateMessage(req, res, next) { try { const text = input(req, 'text'); await userService.updateMessage(input(req, 'id'), text, input(req, 'roomId'), req.user.id); res.json({ status: 'success', code: 200 }); } catch (e) { next(e); } }
async function uploadImg(req, res, next) { try { if (!req.file) return fail(res, 400, 'Image is required'); const result = await userService.uploadImg(req.user.id, req.file.path, req.user.nickname, req.query.roomId, input(req, 'caption')); await fs.unlink(req.file.path).catch(() => {}); res.json({ status: 'Success', code: 200, data: { imgUrl: result } }); } catch (e) { next(e); } }
async function cloudAvatar(req, res, next) { try { if (!req.file) return fail(res, 400, 'Avatar is required'); const result = await userService.cloudAvatar(req.user.id, req.file.path); await fs.unlink(req.file.path).catch(() => {}); res.json({ status: 'Success', code: 200, data: { avatarUrl: result } }); } catch (e) { next(e); } }
async function fetchPrivateHistory(req, res, next) { try { res.json({ status: 'success', code: 200, data: await userService.fetchPrivateHistory(req.query.roomId) }); } catch (e) { next(e); } }
async function hello(req, res) { res.json({ status: 'success', code: 200, data: 'hello world' }); }
module.exports = { createUser, login, resendVerification, verifyEmail, logout, getMessages, getUsers, sendMessage, findUserByToken, updateNickname, fetchMessages, deleteMessage, updateMessage, uploadImg, cloudAvatar, fetchPrivateHistory, hello };
