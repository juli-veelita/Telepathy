const socket = io();

let currentRoom = null;
let myId = null;
let myAvatar = null;
let totalTimerInterval = null;
let roundTimerInterval = null;

// Elementos
const views = {
  home: document.getElementById('view-home'),
  lobby: document.getElementById('view-lobby'),
  game: document.getElementById('view-game')
};

const avatarInput = document.getElementById('avatarInput');
const avatarPreview = document.getElementById('avatarPreview');
const avatarPlaceholder = document.getElementById('avatarPlaceholder');
const playerNameInput = document.getElementById('playerName');
const roomCodeInput = document.getElementById('roomCodeInput');
const homeError = document.getElementById('homeError');

function showView(name) {
  Object.values(views).forEach(v => v.classList.remove('active'));
  views[name].classList.add('active');
}

// Leer código de sala desde la URL (para QR)
const params = new URLSearchParams(window.location.search);
if (params.get('room')) {
  roomCodeInput.value = params.get('room').toUpperCase();
}

// Subida de foto de perfil
avatarInput.addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    myAvatar = reader.result;
    avatarPreview.src = myAvatar;
    avatarPreview.hidden = false;
    avatarPlaceholder.hidden = true;
  };
  reader.readAsDataURL(file);
});

// Crear y unirse
document.getElementById('btnCreate').addEventListener('click', () => {
  homeError.textContent = '';
  socket.emit('createRoom', {
    name: playerNameInput.value.trim(),
    avatar: myAvatar
  });
});

document.getElementById('btnJoin').addEventListener('click', () => {
  homeError.textContent = '';
  const code = roomCodeInput.value.trim().toUpperCase();
  if (!code) return (homeError.textContent = 'Ingresá un código de sala.');
  socket.emit('joinRoom', {
    code,
    name: playerNameInput.value.trim(),
    avatar: myAvatar
  });
});

// Eventos de sala
socket.on('errorMsg', (msg) => {
  if (views.home.classList.contains('active')) homeError.textContent = msg;
  else document.getElementById('lobbyError').textContent = msg;
});

socket.on('roomJoined', ({ room, playerId }) => {
  currentRoom = room;
  myId = playerId;
  renderLobby(room);
  showView('lobby');
  generateQR(room.code);
});

socket.on('roomUpdated', (room) => {
  currentRoom = room;
  if (room.status === 'lobby') {
    stopTimers();
    showView('lobby');
    renderLobby(room);
  } else {
    renderGame(room);
  }
});

socket.on('gameStarted', (room) => {
  currentRoom = room;
  showView('game');
  renderGame(room);
  startTotalTimer(room.startTime);
  if (room.settings.useTimer) startRoundTimer(room.settings.timerSeconds);
});

socket.on('newRound', (room) => {
  currentRoom = room;
  renderGame(room);
  if (room.settings.useTimer) startRoundTimer(room.settings.timerSeconds);
});

socket.on('wordsRevealed', ({ room, matched }) => {
  currentRoom = room;
  clearInterval(roundTimerInterval);
  renderGame(room, matched);
});

// Generar QR
function generateQR(code) {
  const qrContainer = document.getElementById('qrcode');
  qrContainer.innerHTML = '';
  const url = `${window.location.origin}/?room=${code}`;
  new QRCode(qrContainer, { text: url, width: 88, height: 88, colorDark: '#1e3a5f', colorLight: '#ffffff' });
}

// Renderizar Lobby
function renderLobby(room) {
  document.getElementById('displayRoomCode').textContent = room.code;
  document.getElementById('lobbyError').textContent = '';

  const list = document.getElementById('playersLobby');
  list.innerHTML = '';
  room.players.forEach(p => {
    const div = document.createElement('div');
    div.className = 'player-chip';
    const avatarHtml = p.avatar
      ? `<img src="${p.avatar}" alt="${p.name}" />`
      : p.name.charAt(0).toUpperCase();
    div.innerHTML = `
      <div class="player-avatar">${avatarHtml}</div>
      <strong>${p.name} ${p.id === room.hostId ? '👑' : ''}</strong>
    `;
    list.appendChild(div);
  });

  const isHost = myId === room.hostId;
  document.getElementById('hostSettings').hidden = !isHost;
  document.getElementById('guestWaitMsg').hidden = isHost;

  if (isHost) {
    document.getElementById('topicMode').value = room.settings.topicMode;
    document.getElementById('customTopicInput').hidden = room.settings.topicMode !== 'custom';
    document.getElementById('useTimer').checked = room.settings.useTimer;
    document.getElementById('timerSeconds').value = room.settings.timerSeconds;
  }
}

// Opciones del host
function sendSettings() {
  if (!currentRoom) return;
  socket.emit('updateSettings', {
    code: currentRoom.code,
    topicMode: document.getElementById('topicMode').value,
    customTopic: document.getElementById('customTopicInput').value.trim(),
    useTimer: document.getElementById('useTimer').checked,
    timerSeconds: document.getElementById('timerSeconds').value
  });
}

document.getElementById('topicMode').addEventListener('change', (e) => {
  document.getElementById('customTopicInput').hidden = e.target.value !== 'custom';
  sendSettings();
});
document.getElementById('customTopicInput').addEventListener('input', sendSettings);
document.getElementById('useTimer').addEventListener('change', sendSettings);
document.getElementById('timerSeconds').addEventListener('change', sendSettings);

document.getElementById('btnStart').addEventListener('click', () => {
  socket.emit('startGame', { code: currentRoom.code });
});

// Renderizar Juego
function renderGame(room, matched = false) {
  document.getElementById('gameTopic').textContent = room.settings.topic;
  document.getElementById('gameTurn').textContent = room.turn;
  document.getElementById('roundTimerBox').hidden = !room.settings.useTimer;

  const stage = document.getElementById('gamePlayers');
  stage.innerHTML = '';

  const revealed = room.status === 'revealed' || room.status === 'won';

  room.players.forEach(p => {
    const div = document.createElement('div');
    div.className = 'player-chip';
    const avatarHtml = p.avatar
      ? `<img src="${p.avatar}" alt="${p.name}" />`
      : p.name.charAt(0).toUpperCase();

    let wordContent = '...';
    let wordClass = 'word-card';
    if (revealed) {
      wordContent = p.word;
      wordClass += matched ? ' revealed matched' : ' revealed';
    } else if (p.ready) {
      wordContent = 'Listo ✓';
      wordClass += ' ready';
    }

    div.innerHTML = `
      <div class="player-avatar">${avatarHtml}</div>
      <strong>${p.name}</strong>
      <div class="${wordClass}">${wordContent}</div>
    `;
    stage.appendChild(div);
  });

  const me = room.players.find(p => p.id === myId);
  document.getElementById('inputArea').hidden = revealed || (me && me.ready);
  document.getElementById('waitingArea').hidden = revealed || !(me && me.ready);
  document.getElementById('revealActions').hidden = !revealed;

  if (revealed) {
    const banner = document.getElementById('resultText');
    if (room.status === 'won') {
      banner.textContent = `¡TELEPATÍA EN EL TURNO ${room.turn}! ✨`;
      banner.className = 'result-banner win';
      document.getElementById('btnRetry').hidden = true;
    } else {
      banner.textContent = 'No coincidieron... ¡intenten de nuevo!';
      banner.className = 'result-banner miss';
      document.getElementById('btnRetry').hidden = false;
    }
  }
}

// Enviar palabra
function submitMyWord() {
  const input = document.getElementById('wordInput');
  const word = input.value.trim();
  if (!word || !currentRoom) return;
  socket.emit('submitWord', { code: currentRoom.code, word });
  input.value = '';
}

document.getElementById('btnSubmitWord').addEventListener('click', submitMyWord);
document.getElementById('wordInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') submitMyWord();
});

document.getElementById('btnRetry').addEventListener('click', () => {
  socket.emit('nextAttempt', { code: currentRoom.code });
});
document.getElementById('btnBackLobby').addEventListener('click', () => {
  socket.emit('backToLobby', { code: currentRoom.code });
});

// Temporizadores
function startTotalTimer(startTime) {
  clearInterval(totalTimerInterval);
  totalTimerInterval = setInterval(() => {
    const secs = Math.floor((Date.now() - startTime) / 1000);
    const m = String(Math.floor(secs / 60)).padStart(2, '0');
    const s = String(secs % 60).padStart(2, '0');
    document.getElementById('totalTime').textContent = `${m}:${s}`;
  }, 1000);
}

function startRoundTimer(seconds) {
  clearInterval(roundTimerInterval);
  let left = seconds;
  document.getElementById('roundTimer').textContent = `${left}s`;
  roundTimerInterval = setInterval(() => {
    left--;
    document.getElementById('roundTimer').textContent = `${Math.max(0, left)}s`;
    if (left <= 0) {
      clearInterval(roundTimerInterval);
      const me = currentRoom?.players.find(p => p.id === myId);
      if (currentRoom?.status === 'playing' && me && !me.ready) {
        socket.emit('submitWord', { code: currentRoom.code, word: document.getElementById('wordInput').value.trim() || '...' });
      }
    }
  }, 1000);
}

function stopTimers() {
  clearInterval(totalTimerInterval);
  clearInterval(roundTimerInterval);
}
