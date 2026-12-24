#!/usr/bin/env python3
"""Checked-against: build/one-tile-gate.py (its reading of a card is replaced here by lists; the reading itself is run on a real card's system drive by hand and by image-gate.sh). 23 Dec 2026.
  python3 build/test-one-tile.py      exit 1 on any failure"""
import importlib.util, json, os, sys
sys.dont_write_bytecode = True; s = importlib.util.spec_from_file_location('g', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'one-tile-gate.py')); G = importlib.util.module_from_spec(s); s.loader.exec_module(G)
fails = 0
def ok(c, m):
    global fails; print(('ok   ' if c else 'FAIL ') + m); fails += not c
def g(folder, name=None, **k): return folder, json.dumps(dict({'name': name} if name else {}, **k)).encode()
def dup(sysd, drv=()): return len(G.twice(list(G.tiles('system', sysd)) + list(G.tiles('games drive', drv))))
CARD = [g('blackline', 'BLACKLINE', id='blackline-public', version='1.9.33'), g('dustline', 'DUSTLINE'), g('heave', 'BARREL BAY'), g('sunfall', 'SUNFALL ISLE'), g('duskwing', 'DUSKWING', version='1.0.0'), g('studio', 'STUDIO')]
ok(dup(CARD) == 0, 'a card with each game once')
ok(dup(CARD + [g('demo', 'PAPER WING')]) == 1, 'the example game beside Duskwing: one game twice')
ok(dup([g('demo', 'PAPER WING')], [g('duskwing', 'PAPER WING', id='duskwing', version='1.1.2')]) == 1, 'the example game, and Duskwing 1.1.2 on the games drive: twice')
ok(dup(CARD, [g('blackline-public', 'BLACKLINE', version='1.9.30')]) == 1, 'an older Blackline under another folder name on the games drive: twice')
ok(dup(CARD, [g('mine', 'Dustline ')]) == 1, 'the same name written another way: twice')
ok(dup(CARD, [g('Barrel-Bay')]) == 1, 'a game under its other name: twice')
ok(dup(CARD + [g('_home', 'x'), g('_bench', 'BLACKLINE'), g('old', 'BLACKLINE', menu=False), ('stray', b'')]) == 0, 'what the menu never lists is not a tile')
ok(dup(CARD, [g('reel-rescue', 'Reel Rescue'), g('quoll', 'Quoll Jungle')]) == 0, 'other games: no fault')
W = {'blackline': ('on', '1.9.33'), 'duskwing': ('on', '1.1.2'), 'sunfall': ('waiting', '1.0.2'), 'studio': ('system', '-')}
def lst(*c): return G.against(list(G.tiles('system', c)), W)
B, D, S = g('blackline', 'BLACKLINE', version='1.9.33'), g('duskwing', 'PAPER WING', version='1.1.2'), g('studio', 'STUDIO')
ok(lst(B, D, S) == [], 'the games of the list and no others'); ok(len(lst(B, D, S, g('sunfall', 'SUNFALL ISLE', version='1.0.2'))) == 1, 'a game that waits for its check is refused'); ok(len(lst(B, S)) == 1, 'a game of the list that is missing')
ok(len(lst(B, g('duskwing', 'DUSKWING', version='1.0.0'), S)) == 1, 'the wrong version'); ok(len(lst(B, D, S, g('stray', 'STRAY'))) == 1, 'a game nobody listed')
print('one tile: ' + ('passed' if not fails else 'FAILED')); sys.exit(1 if fails else 0)
