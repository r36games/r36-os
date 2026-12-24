// Checked-against: ultra-shell.mjs (its words were inline English before 12 Dec) and UX-STANDARD.md (the word list).
// EVERY WORD THE SHELL SHOWS, in one table, ready for translation: add a language as a new key with the same ids.
// Rules (UX-STANDARD.md): plain words, no gamer words (no "lobby", "host", "server", "matchmaking", "session"), one or two
// words on a tile, one short line anywhere else, no paragraphs.
import {WORDS} from './words.mjs';
export const STRINGS = {
  en: {
    place_games: 'Games', place_movies: 'Movies', place_music: 'Music', place_photos: 'Photos', place_builder: 'Builder', place_assets: 'Assets', place_friends: 'Friends', place_devices: 'My devices', place_account: 'Account', place_settings: 'Settings', more: 'More',   // (one-look.mjs: the places every R36 screen has)
    loading: 'Loading', loadCars: 'Loading cars', loadTrack: 'Building track', loadGraphics: 'Preparing graphics',   // the load card's stage words (ultra-load.mjs)
    play: 'Play', playFriends: 'Play with friends', join: 'Join a game', startFriends: 'Start a game for friends',
    kidLocked: 'Not in kid mode', kidLockedSub: 'This game is rated for older players',
    settings: 'Settings', quit: 'Quit', resume: 'Keep playing', back: 'Back', choose: 'Choose', pause: 'Pause', updateReady: 'Update ready',
    startAgain: 'Start again', sure: 'Sure?', yes: 'Yes', no: 'No', controls: 'Buttons', credits: 'Made by',
    music: 'Music', effects: 'Sounds', ambience: 'Background', bigText: 'Big text', consoleSettings: 'Console',
    done: 'Done', saved: 'Saved', noSave: 'Cannot save here', awards: 'Awards', fullGame: 'Get the full game',
    friendsNow: 'Friends playing now', noFriendsNow: 'No friends playing now', addFriend: 'Add a friend',
    yourCode: 'Your code', theirCode: 'Their code', share: 'Share', go: 'Go', start: 'Start',
    waitingFor: 'Waiting for friends', joined: 'is here', anyone: 'Anyone can join', friendsOnly: 'Friends only',
    pickFour: 'Pick 4 pictures', sayIt: 'Say it', orNumber: 'or the number',
    askGrownUp: 'A grown-up will say yes', friendAdded: 'Friend added', notFriend: 'Only friends can join',
    friendPlaying: '{n} is playing', playWith: 'Play with {n}', leaveGame: 'Leave game',
    badCode: 'That code did not work', gameOf: "{n}'s game",
    playOnline: 'Play online now', driverOn: '1 driver online now', driversOn: n => n + ' drivers online now', openDoor: 'Online is open to everyone, any time', busy: 'Every track is full. Try again soon', rest: 'Take a break and try again later', sendLink: 'Send a link', drive: 'Drive', haveCode: 'Enter a code', linkSub: 'They tap it and join you', linkCopied: 'Link copied: paste it in a message', invite: 'Invite friends', roomOver: 'That game has finished',
    noGame: 'No game with that code', full: 'That game is full', update: 'Needs an update', offline: 'No internet', onlineOff: 'Online play is off', turnOnline: 'Turn it on in Settings, Network', noServer: "Can't reach the game server",
    nearbyGames: 'Games on this Wi-Fi', localPlay: 'Local (no internet)', multiplayer: 'Multiplayer', online: 'Online', hostGame: 'Host a game', joinGame: 'Join a game', localWait: 'Local game: waiting for players', nearbyPick: 'Pick the room on the console', noNearby: 'No game yet: on the console, Multiplayer, Local, Host a game', ready: 'Ready', notReady: 'Not ready',
    playNow: 'Play now', startGame: 'Start a game', emote_wave: 'Wave', emote_thumbs: 'Nice', emote_laugh: 'Ha ha', emote_wow: 'Wow', emote_gg: 'Good game', emote_sorry: 'Sorry', emote_heart: 'Love it', emote_fire: 'On fire',
    signIn: 'Ask a grown-up to sign in', connecting: 'Joining', starting: 'Starting', left: 'left',
    // Connect (the device finds and joins a home server, hub or cloud core; names shown are the servers' own)
    connect: 'Connect', lookAgain: 'Retry', looking: 'Looking', nothingFound: 'Nothing found', found: 'Found',
    samePictures: 'Same pictures there?', pressThere: 'Press Connect on the server', whoPlays: 'Who is playing?',
    stepReach: 'Connecting', stepPair: 'Pairing', stepUpdates: 'Checking for updates', stepSaves: 'Syncing saves', stepGames: 'Downloading games',
    of: 'of', timeLeft: 'left', allSet: 'All set', cantReach: "Can't reach it", isItOn: 'Is it on?', tryAgain: 'Retry',
    statusOnline: 'Connected', statusOffline: 'Offline', statusSyncing: 'Syncing', forget: 'Forget', home: 'Your computer', hub: 'Hub', core: 'Online',
    familyCode: 'Family code', passphrase: 'Passphrase', min: 'min', sec: 's',
  },
  // Latin American Spanish (es-419; the console's 'es-419' reaches it by its first two letters). Same ids as en; a missing word shows in English.
  es: {
    place_games: 'Juegos', place_movies: 'Películas', place_music: 'Música', place_photos: 'Fotos', place_builder: 'Creador', place_assets: 'Recursos', place_friends: 'Amigos', place_devices: 'Mis equipos', place_account: 'Cuenta', place_settings: 'Ajustes', more: 'Más',
    loading: 'Cargando', loadCars: 'Cargando coches', loadTrack: 'Construyendo la pista', loadGraphics: 'Preparando gráficos',
    play: 'Jugar', playFriends: 'Jugar con amigos', join: 'Unirse a un juego', startFriends: 'Crear un juego para amigos',
    kidLocked: 'No en modo niños', kidLockedSub: 'Este juego es para jugadores mayores',
    settings: 'Ajustes', quit: 'Salir', resume: 'Seguir jugando', back: 'Atrás', choose: 'Elegir', pause: 'Pausa', updateReady: 'Actualización lista',
    startAgain: 'Empezar de nuevo', sure: '¿Seguro?', yes: 'Sí', no: 'No', controls: 'Botones', credits: 'Hecho por',
    music: 'Música', effects: 'Sonidos', ambience: 'Fondo', bigText: 'Texto grande', consoleSettings: 'Consola',
    done: 'Listo', saved: 'Guardado', noSave: 'No se puede guardar aquí', awards: 'Premios', fullGame: 'Consigue el juego completo',
    friendsNow: 'Amigos jugando ahora', noFriendsNow: 'Ningún amigo jugando ahora', addFriend: 'Agregar un amigo',
    yourCode: 'Tu código', theirCode: 'Su código', share: 'Compartir', go: 'Ir', start: 'Empezar',
    waitingFor: 'Esperando a tus amigos', joined: 'llegó', anyone: 'Cualquiera puede unirse', friendsOnly: 'Solo amigos',
    pickFour: 'Elige 4 imágenes', sayIt: 'Dilo', orNumber: 'o el número',
    askGrownUp: 'Un adulto dirá que sí', friendAdded: 'Amigo agregado', notFriend: 'Solo pueden unirse amigos',
    friendPlaying: n => n + ' está jugando', playWith: n => 'Jugar con ' + n, leaveGame: 'Salir del juego',
    badCode: 'Ese código no funcionó', gameOf: n => 'Juego de ' + n,
    playOnline: 'Jugar en línea ahora', driverOn: '1 piloto en línea ahora', driversOn: n => n + ' pilotos en línea ahora', openDoor: 'En línea está abierto para todos, siempre', busy: 'Todas las pistas están llenas. Intenta pronto', rest: 'Toma un descanso e intenta más tarde', sendLink: 'Enviar un enlace', drive: 'Manejar', haveCode: 'Escribir un código', linkSub: 'Lo tocan y se unen a ti', linkCopied: 'Enlace copiado: pégalo en un mensaje', invite: 'Invitar amigos', roomOver: 'Ese juego ya terminó',
    noGame: 'No hay un juego con ese código', full: 'Ese juego está lleno', update: 'Necesita una actualización', offline: 'Sin internet', onlineOff: 'El juego en línea está apagado', turnOnline: 'Actívalo en Ajustes, Red', noServer: 'No se puede llegar al servidor del juego',
    nearbyGames: 'Juegos en este Wi-Fi', localPlay: 'Local (sin internet)', multiplayer: 'Multijugador', online: 'En línea', hostGame: 'Crear un juego', joinGame: 'Unirse a un juego', localWait: 'Juego local: esperando jugadores', nearbyPick: 'Elige la sala en la consola', noNearby: 'Aún no hay sala: crea una en la consola en Jugar juntos', ready: 'Listo', notReady: 'No listo',
    playNow: 'Jugar ahora', startGame: 'Empezar un juego', emote_wave: 'Hola', emote_thumbs: 'Bien', emote_laugh: 'Ja ja', emote_wow: 'Guau', emote_gg: 'Buen juego', emote_sorry: 'Perdón', emote_heart: 'Me encanta', emote_fire: 'Imparable',
    signIn: 'Pide a un adulto que inicie sesión', connecting: 'Uniéndose', starting: 'Empezando', left: 'salió',
    connect: 'Conectar', lookAgain: 'Reintentar', looking: 'Buscando', nothingFound: 'No se encontró nada', found: 'Encontrado',
    samePictures: '¿Las mismas imágenes allá?', pressThere: 'Presiona Conectar en el servidor', whoPlays: '¿Quién juega?',
    stepReach: 'Conectando', stepPair: 'Emparejando', stepUpdates: 'Buscando actualizaciones', stepSaves: 'Sincronizando partidas', stepGames: 'Descargando juegos',
    of: 'de', timeLeft: 'restante', allSet: 'Todo listo', cantReach: 'No se puede conectar', isItOn: '¿Está encendido?', tryAgain: 'Intentar de nuevo',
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
export const t = (id, ...a) => { const g = L(), v = (g.tables[g.lang] && g.tables[g.lang][id]) ?? (g.tables.en && g.tables.en[id]) ?? STRINGS.en[id] ?? id; return fill(v, a); };
globalThis.ultraT = t;
globalThis.ultraOnLanguage = onLanguage;
