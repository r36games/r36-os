// Checked-against: ultra-shell.mjs (its words were inline English before 12 Dec) and UX-STANDARD.md (the word list).
// EVERY WORD THE SHELL SHOWS, in one table, ready for translation: add a language as a new key with the same ids.
// Rules (UX-STANDARD.md): plain words, no gamer words (no "lobby", "host", "server", "matchmaking", "session"), one or two
// words on a tile, one short line anywhere else, no paragraphs.
import {WORDS} from './words.mjs'; import {faceWords} from './hand.mjs';
export const STRINGS = {
  en: {
    place_games: 'My games', place_find: 'Find games', place_movies: 'Movies', place_music: 'Music', place_photos: 'Photos', place_builder: 'Builder', place_assets: 'Assets', place_friends: 'Friends', place_devices: 'My devices', place_account: 'Account', place_settings: 'Settings', more: 'More',   // (one-look.mjs: the places every R36 screen has)
    loading: 'Loading', loadCars: 'Loading cars', loadTrack: 'Building track', loadGraphics: 'Preparing graphics',   // the load card's stage words (ultra-load.mjs)
    rpPlay: 'Play', rpPause: 'Pause', rpSlow: 'Slow', rpEnd: 'End', rpBack: '-5 s', rpOn: '+5 s', replays: 'Replays', camBehind: 'Behind', camOn: 'On car', camTrack: 'Trackside', camAbove: 'Above', lastRun: 'Last run', saveReplay: 'Save replay', replaySaved: 'Replay saved', watch: 'Watch', delete: 'Delete', star: 'Star', unstar: 'Take the star off', noReplays: 'Your last run will be here', saveVideo: 'Save video', saveMovie: 'Save to Movies', videoSaved: 'Video saved', videoReady: 'Your video is ready', videoNot: 'The video could not be made', rpFilm: 'Making your video', rpCancel: 'Cancel', replayGone: 'This replay cannot be opened', replayNoRoom: 'There is no room to save it',   // (replay-screen.mjs and the Replays place)
    play: 'Play', playFriends: 'Play with friends', join: 'Join a game', startFriends: 'Start a game for friends',
    settings: 'Settings', quit: 'Quit', resume: 'Resume', back: 'Back', choose: 'Choose', pause: 'Paused', updateReady: 'Update ready',
    startAgain: 'Restart', newOver: 'Start a new game', newOverAsk: 'Start a new game?', newOverGone: 'Your saved game will be deleted.', motion: 'Camera shake and flashes', motionSub: 'Off: the picture stays still, flashes are gentler', on: 'On', off: 'Off', easy: 'Easy', sure: 'Sure?', leaveRun: 'Leave this run?', yes: 'Yes', no: 'No', controls: 'Buttons', credits: 'Made by',
    music: 'Music', effects: 'Sounds', ambience: 'Background', bigText: 'Big text', consoleSettings: 'Console',
    done: 'Done', saved: 'Saved', noSave: 'Cannot save here', awards: 'Awards', fullGame: 'Get the full game',
    friendsNow: 'Friends playing now', noFriendsNow: 'No friends playing now', addFriend: 'Add a friend',
    yourCode: 'Your code', theirCode: 'Their code', share: 'Share', go: 'Go', start: 'Start',
    waitingFor: 'Waiting for friends', joined: 'is here', anyone: 'Anyone can join', friendsOnly: 'Friends only',
    pickFour: 'Pick 4 pictures', sayIt: 'Say it', orNumber: 'or the number',
    asked: 'Friend request sent', friendAdded: 'Friend added', notFriend: 'Only friends can join',
    friendPlaying: '{n} is playing', playWith: 'Play with {n}', leaveGame: 'Leave game',
    badCode: 'That code did not work', gameOf: "{n}'s game",
    playOnline: 'Play online now', driverOn: '1 driver online now', driversOn: n => n + ' drivers online now', openDoor: 'Online is open to everyone, any time', busy: 'Every track is full. Try again soon', rest: 'Take a break and try again later', sendLink: 'Send a link', drive: 'Drive', haveCode: 'Enter a code', linkSub: 'They tap it and join you', linkCopied: 'Link copied: paste it in a message', invite: 'Invite friends', roomOver: 'That game has finished',
    noGame: 'No game with that code', full: 'That game is full', update: 'Needs an update', offline: 'No internet', onlineOff: 'Online play is off', turnOnline: 'Turn it on in Settings, Network', noServer: "Can't reach the game server",
    nearbyGames: 'Games on this Wi-Fi', localPlay: 'Local (no internet)', multiplayer: 'Multiplayer', online: 'Online', hostGame: 'Host a game', joinGame: 'Join a game', localWait: 'Local game: waiting for players', nearbyPick: 'Pick the room on the console', noNearby: 'No game yet: on the console, Multiplayer, Local, Host a game', ready: 'Ready', notReady: 'Not ready',
    playNow: 'Play now', startGame: 'Start a game', emote_wave: 'Wave', emote_thumbs: 'Nice', emote_laugh: 'Ha ha', emote_wow: 'Wow', emote_gg: 'Good game', emote_sorry: 'Sorry', emote_heart: 'Love it', emote_fire: 'On fire',
    // the servers place (net/servers.mjs, 25 Dec 2026)
    mainMenu: 'Main menu', player: 'Player', childPlayer: 'Child', nameOnline: 'Name others see', nameOnlineSub: 'What others see. Press to change.', onConsole: 'On this console', onlineHere: 'Playing online', onlineHereSub: 'Open in this browser. Press to close it.', leaveRun: 'This run ends here.', familyOnline: 'Your family has playing online closed', svHost: 'Host a server', svOpen: 'Open to everyone', svOf: '{n}’s server', svAsking: 'Checking who is here', svEmpty: 'Nobody here yet', svSecond: 'The first one is full. This opens another.', svJoin: 'Join', svJoining: 'Joining {n}', svHosting: 'Starting your server', svClosed: 'That server has closed', svFull: 'That server is full', svKid: 'You can join friends who are playing now', svNoFriends: 'No friends are playing now', svFriend: 'A friend is playing here', svLost: 'The connection dropped. Joining again', svBack: 'Back on {n}', svAway: 'You were away, so your place was given up', svWho: 'Who is here', svLeave: 'Leave online', svBackTo: 'Back to {n}', svHide: 'Hide', svHideSub: 'You will not see them again', svHidden: '{n} is hidden',
    signIn: 'Sign in to play with friends', kidOnline: 'Online play is off in Kids mode', connecting: 'Joining', starting: 'Starting', left: 'left',
    // Connect (the device finds and joins a home server, hub or cloud core; names shown are the servers' own)
    connect: 'Connect', lookAgain: 'Retry', looking: 'Looking', nothingFound: 'Nothing found', found: 'Found',
    samePictures: 'Same pictures there?', pressThere: 'Press Connect on the server',
    stepReach: 'Connecting', stepPair: 'Pairing', stepUpdates: 'Checking for updates', stepSaves: 'Syncing saves', stepGames: 'Downloading games',
    of: 'of', timeLeft: 'left', allSet: 'All set', noStart: 'This game could not start', cantReach: "Can't reach it", isItOn: 'Is it on?', tryAgain: 'Retry',
    statusOnline: 'Connected', statusOffline: 'Offline', statusSyncing: 'Syncing', forget: 'Forget', home: 'Your computer', hub: 'Hub', core: 'Online',
    familyCode: 'Family code', passphrase: 'Passphrase', min: 'min', sec: 's',
  },
  // Latin American Spanish (es-419; the console's 'es-419' reaches it by its first two letters). Same ids as en; a missing word shows in English.
  es: {
    place_games: 'Mis juegos', place_find: 'Buscar', place_movies: 'Películas', place_music: 'Música', place_photos: 'Fotos', place_builder: 'Creador', place_assets: 'Recursos', place_friends: 'Amigos', place_devices: 'Mis equipos', place_account: 'Cuenta', place_settings: 'Ajustes', more: 'Más',
    loading: 'Cargando', loadCars: 'Cargando coches', loadTrack: 'Construyendo la pista', loadGraphics: 'Preparando gráficos',
    rpPlay: 'Seguir', rpPause: 'Pausa', rpSlow: 'Lento', rpEnd: 'Salir', rpBack: '-5 s', rpOn: '+5 s', replays: 'Repeticiones', camBehind: 'Detrás', camOn: 'En el coche', camTrack: 'Pista', camAbove: 'Desde arriba', lastRun: 'Última carrera', saveReplay: 'Guardar repetición', replaySaved: 'Repetición guardada', watch: 'Ver', delete: 'Borrar', star: 'Destacar', unstar: 'Quitar destacada', noReplays: 'Aquí estará tu última carrera', saveVideo: 'Guardar vídeo', saveMovie: 'Guardar en Películas', videoSaved: 'Vídeo guardado', videoReady: 'Tu vídeo está listo', videoNot: 'No se pudo crear el vídeo', rpFilm: 'Creando tu vídeo', rpCancel: 'Cancelar', replayGone: 'No se puede abrir esta repetición', replayNoRoom: 'No hay espacio para guardarla',   // (replay-screen.mjs and the Replays place)
    play: 'Jugar', playFriends: 'Jugar con amigos', join: 'Unirse a un juego', startFriends: 'Crear un juego para amigos',
    settings: 'Ajustes', quit: 'Salir', resume: 'Seguir', back: 'Atrás', choose: 'Elegir', pause: 'Pausa', updateReady: 'Actualización lista',
    startAgain: 'Reiniciar', newOver: 'Empezar una partida nueva', newOverAsk: '¿Empezar una partida nueva?', newOverGone: 'Se borrará tu partida guardada.', motion: 'Sacudidas y destellos', motionSub: 'No: la imagen no se sacude y los destellos son más suaves', on: 'Sí', off: 'No', easy: 'Fácil', sure:'¿Seguro?', leaveRun: '¿Salir de esta partida?', yes: 'Sí', no: 'No', controls: 'Botones', credits: 'Hecho por',
    music: 'Música', effects: 'Sonidos', ambience: 'Fondo', bigText: 'Texto grande', consoleSettings: 'Consola',
    done: 'Listo', saved: 'Guardado', noSave: 'No se puede guardar aquí', awards: 'Premios', fullGame: 'Consigue el juego completo',
    friendsNow: 'Amigos jugando ahora', noFriendsNow: 'Ningún amigo jugando ahora', addFriend: 'Agregar un amigo',
    yourCode: 'Tu código', theirCode: 'Su código', share: 'Compartir', go: 'Ir', start: 'Empezar',
    waitingFor: 'Esperando a tus amigos', joined: 'llegó', anyone: 'Cualquiera puede unirse', friendsOnly: 'Solo amigos',
    pickFour: 'Elige 4 imágenes', sayIt: 'Dilo', orNumber: 'o el número',
    asked: 'Solicitud de amistad enviada', friendAdded: 'Amigo agregado', notFriend: 'Solo pueden unirse amigos',
    friendPlaying: n => n + ' está jugando', playWith: n => 'Jugar con ' + n, leaveGame: 'Salir del juego',
    badCode: 'Ese código no funcionó', gameOf: n => 'Juego de ' + n,
    playOnline: 'Jugar en línea ahora', driverOn: '1 piloto en línea ahora', driversOn: n => n + ' pilotos en línea ahora', openDoor: 'En línea está abierto para todos, siempre', busy: 'Todas las pistas están llenas. Intenta pronto', rest: 'Toma un descanso e intenta más tarde', sendLink: 'Enviar un enlace', drive: 'Manejar', haveCode: 'Escribir un código', linkSub: 'Lo tocan y se unen a ti', linkCopied: 'Enlace copiado: pégalo en un mensaje', invite: 'Invitar amigos', roomOver: 'Ese juego ya terminó',
    noGame: 'No hay un juego con ese código', full: 'Ese juego está lleno', update: 'Necesita una actualización', offline: 'Sin internet', onlineOff: 'El juego en línea está apagado', turnOnline: 'Actívalo en Ajustes, Red', noServer: 'No se puede llegar al servidor del juego',
    nearbyGames: 'Juegos en este Wi-Fi', localPlay: 'Local (sin internet)', multiplayer: 'Multijugador', online: 'En línea', hostGame: 'Crear un juego', joinGame: 'Unirse a un juego', localWait: 'Juego local: esperando jugadores', nearbyPick: 'Elige la sala en la consola', noNearby: 'Aún no hay sala: crea una en la consola en Jugar juntos', ready: 'Listo', notReady: 'No listo',
    playNow: 'Jugar ahora', startGame: 'Empezar un juego', emote_wave: 'Hola', emote_thumbs: 'Bien', emote_laugh: 'Ja ja', emote_wow: 'Guau', emote_gg: 'Buen juego', emote_sorry: 'Perdón', emote_heart: 'Me encanta', emote_fire: 'Imparable',
    mainMenu: 'Menú principal', player: 'Jugador', childPlayer: 'Menor', nameOnline: 'Nombre que ven otros', nameOnlineSub: 'Así te ven. Pulsa para otro.', onConsole: 'En esta consola', onlineHere: 'Jugar en línea', onlineHereSub: 'Abierto en este navegador. Pulsa para cerrarlo.', leaveRun: 'Esta partida termina aquí.', familyOnline: 'Tu familia tiene cerrado el juego en línea', svHost: 'Crear servidor', svOpen: 'Abierto para todos', svOf: 'Servidor de {n}', svAsking: 'Mirando quién hay', svEmpty: 'Todavía no hay nadie', svSecond: 'El primero está lleno. Este abre otro.', svJoin: 'Entrar', svJoining: 'Entrando en {n}', svHosting: 'Creando tu servidor', svClosed: 'Ese servidor se ha cerrado', svFull: 'Ese servidor está lleno', svKid: 'Puedes unirte a amigos que están jugando', svNoFriends: 'Ningún amigo está jugando ahora', svFriend: 'Aquí juega un amigo', svLost: 'Se cortó la conexión. Entrando de nuevo', svBack: 'De vuelta en {n}', svAway: 'Estuviste fuera y tu lugar quedó libre', svWho: 'Quién está aquí', svLeave: 'Salir de en línea', svBackTo: 'Volver a {n}', svHide: 'Ocultar', svHideSub: 'No volverás a verlo', svHidden: '{n} está oculto',
    signIn: 'Inicia sesión para jugar con amigos', kidOnline: 'El juego en línea está apagado en el modo niños', connecting: 'Uniéndose', starting: 'Empezando', left: 'salió',
    connect: 'Conectar', lookAgain: 'Reintentar', looking: 'Buscando', nothingFound: 'No se encontró nada', found: 'Encontrado',
    samePictures: '¿Las mismas imágenes allá?', pressThere: 'Presiona Conectar en el servidor',
    stepReach: 'Conectando', stepPair: 'Emparejando', stepUpdates: 'Buscando actualizaciones', stepSaves: 'Sincronizando partidas', stepGames: 'Descargando juegos',
    of: 'de', timeLeft: 'restante', allSet: 'Todo listo', noStart: 'Este juego no pudo empezar', cantReach: 'No se puede conectar', isItOn: '¿Está encendido?', tryAgain: 'Intentar de nuevo',
    statusOnline: 'Conectado', statusOffline: 'Sin conexión', statusSyncing: 'Sincronizando', forget: 'Olvidar', home: 'Tu computadora', hub: 'Centro', core: 'En línea',
    familyCode: 'Código familiar', passphrase: 'Frase clave', min: 'min', sec: 's',
  },
};
// 15 Dec 2026 (s6-i18n): the one word layer for the whole OS. The tables live one file per language in ultra-run/lang/ (en.mjs,
// es.mjs: flat id -> string, {name} for a value put in); lang/index.mjs hands them to useLanguages() at start. The language in
// use is kept on globalThis, so every program in the runtime (home, Settings, Store, overlay) changes at once. A copy of this
// file inside a game folder has no tables handed to it and keeps the English above.
const L = () => globalThis.__ultraLang || (globalThis.__ultraLang = {lang: 'en', tables: {en: {...WORDS.en, ...STRINGS.en}, es: {...WORDS.es, ...STRINGS.es}}, fns: []});   // (a web page has both; the console's own files are laid over them)
export const useLanguages = tables => { const g = L(), out = {...g.tables}; for (const k in tables) out[k] = {...(out[k] || {}), ...tables[k]}; g.tables = out; };
export const setLanguage = l => { const g = L(); if (!g.tables[l] || g.lang === l) return false; g.lang = l; for (const f of g.fns) try { f(l); } catch {} return true; };
export const language = () => L().lang;
export const onLanguage = f => { L().fns.push(f); };
const fill = (v, a) => { if (typeof v === 'function') return v(...a); if (!a.length) return v; const o = a[0] !== null && typeof a[0] === 'object' ? a[0] : {n: a[0]};
  return String(v).replace(/\{(\w+)\}/g, (m, k) => k in o ? o[k] : m); };
/** t('playFriends'), t('store.removed', {name}) -> the words in the player's language (English when a word is missing) */
export const t = (id, ...a) => { const g = L(), v = (g.tables[g.lang] && g.tables[g.lang][id]) ?? (g.tables.en && g.tables.en[id]) ?? STRINGS.en[id] ?? id, s = fill(v, a); return typeof s === 'string' && s.includes('{') ? faceWords(s) : s; };   // ({bottom} {right} {left} {top}: what is on that button of the pad in the hand, hand.mjs)
globalThis.ultraT = t;
globalThis.ultraOnLanguage = onLanguage;
