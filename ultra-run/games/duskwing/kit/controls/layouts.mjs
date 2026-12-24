// written by build.mjs from layouts.json: change that file, not this one
export default {
 "version": 1,
 "rules": [
  "R1 does what A does in play, in every type but puzzle (there L1 and R1 step through pieces), so the thumb can stay on the right stick.",
  "Left stick moves or steers. Right stick looks or turns. Neither is ever swapped.",
  "The D-pad does what the left stick does, unless the stick is needed at the same time; then it is quick picks.",
  "START pauses. A confirms and B goes back in every menu. SELECT is the map, the journal or another view. SELECT + START and FN belong to the system.",
  "L1 and R1 are the main back buttons. L2 and R2 sit inside them and hold second jobs only.",
  "Nothing needs a stick click (L3, R3) and nothing needs two back buttons held on the same side.",
  "A game leaves its type's layout only in ultra-game.json layout.exceptions, with the reason."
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
    "aim": [
     "L1"
    ],
    "jump": [
     "B"
    ],
    "use": [
     "X"
    ],
    "swap": [
     "Y"
    ],
    "throw": [
     "R2"
    ],
    "crouch": [
     "L2"
    ]
   },
   "alias": {
    "fire": "shoot",
    "use": "reload or use",
    "jump": "jump, or dodge where nobody jumps",
    "crouch": "crouch, sprint or dash",
    "swap": "swap weapon"
   },
   "required": [
    "fire"
   ],
   "look": "right stick turns; in a twin-stick game it aims, and pushing it fires as well"
  },
  "drive": {
   "name": "Cars, karts, bikes and boats you race",
   "roles": {
    "gas": [
     "A",
     "R1"
    ],
    "brake": [
     "B",
     "L1"
    ],
    "handbrake": [
     "X"
    ],
    "camera": [
     "Y"
    ],
    "boost": [
     "R2"
    ],
    "second": [
     "L2"
    ]
   },
   "alias": {
    "brake": "brake, then reverse",
    "handbrake": "handbrake, drift or hop",
    "boost": "boost, item or jump; shift up with manual gears",
    "second": "look back, or get out; shift down with manual gears"
   },
   "required": [
    "gas",
    "brake"
   ],
   "look": "right stick looks around, springs back"
  },
  "flight": {
   "name": "Planes, helicopters, gliders, spacecraft and armed ships",
   "roles": {
    "main": [
     "A",
     "R1"
    ],
    "slow": [
     "B"
    ],
    "lock": [
     "L1"
    ],
    "second": [
     "X"
    ],
    "roll": [
     "Y"
    ],
    "faster": [
     "R2"
    ],
    "slower": [
     "L2"
    ]
   },
   "alias": {
    "main": "shoot if armed, otherwise power",
    "slow": "air brake",
    "lock": "aim or lock",
    "second": "second weapon or tool",
    "roll": "roll or trick",
    "faster": "boost, or climb in a helicopter",
    "slower": "ease off, or sink in a helicopter"
   },
   "required": [
    "main"
   ],
   "look": "right stick looks around. Pull the left stick back to climb, in every flying game, birds and toys too; the Climb setting flips it. Helicopters and drones: the left stick moves over the ground, R2 climbs, L2 sinks, the right stick turns"
  },
  "platform": {
   "name": "Platform games and runners",
   "roles": {
    "jump": [
     "A",
     "R1"
    ],
    "act": [
     "X"
    ],
    "dodge": [
     "B"
    ],
    "special": [
     "Y"
    ],
    "crouch": [
     "L1"
    ],
    "tool": [
     "R2"
    ],
    "recentre": [
     "L2"
    ]
   },
   "alias": {
    "act": "hit, grab or use",
    "dodge": "dash, roll or slide",
    "crouch": "crouch or pound",
    "tool": "second tool",
    "recentre": "camera behind you"
   },
   "required": [
    "jump"
   ],
   "look": "right stick camera"
  },
  "action": {
   "name": "Melee, fighting and roguelites",
   "roles": {
    "hit": [
     "A",
     "R1"
    ],
    "heavy": [
     "X"
    ],
    "dodge": [
     "B"
    ],
    "special": [
     "Y"
    ],
    "guard": [
     "L1"
    ],
    "tool": [
     "R2"
    ],
    "recentre": [
     "L2"
    ]
   },
   "alias": {
    "hit": "strike",
    "heavy": "second attack",
    "dodge": "dodge or jump",
    "guard": "guard or lock on",
    "tool": "throw or item",
    "recentre": "change target"
   },
   "required": [
    "hit"
   ],
   "look": "right stick camera"
  },
  "adventure": {
   "name": "Adventure, story, cosy, farming and fishing (a working boat too: the left stick sails it, A is the tool)",
   "roles": {
    "act": [
     "A",
     "R1"
    ],
    "cancel": [
     "B"
    ],
    "second": [
     "X"
    ],
    "special": [
     "Y"
    ],
    "run": [
     "L1"
    ],
    "tool": [
     "R2"
    ],
    "recentre": [
     "L2"
    ]
   },
   "alias": {
    "act": "use, talk, pick up",
    "cancel": "jump, or back out of what you are doing",
    "second": "second action or tool",
    "special": "camera, torch or journal tool",
    "run": "run",
    "tool": "next tool",
    "recentre": "camera behind you"
   },
   "required": [
    "act"
   ],
   "look": "right stick camera; on wheels the game uses the drive layout"
  },
  "sport": {
   "name": "Ball and bat sports, golf",
   "roles": {
    "main": [
     "A",
     "R1"
    ],
    "pass": [
     "X"
    ],
    "cancel": [
     "B"
    ],
    "special": [
     "Y"
    ],
    "run": [
     "L1"
    ],
    "mod": [
     "R2"
    ],
    "switch": [
     "L2"
    ]
   },
   "alias": {
    "main": "kick, shoot, hit or swing",
    "pass": "pass, slice or second shot",
    "cancel": "tackle, dodge or another shot",
    "special": "lob or special",
    "run": "sprint",
    "mod": "shot style, or next club",
    "switch": "switch player, or last club"
   },
   "required": [
    "main"
   ],
   "look": "right stick aims or moves the camera"
  },
  "stunt": {
   "name": "Skate, BMX, surf and RC stunts on foot power",
   "roles": {
    "jump": [
     "A",
     "R1"
    ],
    "trick1": [
     "X"
    ],
    "trick2": [
     "Y"
    ],
    "grind": [
     "B"
    ],
    "slow": [
     "L1"
    ],
    "spinR": [
     "R2"
    ],
    "spinL": [
     "L2"
    ]
   },
   "alias": {
    "jump": "ollie, hop or pump",
    "trick1": "flip",
    "trick2": "grab",
    "grind": "manual or grind",
    "slow": "brake",
    "spinR": "spin right",
    "spinL": "spin left"
   },
   "required": [
    "jump"
   ],
   "look": "right stick camera"
  },
  "pinball": {
   "name": "Pinball",
   "roles": {
    "right": [
     "R1",
     "A"
    ],
    "left": [
     "L1",
     "DLEFT"
    ],
    "plunger": [
     "B"
    ],
    "nudge": [
     "LS"
    ],
    "view": [
     "Y"
    ],
    "action": [
     "X"
    ]
   },
   "alias": {
    "plunger": "hold and let go",
    "nudge": "push the table",
    "action": "the table's own trick",
    "view": "whole table"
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
     "A"
    ],
    "undo": [
     "B"
    ],
    "second": [
     "X"
    ],
    "inspect": [
     "Y"
    ],
    "next": [
     "R1"
    ],
    "prev": [
     "L1"
    ],
    "zoomIn": [
     "R2"
    ],
    "zoomOut": [
     "L2"
    ]
   },
   "alias": {
    "place": "pick, place or turn right",
    "undo": "undo, back or turn left",
    "second": "hold or second action",
    "inspect": "look closer, or hard drop",
    "next": "next piece or turn right",
    "prev": "last piece or turn left"
   },
   "required": [
    "place"
   ],
   "look": "right stick moves the camera where there is one"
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
     "L1"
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
     "B"
    ],
    "restart": [
     "X"
    ],
    "view": [
     "Y"
    ],
    "turnL": [
     "L2"
    ],
    "turnR": [
     "R2"
    ]
   },
   "alias": {
    "act": "jump, boost or start",
    "brake": "slow down",
    "restart": "last checkpoint",
    "view": "whole board",
    "turnL": "camera left",
    "turnR": "camera right"
   },
   "required": [],
   "look": "right stick camera"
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
 "own_scheme": {}
};
