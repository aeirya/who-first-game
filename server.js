#!/usr/bin/env node
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = __dirname;
const rooms = new Map();
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '127.0.0.1';
const maxBody = 1024 * 1024;

function makeRoomId() {
  let id;
  do { id = Array.from({ length: 4 }, () => String.fromCharCode(97 + crypto.randomInt(26))).join(''); } while (rooms.has(id));
  return id;
}

function send(res, status, value, type = 'application/json; charset=utf-8') {
  const body = type.startsWith('application/json') ? JSON.stringify(value) : value;
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => {
      data += chunk;
      if (data.length > maxBody) {
        reject(Object.assign(new Error('Request too large'), { status: 413 }));
        req.destroy();
      }
    });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); }
      catch { reject(Object.assign(new Error('Invalid JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function publicRoom(room) {
  return {
    id: room.id,
    lang: room.lang,
    players: room.players,
    questions: room.questions,
    joined: [...room.joined.values()],
    status: room.status,
    game: room.game ? {
      status: room.game.status,
      questionIndex: room.game.questionIndex,
      submittedCount: Object.keys(room.game.votes).length,
      submittedPlayerIds: Object.keys(room.game.votes),
      results: room.game.status === 'results' ? room.game.results : null,
      secondResults: room.game.status === 'results' ? (room.game.secondResults || {}) : null,
      ballots: room.game.status === 'results' || room.game.status === 'done' ? Object.entries(room.game.votes || {}).map(([voterId, vote]) => ({ voterId, targetPlayerId: typeof vote === 'string' ? vote : vote.targetPlayerId, secondTargetPlayerId: typeof vote === 'string' ? null : vote.secondTargetPlayerId || null })) : null,
      history: room.game.history || []
    } : null,
    createdAt: room.createdAt
  };
}

async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/api/rooms' && req.method === 'POST') {
    const body = await readBody(req);
    if (!Array.isArray(body.players) || body.players.length < 1 || !Array.isArray(body.questions)) {
      return send(res, 400, { error: 'A room needs players and questions.' });
    }
    const requestedId = typeof body.roomId === 'string' ? body.roomId.toLowerCase() : '';
    if (requestedId && !/^[a-z]{4}$/.test(requestedId)) return send(res, 400, { error: 'Room IDs must contain four lowercase letters.' });
    if (requestedId && rooms.has(requestedId)) return send(res, 409, { error: 'That room ID is already in use.' });
    const room = {
      id: requestedId || makeRoomId(),
      hostToken: crypto.randomBytes(24).toString('base64url'),
      lang: body.lang === 'fa' ? 'fa' : 'en',
      players: body.players.slice(0, 30).map(p => ({
        id: String(p.id).slice(0, 80),
        name: String(p.name || 'Friend').slice(0, 48),
        avatar: String(p.avatar || 'shark').slice(0, 24),
        photo: typeof p.photo === 'string' && p.photo.length < 100000 ? p.photo : ''
      })),
      questions: body.questions.slice(0, 250).map(q => ({
        id: String(q.id).slice(0, 80),
        text: String(q.text || '').slice(0, 800),
        picked: q.picked !== false
      })).filter(q => q.text),
      joined: new Map(),
      status: 'lobby',
      game: null,
      createdAt: Date.now()
    };
    rooms.set(room.id, room);
    return send(res, 201, { room: publicRoom(room), hostToken: room.hostToken, roomBaseUrl: process.env.ROOM_PUBLIC_URL || '' });
  }

  const match = url.pathname.match(/^\/api\/rooms\/([A-Za-z0-9_-]+)(?:\/(join|change|start|questions|vote|next))?$/);
  if (match) {
    const [, id, action] = match;
    const room = rooms.get(id);
    if (!room) return send(res, 404, { error: 'Room not found or expired.' });
    if (req.method === 'GET' && !action) return send(res, 200, { room: publicRoom(room) });
    if (req.method === 'POST' && action === 'join') {
      const body = await readBody(req);
      const player = room.players.find(p => p.id === body.playerId);
      if (!player) return send(res, 404, { error: 'That character is not in this room.' });
      const current = [...room.joined.values()].find(entry => entry.playerId === player.id);
      if (current) return send(res, 409, { error: 'That character has already been chosen.' });
      if (room.status !== 'lobby') return send(res, 409, { error: 'This game has already started.' });
      const joined = { playerId: player.id, name: player.name, avatar: player.avatar, photo: player.photo };
      room.joined.set(player.id, joined);
      return send(res, 201, { room: publicRoom(room), joined });
    }
    if (req.method === 'POST' && action === 'change') {
      const body = await readBody(req);
      if (room.status !== 'lobby') return send(res, 409, { error: 'Characters are locked after the game starts.' });
      const current = room.joined.get(body.fromPlayerId);
      const next = room.players.find(player => player.id === body.toPlayerId);
      if (!current) return send(res, 403, { error: 'Your current character is no longer in this room.' });
      if (!next) return send(res, 404, { error: 'That character is not in this room.' });
      if ([...room.joined.values()].some(entry => entry.playerId === next.id)) return send(res, 409, { error: 'That character has already been chosen.' });
      room.joined.delete(body.fromPlayerId);
      const joined = { playerId: next.id, name: next.name, avatar: next.avatar, photo: next.photo };
      room.joined.set(next.id, joined);
      return send(res, 200, { room: publicRoom(room), joined });
    }
    if (req.method === 'POST' && action === 'start') {
      const body = await readBody(req);
      if (!body.hostToken || body.hostToken !== room.hostToken) return send(res, 403, { error: 'Only the host can start this room.' });
      if (room.joined.size < 1) return send(res, 409, { error: 'At least one player must join.' });
      room.status = 'playing';
      room.game = { status: 'question', questionIndex: 0, votes: {}, results: null, secondResults: null, history: [] };
      return send(res, 200, { room: publicRoom(room) });
    }
    if (req.method === 'POST' && action === 'questions') {
      const body = await readBody(req);
      const isHost = body.hostToken && body.hostToken === room.hostToken;
      const isPlayer = [...room.joined.values()].some(entry => entry.playerId === body.playerId);
      if (!isHost && !isPlayer) return send(res, 403, { error: 'Join the room before editing questions.' });
      if (room.status !== 'lobby') return send(res, 409, { error: 'Questions are locked after the game starts.' });
      if (!Array.isArray(body.questions) || !body.questions.some(q => String(q.text || '').trim() && q.picked !== false)) return send(res, 400, { error: 'Keep at least one selected question.' });
      room.questions = body.questions.slice(0, 250).map(q => ({
        id: String(q.id || crypto.randomUUID()).slice(0, 80),
        text: String(q.text || '').trim().slice(0, 800),
        picked: q.picked !== false,
        tags: Array.isArray(q.tags) ? q.tags.map(tag => String(tag).slice(0, 80)).slice(0, 20) : []
      })).filter(q => q.text);
      return send(res, 200, { room: publicRoom(room) });
    }
    if (req.method === 'POST' && action === 'vote') {
      const body = await readBody(req);
      if (room.status !== 'playing' || !room.game || room.game.status !== 'question') return send(res, 409, { error: 'This question is not accepting votes.' });
      if (!room.joined.has(body.playerId)) return send(res, 403, { error: 'Join the room before voting.' });
      if (body.questionIndex !== room.game.questionIndex) return send(res, 409, { error: 'The room has moved to another question.' });
      if (body.targetPlayerId && !room.players.some(player => player.id === body.targetPlayerId)) return send(res, 404, { error: 'That friend is not in this room.' });
      if (body.secondTargetPlayerId && !body.targetPlayerId) return send(res, 400, { error: 'A second choice needs a first choice.' });
      if (body.secondTargetPlayerId && !room.players.some(player => player.id === body.secondTargetPlayerId)) return send(res, 404, { error: 'That second choice is not in this room.' });
      if (body.secondTargetPlayerId === body.targetPlayerId) return send(res, 400, { error: 'Choose a different friend for your second choice.' });
      if (room.game.votes[body.playerId]) return send(res, 409, { error: 'You already voted on this question.' });
      room.game.votes[body.playerId] = { targetPlayerId: body.targetPlayerId, secondTargetPlayerId: body.secondTargetPlayerId || null };
      if (Object.keys(room.game.votes).length >= room.joined.size) {
        room.game.results = {};
        room.game.secondResults = {};
        for (const vote of Object.values(room.game.votes)) {
          const primary = typeof vote === 'string' ? vote : vote.targetPlayerId;
          const second = typeof vote === 'string' ? null : vote.secondTargetPlayerId;
          if (primary) room.game.results[primary] = (room.game.results[primary] || 0) + 1;
          if (second) room.game.secondResults[second] = (room.game.secondResults[second] || 0) + 1;
        }
        room.game.status = 'results';
      }
      return send(res, 200, { room: publicRoom(room) });
    }
    if (req.method === 'POST' && action === 'next') {
      const body = await readBody(req);
      if (!room.joined.has(body.playerId)) return send(res, 403, { error: 'Join the room before continuing.' });
      if (!room.game || room.game.status !== 'results') return send(res, 409, { error: 'Wait until everyone has voted.' });
      if (body.questionIndex !== room.game.questionIndex) return send(res, 409, { error: 'The room has already moved on.' });
      const totalQuestions = room.questions.filter(question => question.picked).length;
      room.game.history.push({ questionIndex: room.game.questionIndex, results: { ...(room.game.results || {}) }, secondResults: { ...(room.game.secondResults || {}) }, ballots: Object.entries(room.game.votes).map(([voterId, vote]) => ({ voterId, targetPlayerId: typeof vote === 'string' ? vote : vote.targetPlayerId, secondTargetPlayerId: typeof vote === 'string' ? null : vote.secondTargetPlayerId || null })) });
      if (room.game.questionIndex + 1 >= totalQuestions) {
        room.game.status = 'done';
        room.status = 'done';
      } else {
        room.game.questionIndex += 1;
        room.game.status = 'question';
        room.game.votes = {};
        room.game.results = null;
        room.game.secondResults = null;
      }
      return send(res, 200, { room: publicRoom(room) });
    }
  }

  if (url.pathname === '/health') return send(res, 200, { ok: true, rooms: rooms.size });
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed.' });

  let pathname;
  try { pathname = decodeURIComponent(url.pathname); }
  catch { return send(res, 400, 'Bad URL', 'text/plain; charset=utf-8'); }
  const roomRoute = pathname.match(/^\/([a-z]{4})\/?$/i);
  const legacyRoomRoute = pathname.match(/^\/r-([a-z]{4})\/?$/i);
  if ((roomRoute || legacyRoomRoute) && pathname.endsWith('/')) {
    res.writeHead(308, { location: `/${(roomRoute || legacyRoomRoute)[1].toLowerCase()}`, 'cache-control': 'no-store' });
    return res.end();
  }
  const requested = pathname === '/' || roomRoute || legacyRoomRoute ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = path.resolve(root, requested);
  if (!file.startsWith(`${root}${path.sep}`) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
  }
  const type = file.endsWith('.html') ? 'text/html; charset=utf-8' : file.endsWith('.js') ? 'text/javascript; charset=utf-8' : file.endsWith('.webp') ? 'image/webp' : file.endsWith('.png') ? 'image/png' : /\.(?:jpe?g)$/i.test(file) ? 'image/jpeg' : 'application/octet-stream';
  res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

setInterval(() => {
  const cutoff = Date.now() - 6 * 60 * 60 * 1000;
  for (const [id, room] of rooms) if (room.createdAt < cutoff) rooms.delete(id);
}, 30 * 60 * 1000).unref();

http.createServer((req, res) => {
  route(req, res).catch(error => {
    if (!res.headersSent) send(res, error.status || 500, { error: error.message || 'Server error.' });
    else res.destroy();
  });
}).listen(port, host, () => {
  console.log(`Who First is available at http://${host}:${port}`);
});
