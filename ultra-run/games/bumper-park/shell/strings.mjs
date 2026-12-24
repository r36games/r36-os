// Checked-against: ultra-shell.mjs (its words were inline English before 12 Dec) and UX-STANDARD.md (the word list).
// EVERY WORD THE SHELL SHOWS, in one table, ready for translation: add a language as a new key with the same ids.
// Rules (UX-STANDARD.md): plain words, no gamer words (no "lobby", "host", "server", "matchmaking", "session"), one or two
// words on a tile, one short line anywhere else, no paragraphs.
export const STRINGS = {
  en: {
    play: 'Play', playFriends: 'Play with friends', join: 'Join a game', startFriends: 'Start a game for friends',
    settings: 'Settings', quit: 'Quit', resume: 'Keep playing', back: 'Back', choose: 'Choose', pause: 'Pause',
    startAgain: 'Start again', sure: 'Sure?', yes: 'Yes', no: 'No', controls: 'Buttons', credits: 'Made by',
    music: 'Music', effects: 'Sounds', ambience: 'Background', bigText: 'Big text', consoleSettings: 'Console',
    done: 'Done', saved: 'Saved', noSave: 'Cannot save here',
    friendsNow: 'Friends playing now', noFriendsNow: 'No friends playing now', addFriend: 'Add a friend',
    yourCode: 'Your code', theirCode: 'Their code', share: 'Share', go: 'Go', start: 'Start',
    waitingFor: 'Waiting for friends', joined: 'is here', anyone: 'Anyone can join', friendsOnly: 'Friends only',
    pickFour: 'Pick 4 pictures', sayIt: 'Say it', orNumber: 'or the number',
    askGrownUp: 'A grown-up will say yes', friendAdded: 'Friend added', notFriend: 'Only friends can join',
    friendPlaying: n => n + ' is playing', playWith: n => 'Play with ' + n, leaveGame: 'Leave game',
    badCode: 'That code did not work', gameOf: n => n + "'s game",
    noGame: 'No game with that code', full: 'That game is full', update: 'Needs an update', offline: 'No internet',
    signIn: 'Ask a grown-up to sign in', connecting: 'Joining', starting: 'Starting', left: 'left',
    // Connect (the device finds and joins a home server, hub or cloud core; names shown are the servers' own)
    connect: 'Connect', lookAgain: 'Look again', looking: 'Looking', nothingFound: 'Nothing found', found: 'Found',
    samePictures: 'Same pictures there?', pressThere: 'Press Connect on the server', whoPlays: 'Who is playing?',
    stepReach: 'Connecting', stepPair: 'Pairing', stepUpdates: 'Checking for updates', stepSaves: 'Syncing saves', stepGames: 'Downloading games',
    of: 'of', timeLeft: 'left', allSet: 'All set', cantReach: "Can't reach it", isItOn: 'Is it on?', tryAgain: 'Try again',
    statusOnline: 'Connected', statusOffline: 'Offline', statusSyncing: 'Syncing', forget: 'Forget', home: 'Home server', hub: 'Hub', core: 'Online',
    familyCode: 'Family code', passphrase: 'Passphrase', min: 'min', sec: 's',
  },
};
let lang = 'en';
export const setLanguage = l => { if (STRINGS[l]) lang = l; };
/** t('playFriends') -> the word in the player's language (English when a word is missing) */
export const t = (id, ...a) => { const v = (STRINGS[lang] && STRINGS[lang][id]) || STRINGS.en[id] || id; return typeof v === 'function' ? v(...a) : v; };
