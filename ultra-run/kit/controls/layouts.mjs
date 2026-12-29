// written by build.mjs from layouts.json: change that file, not this one
export default {
 "_checked_against": "14 Dec 2026 (one layout per type; gun games: A shoots and the back right button shoots), R36 Ultra rear photo (shelf of four: R1 and L1 at the outer edges under the index fingers, R2 and L2 inside them), rear photo of two R36S shells (same shelf of four), device profiles (no stick click is comfortable), 14 Dec 2026. 15 Dec 2026, TWO COMPLETE GRIPS ('think how a user holding it would use it'): classic grip D-pad + A B X Y, stick grip sticks + back buttons; every action on both. 28 Dec 2026, BY PLACE (the four face buttons go by their place): A, B, X and Y in this file are job names, A the bottom button, B the right, X the left, Y the top; never what is printed.",
 "version": 2,
 "rules": [
  "TWO COMPLETE GRIPS (15 Dec): every game is fully playable in either, and no action is reachable from only one grip.",
  "The four face buttons go by their place, never by a letter: the bottom one chooses and does the main action, the right one goes back, the left one is the second action, the top one the third. In code the four have job names: A is the bottom one, B the right, X the left, Y the top. What is printed there is different on each pad: B at the bottom and A on the right of an R36S and an R36 Ultra, a cross at the bottom of a PlayStation pad, A at the bottom of an Xbox pad.",
  "A game never types a button's letter or sign into its words. It asks the shared function, which names what is on that button of the pad in the hand: import {faceWords, drawButton} from './kit/controls/hand.mjs'; faceWords('{bottom} Jump   {right} Back') for words, drawButton(ctx, 'bottom', x, y, r) for the round button.",
  "Classic grip: the D-pad moves and the four face buttons do every action.",
  "Stick grip: the left stick moves, the right stick aims, turns or moves the camera, and the back buttons do the same actions as the face buttons: R1 (back right) = the bottom button, L1 (back left) = the right button, R2 = the left button, L2 = the top button (the lower back pair).",
  "Shooters: the bottom button and R1 shoot (14 Dec), then the same pairs: the right button and L1 jump or dodge, the left button and R2 reload or use, the top button and L2 switch weapon, aim, alt-fire or the special. Twin-stick: pushing the right stick fires, the bottom button and R1 fire too, the D-pad moves.",
  "Driving (as in BLACKLINE): classic grip D-pad left/right steers, the bottom button accelerates, the right one brakes, the left one is the e-brake, the top one the clutch (or drift), D-pad up boost, D-pad down look back. Stick grip: left stick steers, right stick up throttle and down brake or reverse, R1 e-brake, L1 clutch, R2 boost, L2 look back.",
  "So a type has at most four actions in play, one per pair. A further job is a hold on the same pair, never a button of its own.",
  "START pauses (a tap: the game gets START when it is let go). Hold START: home (held a second, the system's, in every game). The bottom button chooses and the right button goes back in every menu. SELECT is the map, the journal or another view (camera). SELECT + START (the old way home, kept for 0.3.6) and FN belong to the system too.",
  "Nothing needs a stick click (L3, R3). Where the classic grip has no right stick, the camera follows by itself.",
  "A game leaves its type's layout only in ultra-game.json layout.exceptions, with the reason.",
  "Pinball (28 Dec): left flipper L1 or the left button, right flipper R1 or the right button; plunger the bottom button or R2; the top button or L2 shows the whole table."
 ],
 "shared": {
  "move": [
   "LS",
   "DPAD"
  ],
  "look": [
   "RS"
  ],
  "pause": [
   "START"
  ],
  "info": [
   "SELECT"
  ],
  "confirm": [
   "A"
  ],
  "back": [
   "B"
  ]
 },
 "types": {
  "gun": {
   "name": "Gun games, first or third person and twin stick",
   "roles": {
    "fire": [
     "A",
     "R1"
    ],
    "jump": [
     "B",
     "L1"
    ],
    "use": [
     "X",
     "R2"
    ],
    "aim": [
     "Y",
     "L2"
    ]
   },
   "alias": {
    "fire": "shoot",
    "jump": "jump or dodge",
    "use": "reload or use",
    "aim": "switch weapon, aim, alt-fire or the special"
   },
   "required": [
    "fire"
   ],
   "look": "right stick aims; in a twin-stick game pushing it fires as well, and the bottom button and back right fire too while the D-pad moves",
   "words": {}
  },
  "drive": {
   "name": "Cars, karts, bikes and boats you race",
   "roles": {
    "gas": [
     "A",
     "RSUP"
    ],
    "brake": [
     "B",
     "RSDOWN"
    ],
    "handbrake": [
     "X",
     "R1"
    ],
    "clutch": [
     "Y",
     "L1"
    ],
    "boost": [
     "DUP",
     "R2"
    ],
    "second": [
     "DDOWN",
     "L2"
    ]
   },
   "alias": {
    "gas": "accelerate (right stick up)",
    "brake": "brake, then reverse (right stick down)",
    "handbrake": "e-brake (with the clutch)",
    "clutch": "clutch, or drift in a game without one",
    "boost": "boost or item",
    "second": "look back"
   },
   "required": [
    "gas",
    "brake"
   ],
   "look": "stick grip: left stick steers, right stick is throttle (up) and brake or reverse (down); classic grip: D-pad left and right steer",
   "words": {},
   "pairs": {
    "A": "RSUP",
    "B": "RSDOWN",
    "X": "R1",
    "Y": "L1",
    "DUP": "R2",
    "DDOWN": "L2"
   }
  },
  "flight": {
   "name": "Planes, helicopters, gliders, spacecraft and armed ships",
   "roles": {
    "main": [
     "A",
     "R1"
    ],
    "slow": [
     "B",
     "L1"
    ],
    "faster": [
     "X",
     "R2"
    ],
    "second": [
     "Y",
     "L2"
    ]
   },
   "alias": {
    "main": "shoot if armed, otherwise power",
    "slow": "air brake, ease off, or sink in a helicopter",
    "faster": "boost, or climb in a helicopter",
    "second": "second weapon or tool; hold: lock on"
   },
   "required": [
    "main"
   ],
   "look": "right stick looks around. Pull the left stick back to climb, in every flying game, birds and toys too (14 Dec); the Climb setting flips it. Helicopters and drones: the left stick moves over the ground, R2 climbs, L2 sinks, the right stick turns",
   "words": {}
  },
  "platform": {
   "name": "Platform games and runners",
   "roles": {
    "jump": [
     "A",
     "R1"
    ],
    "dodge": [
     "B",
     "L1"
    ],
    "act": [
     "X",
     "R2"
    ],
    "special": [
     "Y",
     "L2"
    ]
   },
   "alias": {
    "jump": "jump",
    "dodge": "dash, roll or slide; hold: crouch or pound",
    "act": "hit, grab or use",
    "special": "special; hold: second tool"
   },
   "required": [
    "jump"
   ],
   "look": "right stick camera",
   "words": {}
  },
  "action": {
   "name": "Melee, fighting and roguelites",
   "roles": {
    "hit": [
     "A",
     "R1"
    ],
    "dodge": [
     "B",
     "L1"
    ],
    "heavy": [
     "X",
     "R2"
    ],
    "guard": [
     "Y",
     "L2"
    ]
   },
   "alias": {
    "hit": "strike",
    "dodge": "dodge or jump",
    "heavy": "second attack; hold: throw or item",
    "guard": "guard or lock on; hold: special"
   },
   "required": [
    "hit"
   ],
   "look": "right stick camera",
   "words": {}
  },
  "adventure": {
   "name": "Adventure, story, cosy, farming and fishing (a working boat too: the left stick sails it, the bottom button is the tool)",
   "roles": {
    "act": [
     "A",
     "R1"
    ],
    "cancel": [
     "B",
     "L1"
    ],
    "second": [
     "X",
     "R2"
    ],
    "run": [
     "Y",
     "L2"
    ]
   },
   "alias": {
    "act": "use, talk, pick up",
    "cancel": "jump, or back out of what you are doing",
    "second": "second action; hold: next tool",
    "run": "run (hold)"
   },
   "required": [
    "act"
   ],
   "look": "right stick camera; on wheels the game uses the drive layout",
   "words": {}
  },
  "sport": {
   "name": "Ball and bat sports, golf",
   "roles": {
    "main": [
     "A",
     "R1"
    ],
    "cancel": [
     "B",
     "L1"
    ],
    "pass": [
     "X",
     "R2"
    ],
    "run": [
     "Y",
     "L2"
    ]
   },
   "alias": {
    "main": "kick, shoot, hit or swing; hold: lob or special",
    "cancel": "tackle, dodge or another shot",
    "pass": "pass, slice or second shot; hold: shot style or club",
    "run": "sprint (hold); tap: switch player"
   },
   "required": [
    "main"
   ],
   "look": "right stick aims or moves the camera",
   "words": {}
  },
  "stunt": {
   "name": "Skate, BMX, surf and RC stunts on foot power",
   "roles": {
    "jump": [
     "A",
     "R1"
    ],
    "grind": [
     "B",
     "L1"
    ],
    "trick1": [
     "X",
     "R2"
    ],
    "trick2": [
     "Y",
     "L2"
    ]
   },
   "alias": {
    "jump": "ollie, hop or pump",
    "grind": "manual or grind; hold: brake",
    "trick1": "flip (spin with the stick in the air)",
    "trick2": "grab"
   },
   "required": [
    "jump"
   ],
   "look": "right stick camera",
   "words": {}
  },
  "pinball": {
   "name": "Pinball",
   "roles": {
    "left": [
     "L1",
     "X"
    ],
    "right": [
     "R1",
     "B"
    ],
    "plunger": [
     "A",
     "R2"
    ],
    "view": [
     "Y",
     "L2"
    ],
    "nudge": [
     "LS"
    ]
   },
   "alias": {
    "right": "right flipper",
    "left": "left flipper",
    "plunger": "hold and let go",
    "view": "whole table",
    "nudge": "push the table"
   },
   "required": [
    "right",
    "left"
   ],
   "look": "fixed table"
  },
  "puzzle": {
   "name": "Puzzle, tactics, builders and menus",
   "roles": {
    "place": [
     "A",
     "R1"
    ],
    "undo": [
     "B",
     "L1"
    ],
    "second": [
     "X",
     "R2"
    ],
    "inspect": [
     "Y",
     "L2"
    ]
   },
   "alias": {
    "place": "pick, place or turn right",
    "undo": "undo, back or turn left",
    "second": "hold piece or second action; next and last piece on hold",
    "inspect": "look closer or hard drop; hold: zoom"
   },
   "required": [
    "place"
   ],
   "look": "right stick moves the camera where there is one",
   "words": {}
  },
  "kids": {
   "name": "Toddler games",
   "roles": {
    "go": [
     "A",
     "B",
     "X",
     "Y",
     "R1",
     "L1",
     "R2",
     "L2"
    ]
   },
   "alias": {
    "go": "the one thing"
   },
   "required": [
    "go"
   ],
   "look": "no camera to manage"
  },
  "roll": {
   "name": "Rolling balls and tilting floors",
   "roles": {
    "act": [
     "A",
     "R1"
    ],
    "brake": [
     "B",
     "L1"
    ],
    "restart": [
     "X",
     "R2"
    ],
    "view": [
     "Y",
     "L2"
    ]
   },
   "alias": {
    "act": "jump, boost or start",
    "brake": "slow down",
    "restart": "last checkpoint",
    "view": "whole board"
   },
   "required": [],
   "look": "right stick camera",
   "words": {}
  }
 },
 "feel": {
  "deadzone": 0.12,
  "full": 0.9,
  "menuTilt": 0.55,
  "move": {
   "curve": 1
  },
  "steer": {
   "expo": 0.3,
   "digitalRise": 0.16,
   "digitalFall": 0.1
  },
  "look": {
   "curve": 1.6,
   "yaw": 200,
   "pitch": 120,
   "aimScale": 0.45,
   "rampAfter": 0.25,
   "rampTo": 1.45,
   "rampTime": 0.5,
   "smooth": 0.035
  },
  "buffer": 0.12,
  "coyote": 0.1,
  "hold": 0.37,
  "assist": {
   "cone": 5,
   "slow": 0.55,
   "pull": 0.25
  }
 },
 "own_scheme": {
  "blackline": "BLACKLINE keeps its own proven scheme (14 Dec 2026); its handling file and pad are protected",
  "blackline-public": "BLACKLINE keeps its own proven scheme (14 Dec 2026); its handling file and pad are protected",
  "blackline-online": "BLACKLINE keeps its own proven scheme (14 Dec 2026); its handling file and pad are protected"
 }
};
