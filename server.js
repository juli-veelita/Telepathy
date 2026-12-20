const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 5e6 // Permite subir avatares de hasta 5MB
});

app.use(express.static(path.join(__dirname, 'public')));

const rooms = {};

const RANDOM_TOPICS = [
  "Comida favorita", "Un color", "Un animal", "Un país", "Un objeto de la casa",
  "Algo que llevás a la playa", "Una película o serie", "Un superpoder",
  "Algo frío", "Una estación del año", "Un deporte", "Un instrumento musical"
];

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return rooms[code] ? generateRoomCode() : code;
}

function normalizeWord(word) {
  return word
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

io.on('connection', (socket) => {
  socket.on('createRoom', ({ name, avatar }) => {
    const code = generateRoomCode();
    rooms[code] = {
      code,
      hostId: socket.id,
      status: 'lobby', // lobby | playing | revealed | won
      settings: {
        topicMode: 'random', // random | custom
        topic: RANDOM_TOPICS[Math.floor(Math.random() * RANDOM_TOPICS.length)],
        useTimer: true,
        timerSeconds: 30
      },
      players: [{
        id: socket.id,
        name: name || 'Jugador 1',
        avatar: avatar || null,
        word: null,
        ready: false
      }],
      turn: 1,
      startTime: null
    };
    socket.join(code);
    socket.emit('roomJoined', { room: rooms[code], playerId: socket.id });
  });

  socket.on('joinRoom', ({ code, name, avatar }) => {
    const roomCode = (code || '').trim().toUpperCase();
    const room = rooms[roomCode];
    if (!room) {
      return socket.emit('errorMsg', 'No se encontró la sala.');
    }
    if (room.players.length >= 6) {
      return socket.emit('errorMsg', 'La sala está llena (máximo 6 jugadores).');
    }
    if (room.status !== 'lobby') {
      return socket.emit('errorMsg', 'La partida ya empezó.');
    }

    const player = {
      id: socket.id,
      name: name || `Jugador ${room.players.length + 1}`,
      avatar: avatar || null,
      word: null,
      ready: false
    };
    room.players.push(player);
    socket.join(roomCode);
    socket.emit('roomJoined', { room, playerId: socket.id });
    io.to(roomCode).emit('roomUpdated', room);
  });

  socket.on('updateSettings', ({ code, topicMode, customTopic, useTimer, timerSeconds }) => {
    const room = rooms[code];
    if (!room || room.hostId !== socket.id) return;

    room.settings.topicMode = topicMode;
    if (topicMode === 'custom') {
      room.settings.topic = customTopic || 'Libre';
    } else {
      room.settings.topic = RANDOM_TOPICS[Math.floor(Math.random() * RANDOM_TOPICS.length)];
    }
    room.settings.useTimer = useTimer;
    room.settings.timerSeconds = Number(timerSeconds) || 30;

    io.to(code).emit('roomUpdated', room);
  });

  socket.on('startGame', ({ code }) => {
    const room = rooms[code];
    if (!room || room.hostId !== socket.id) return;
    if (room.players.length < 2) {
      return socket.emit('errorMsg', 'Necesitás al menos 2 jugadores para empezar.');
    }

    room.status = 'playing';
    room.turn = 1;
    room.startTime = Date.now();
    room.players.forEach(p => {
      p.word = null;
      p.ready = false;
    });
    io.to(code).emit('gameStarted', room);
  });

  socket.on('submitWord', ({ code, word }) => {
    const room = rooms[code];
    if (!room || room.status !== 'playing') return;

    const player = room.players.find(p => p.id === socket.id);
    if (!player || player.ready) return;

    player.word = (word || '').trim() || '...';
    player.ready = true;

    const allReady = room.players.every(p => p.ready);
    if (allReady) {
      const firstWord = normalizeWord(room.players[0].word);
      const allMatch = room.players.every(p => normalizeWord(p.word) === firstWord && firstWord !== '...');
      room.status = allMatch ? 'won' : 'revealed';
      io.to(code).emit('wordsRevealed', { room, matched: allMatch });
    } else {
      io.to(code).emit('roomUpdated', room);
    }
  });

  socket.on('nextAttempt', ({ code }) => {
    const room = rooms[code];
    if (!room) return;

    room.turn += 1;
    room.status = 'playing';
    room.players.forEach(p => {
      p.word = null;
      p.ready = false;
    });
    io.to(code).emit('newRound', room);
  });

  socket.on('backToLobby', ({ code }) => {
    const room = rooms[code];
    if (!room) return;

    room.status = 'lobby';
    room.turn = 1;
    if (room.settings.topicMode === 'random') {
      room.settings.topic = RANDOM_TOPICS[Math.floor(Math.random() * RANDOM_TOPICS.length)];
    }
    room.players.forEach(p => {
      p.word = null;
      p.ready = false;
    });
    io.to(code).emit('roomUpdated', room);
  });

  socket.on('disconnect', () => {
    for (const code in rooms) {
      const room = rooms[code];
      const idx = room.players.findIndex(p => p.id === socket.id);
      if (idx !== -1) {
        room.players.splice(idx, 1);
        if (room.players.length === 0) {
          delete rooms[code];
        } else {
          if (room.hostId === socket.id) {
            room.hostId = room.players[0].id;
          }
          io.to(code).emit('roomUpdated', room);
        }
        break;
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${PORT}`);
});
