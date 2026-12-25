#!/usr/bin/env python3
"""The ferry crew: Ferryman Code's companions, drawn here and written to src/mascot/crew/<id>.ts.

  python3 packages/ui/scripts/crew.py                  writes the sheets
  python3 packages/ui/scripts/crew.py --preview x.png  also draws every pose of everyone, on dark and light

Each character is one function that paints a 24x24 frame from a pose's settings: `eyes` (open, shut, happy, dazed),
`look` (where the eyes point), `mouth`, `up` (a breath), `arm`, and what the pose adds. The dark outline is added around
the finished shape. Poses and frame counts follow src/mascot/poses.ts; colours are tokens of src/styles/pixel.css.
"""
import sys, zlib, struct, pathlib

N = 24
# letter: (token, light, H S L)
TOKENS = {
    'O': ('outline', '262 38% 6%'),
    'S': ('skin', '28 80% 73%'), 's': ('skin-shade', '21 58% 56%'), 'K': ('skin-light', '30 97% 86%'),
    'N': ('navy', '226 57% 34%'), 'n': ('navy-shade', '227 58% 22%'), 'M': ('navy-light', '226 70% 55%'),
    'R': ('river', '223 86% 63%'), 'r': ('river-deep', '223 62% 48%'), 'L': ('river-light', '217 100% 83%'),
    'P': ('paper', '220 60% 97%'), 'p': ('paper-shade', '219 50% 84%'), 'q': ('paper-deep', '221 34% 68%'),
    'Y': ('lamp', '41 100% 62%'), 'y': ('lamp-shade', '30 90% 50%'), 'W': ('lamp-light', '48 100% 84%'),
    'B': ('wood', '14 49% 37%'), 'b': ('wood-hi', '21 58% 56%'),
    'F': ('otter', '21 40% 42%'), 'f': ('otter-shade', '18 42% 30%'), 'C': ('cream', '36 62% 82%'), 'c': ('cream-shade', '30 40% 66%'),
    'G': ('frog', '104 46% 52%'), 'g': ('frog-shade', '116 42% 36%'), 'l': ('frog-light', '86 62% 70%'),
    'T': ('shell', '172 45% 38%'), 't': ('shell-shade', '176 48% 25%'), 'u': ('shell-light', '165 42% 56%'),
    'A': ('heron', '218 24% 58%'), 'a': ('heron-shade', '221 26% 42%'), 'i': ('heron-light', '214 34% 78%'),
    'k': ('blush', '2 72% 72%'),
    'e': ('outline', '262 38% 6%'),  # an eye: outline-dark, and what a blink covers
}
TOKENS_ORDER = list(TOKENS)


class Art:
    def __init__(self): self.g = [['.'] * N for _ in range(N)]
    def px(self, x, y, c):
        if 0 <= x < N and 0 <= y < N: self.g[y][x] = c
    def get(self, x, y): return self.g[y][x] if 0 <= x < N and 0 <= y < N else '.'
    def row(self, y, x0, x1, c):
        for x in range(x0, x1 + 1): self.px(x, y, c)
    def col(self, x, y0, y1, c):
        for y in range(y0, y1 + 1): self.px(x, y, c)
    def rows(self, x, y, art):
        """Letters painted from (x, y); '.' leaves what is there."""
        for dy, line in enumerate(art):
            for dx, c in enumerate(line):
                if c != '.': self.px(x + dx, y + dy, c)
    def outline(self):
        out = [r[:] for r in self.g]
        for y in range(N):
            for x in range(N):
                if self.g[y][x] == '.' and any(self.get(x + a, y + b) not in '.*' for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1))): out[y][x] = 'O'
        self.g = out
        return self
    def over(self, x, y, art):
        """After the outline: sparks, z and drops, which wear none."""
        self.rows(x, y, art); return self
    def mirror(self): self.g = [r[::-1] for r in self.g]; return self


def eyes(a, at, p, tall=True):
    """Two eyes at `at`, moved by where they look."""
    dx, dy = p['look']
    for x, y in at:
        k = p['eyes']
        if k == 'open':
            a.px(x + dx, y + dy, 'e')
            if tall: a.px(x + dx, y + 1 + dy, 'e')
        elif k == 'shut': a.row(y + 1, x - 1, x + 1, 'O')
        elif k == 'happy': a.px(x - 1, y + 1, 'O'); a.px(x, y, 'O'); a.px(x + 1, y + 1, 'O')
        elif k == 'dazed':
            for i, j in ((-1, 0), (1, 0), (0, 1), (-1, 2), (1, 2)): a.px(x + i, y + j, 'O')


Z = ['LLLL', '..L.', '.L..', 'LLLL']
BANG = ['YY', 'YY', 'YY', '..', 'YY']
SPARK = ['.W.', 'WYW', '.W.']


def extras(a, p, zx=18, zy=1, bx=19, by=1):
    if p['pose'] == 'sleeping': a.over(zx - p['f'], zy + (1 - p['f']), Z)
    if p['pose'] == 'error': a.over(bx, by + p['f'], BANG)
    if p['pose'] == 'thinking':
        for i in range(1 + p['f']): a.px(18 + i * 2, 4 - i * 2, 'L')
    return a


def ferryman(p):
    a = Art(); u = p['up']; f = p['f']; pose = p['pose']
    sleepy = pose == 'sleeping'
    h = u + (1 if sleepy else 0)
    # cloak
    a.rows(3, 12 + u, ['...NNNNNNNNN...', '..NNNNNNNNNNN..', '..NNNNNNNNNNN..'])
    for y in range(15 + u, 22): a.row(y, 4, 16, 'N')
    a.col(4, 16 + u, 21, 'n'); a.col(5, 18, 21, 'n'); a.col(10, 15 + u, 21, 'n')
    a.row(20, 4, 16, 'R'); a.rows(4, 21, ['LRRLLRRLLRRLL'])
    a.row(22, 6, 8, 'B'); a.row(22, 12, 14, 'B')
    # hood and face
    a.rows(4, 2 + h, ['....NNNNN....', '..NNMMNNNNN..', '.NNMNNNNNNNN.', '.NMNNNNNNNNN.', 'NNNnnnnnnnNNN', 'NNnSSSSSSSnNN', 'NNnSSSSSSSnNN', 'NNnSSSSSSSnNN', 'NNnSSSSSSSnNN', '.NNsSSSSSsNN.', '..NNnnnnnNN..'])
    a.rows(9, 12 + u, ['YyY'] if not sleepy else ['...'])
    low = 1 if p['eyes'] == 'happy' else 0  # clear of the hood's shadow, or a smile reads as a frown
    eyes(a, [(8, 7 + h + low), (12, 7 + h + low)], p)
    if p['mouth'] == 'smile': a.px(9, 10 + h, 's'); a.px(10, 11 + h, 's'); a.px(11, 10 + h, 's')
    if p['mouth'] == 'open': a.row(11 + h, 9, 11, 'O')
    if p['mouth'] == 'flat': a.row(10 + h, 9, 10, 's')
    a.px(7, 10 + h, 'k'); a.px(13, 10 + h, 'k')
    # pole and lantern
    lift = {'done': [0, -2, -2][f] if pose == 'done' else 0, 'working': [0, -1, 0, 1][f] if pose == 'working' else 0}.get(pose, 0)
    px_ = 19
    a.col(px_, 9 + lift, 22 if pose != 'done' else 22 + lift, 'B')
    a.rows(px_ - 1, 3 + lift, ['.B.', 'BBB', 'WYY', 'WYy', 'BBB'])
    a.rows(16, 14 + u + lift, ['NN..', 'nNSS'])
    # near arm
    if pose == 'wave' or (pose == 'done' and f): 
        s = [0, -1, 0, -1][f % 4]
        a.rows(1, 9 + s, ['SS..', 'SS..', 'NN..', 'NNN.', '.NNN', '..NN'])
    elif pose == 'thinking': a.rows(5, 12 + h, ['..SS', 'NNNS', 'NNN.'])
    else: a.rows(3, 14 + u, ['NN', 'NN', 'nN', 'SS'])
    a.outline()
    if pose == 'done' and f: a.px(22, 1, 'W'); a.px(16, 1, 'W'); a.px(23, 5, 'W')
    if pose == 'working': a.over(17, 22, [['L...L', '.R.R.'], ['.L.L.', '.....'], ['L...L', '.R.R.'], ['.....', 'LR.RL']][f])
    return extras(a, p, 14, 0, 0, 1)


def otter(p):
    a = Art(); u = p['up']; f = p['f']; pose = p['pose']; h = u + (1 if pose == 'sleeping' else 0)
    sway = 1 if pose == 'idle' and f in (4, 5) else 0
    a.rows(15, 16 - sway, ['.....FF', '....FFF', '...FFFf', '..FFFf.', 'FFFFf..', 'FFff...'][: 6 + sway]); a.row(21, 14, 17, 'f')  # a long thick tail
    # a long, narrow body
    a.rows(5, 13 + u, ['..FFFFFFFF..', '..FFFFFFFF..'])
    for y in range(15 + u, 22): a.row(y, 6, 16, 'F')
    for y in range(14 + u, 22): a.row(y, 9, 13, 'C')
    a.col(6, 17, 21, 'f'); a.row(21, 9, 13, 'c'); a.row(22, 5, 9, 'f'); a.row(22, 13, 17, 'f')
    # a wide, flat, round head with low ears
    a.rows(3, 4 + h, ['.....FFFFFFF.....', '...FFFFFFFFFFF...', '.FFFFFFFFFFFFFFF.', 'fFFFFFFFFFFFFFFFf', 'fFFFFFFFFFFFFFFFf', '.FFFFFCCCCCFFFFF.', '.FFCCCCCCCCCCCFF.', '..CCCCCCCCCCCCC..', '..cCCCCCCCCCCCc..', '....ccCCCCCcc....'])
    eyes(a, [(7, 7 + h), (15, 7 + h)], p)
    a.row(8 + h, 10, 12, 'O'); a.px(11, 9 + h, 'O')
    if p['mouth'] == 'open': a.row(10 + h, 9, 13, 'O'); a.row(11 + h, 10, 12, 'k')
    elif p['mouth'] == 'flat': a.row(11 + h, 10, 12, 'O')
    else: a.px(9, 10 + h, 'O'); a.px(10, 11 + h, 'O'); a.px(11, 10 + h, 'O'); a.px(12, 11 + h, 'O'); a.px(13, 10 + h, 'O')
    if pose == 'working':  # cracks a shell on its tummy
        s = [-2, 0, -2, 0][f]
        a.rows(8, 18 + u, ['.LPPPL.', 'LpPpPpL', '.qqqqq.']); a.rows(5, 18, ['FFF', 'fFF'])
        a.rows(13, 14 + u + s, ['.AAi.', 'AAAAA', '.AFFF', '..FFF'])
    elif pose == 'wave':
        s = [0, -1, 0, -1][f]; a.rows(18, 8 + s, ['..OFF', '..OFF', '.OFFF', 'OFFFO', 'FFFO.', 'FFO..']); a.rows(5, 16 + u, ['fFF', '.FFF'])
    elif pose == 'done':
        up = [0, -4, -4][f]
        a.rows(1, 13 + u + up, ['FF..', 'FFF.', '.FFF', '..FF']); a.rows(18, 13 + u + up, ['..FF', '.FFF', 'FFF.', 'FF..'])
    elif pose == 'thinking': a.rows(6, 13 + h, ['..FFF', '.FFFF', 'fFF..']); a.rows(13, 17 + u, ['FFF.', 'FFF.'])
    else: a.rows(6, 16 + u, ['fFF.', '.FFF']); a.rows(13, 16 + u, ['.FF', 'FFF']); a.rows(9, 16 + u, ['.LPL.', 'LpPpL'])
    a.outline()
    for y, x0 in ((9, 0), (11, 0)):  # whiskers
        a.row(y + h, x0 + 2, x0 + 3, 'c') if a.get(3, y + h) in 'O.' else None; a.row(y + h, 19, 20, 'c') if a.get(19, y + h) in 'O.' else None
    if pose == 'working' and f % 2: a.px(7, 16, 'W'); a.px(18, 20, 'W'); a.px(9, 14, 'W')
    if pose == 'done' and f: a.over(0, 4, SPARK) if f == 2 else a.px(1, 5, 'W'); a.px(22, 5, 'W')
    return extras(a, p, 18, 0, 20, 0)


def heron(p):
    """A side view: it looks left by turning round."""
    a = Art(); u = p['up']; f = p['f']; pose = p['pose']; left = p['look'][0] < 0
    dip = [0, 4, 8, 4][f] if pose == 'working' else 0
    lift = pose == 'idle' and f in (4, 5)
    # long legs; standing on one now and then, as herons do
    a.col(8, 17, 22, 'y'); a.row(22, 8, 10, 'y')
    if pose == 'sleeping' or lift: a.rows(10, 17, ['.y', 'yy'])
    else: a.col(12, 17, 22, 'y'); a.row(22, 12, 14, 'y')
    # a slim body, tail feathers down
    a.rows(2, 11 + u, ['.....AAAAAA..', '...AAAAAAAAAi', '..AAAAAAAAAii', '.aAAAAAAAAiii', 'aaaaaAAAAiii.', 'aa..aaaaii...'])
    a.rows(5, 13 + u, ['iAAAA.', '.aaaaa', '..aaa.'])
    if pose == 'sleeping':
        a.rows(9, 7 + u, ['..PPPP.', '.OOPPPP', '.PPPPPP', '.iPPPP.', '..iii..']); a.row(9 + u, 12, 14, 'O'); a.rows(14, 10 + u, ['YYY', 'YY.', 'Y..'])
    else:
        top = 1 + u + dip
        # the S of the neck, two wide
        neck = [(14, 5), (13, 6), (13, 7), (14, 8), (15, 9), (15, 10), (14, 11), (13, 12)]
        for x, y in neck:
            if y + top - 1 <= 13 + u: a.row(y + top - 1, x, x + 1, 'P')
        for x, y in neck[-3:]: a.row(min(y, 13) + u, x, x + 1, 'i') if dip < 4 else None
        a.rows(12, top, ['..PPP..', '.OOPPP.', '.PPPPPP', '..PPPP.'])
        crest = {'error': [(11, -1), (10, -2), (12, 0)], 'done': [(11, 0), (10, 0), (9, -1)] if f else [(11, 1), (10, 2), (9, 2)]}.get(pose, [(11, 1), (10, 2), (9, 3), (8, 3)])
        for x, y in crest: a.px(x, max(0, top + y), 'a')
        if p['mouth'] == 'open': a.rows(18, top + 1, ['YYYY.', '.....', 'yyy..'])
        else: a.rows(18, top + 2, ['YYYYYY', 'yyy...'])
        x, y = 16, top + 1 + max(0, p['look'][1]) - (1 if p['look'][1] < 0 else 0); k = p['eyes']
        if k == 'open': a.px(x, y, 'e')
        elif k == 'shut': a.row(top + 2, 15, 16, 'O')
        elif k == 'happy': a.px(15, top + 2, 'O'); a.px(16, top + 1, 'O'); a.px(17, top + 2, 'O')
        else: a.px(15, top, 'O'); a.px(17, top, 'O'); a.px(16, top + 1, 'O'); a.px(15, top + 2, 'O'); a.px(17, top + 2, 'O')
    if pose == 'wave' or (pose == 'done' and f):
        s = [0, -2, 0, -2][f % 4]; a.rows(1, 6 + u + s, ['aA....', 'aAA...', 'aAAA..', '.aAAA.', '.aAAAA', '..aAAA', '...AAA'])
    a.outline()
    if pose == 'working' and f == 2: a.px(20, 18, 'L'); a.px(23, 16, 'L'); a.px(22, 19, 'R')
    if pose == 'done' and f: a.px(22, 0, 'W'); a.px(5, 2, 'W'); a.px(21, 8, 'W')
    if pose == 'thinking': a.px(20, 0, 'L'); f and a.px(22, 0, 'L')
    else: extras(a, p, 18, 1, 21, 5)
    return a.mirror() if left else a


def turtle(p):
    a = Art(); u = p['up']; f = p['f']; pose = p['pose']; tucked = pose == 'sleeping'
    a.rows(3, 21, ['GGGG', 'gggg']); a.rows(17, 21, ['GGGG', 'gggg'])
    # shell
    y = 5 + u
    a.rows(2, y, ['.......TTTTTT.......', '.....TTuuuTTTTT.....', '....TuuTTTtTTTTT....', '...TuTTTTtTtTTTTT...', '..TTTTTTtTTTtTTTTT..', '..TttttTtTTTtTttttT.', '.TTTTTtTTTTTTTtTTTT.', '.TTTTTTtTTTTTtTTTTT.', '.TTTTTTTtttttTTTTTT.', 'TTTTTTTTTTTTTTTTTTTT', 'TTTTTTTTTTTTTTTTTTTT', 'tttttttttttttttttttt', '.CCCCCCCCCCCCCCCCCC.', '.cccccccccccccccccc.'])
    for yy in range(y + 14, 21): a.row(yy, 4, 19, 'c')
    if tucked:
        a.rows(8, 16, ['.OOOOOO.', 'OggggggO', 'OGGGGGGO', '.OOOOOO.']); a.row(18, 9, 10, 'O'); a.row(18, 13, 14, 'O')
    else:
        hy = 11 + u + (-1 if pose == 'done' and f else 0)
        a.rows(6, hy, ['..OOOOOOOO..', '.OGGllGGGGO.', 'OGGlGGGGGGGO', 'OGGGGGGGGGGO', 'OGGGGGGGGGGO', 'OGGGGGGGGGGO', 'OGGGGGGGGGGO', '.OgGGGGGGgO.', '..OOOOOOOO..'])
        eyes(a, [(9, hy + 3), (14, hy + 3)], p)
        a.px(7, hy + 5, 'k'); a.px(16, hy + 5, 'k')
        if p['mouth'] == 'open': a.row(hy + 6, 11, 12, 'O'); a.row(hy + 5, 11, 12, 'O')
        elif p['mouth'] == 'flat': a.row(hy + 6, 11, 13, 'O')
        else: a.px(10, hy + 5, 'O'); a.row(hy + 6, 11, 12, 'O'); a.px(13, hy + 5, 'O')
    if pose == 'wave' or (pose == 'done' and f): s = [0, -1, 0, -1][f % 4]; a.rows(20, 9 + s, ['.GG', 'GGG', 'GGg', 'GG.', 'g..'])
    if pose == 'done' and f: a.rows(1, 9, ['GG.', 'GGG', 'gGG', '.GG', '..g'])
    if pose == 'working': a.rows(3 if f < 2 else 17, 19 + f % 2, ['GGGG', 'gggg']); 
    if pose == 'thinking': a.rows(5, 18 + u, ['.GGG', 'GGG.'])
    a.outline()
    if pose == 'working': a.over(1 if f < 2 else 20, 18, [['..L'], ['L..'], ['L..'], ['..L']][f])
    if pose == 'done' and f: a.px(3, 3, 'W'); a.px(20, 3, 'W'); f == 2 and a.px(12, 1, 'W')
    return extras(a, p, 18, 0, 20, 0)


def frog(p):
    a = Art(); u = p['up']; f = p['f']; pose = p['pose']; h = u + (1 if pose == 'sleeping' else 0)
    hop = [0, -3, -2][f] if pose == 'done' else 0
    h += hop; b = hop
    a.rows(1, 17 + b, ['..GGGG', '.GGGGGG', '.GGGGGg', '.gGGGgg']); a.rows(16, 17 + b, ['.GGGG', 'GGGGGG', 'gGGGGG', 'ggGGGg'])  # haunches
    for y in range(13 + h, 21 + b): a.row(y, 6, 17, 'G')
    for y in range(14 + h, 21 + b): a.row(y, 8, 15, 'l')
    a.row(21 + b, 7, 16, 'g'); a.rows(1, 21 + b, ['.GGGGG']); a.rows(17, 21 + b, ['GGGGG.'])
    # head with the eyes on top
    a.rows(3, 4 + h, ['..GGGG......GGGG..', '.GPPPPG....GPPPPG.', '.GPPPPG....GPPPPG.', '.GPPPPGGGGGGPPPPG.', 'GGPPPPGGGGGGPPPPGG', 'GGGGGGllllGGGGGGGG', 'GGGGGGGGGGGGGGGGGG', 'GGGGGGGGGGGGGGGGGG', '.GGGGGGGGGGGGGGGG.', '..ggGGGGGGGGGGgg..'])
    dx, dy = p['look']; k = p['eyes']
    for x in (6, 16):
        if k == 'open':
            for yy in (6, 7): a.row(yy + h + dy, x + dx, x + dx + 1, 'e')
        else:
            for yy in range(5, 9): a.row(yy + h, x - 1, x + 2, 'G')
            if k == 'shut': a.row(7 + h, x - 1, x + 2, 'O')
            elif k == 'happy': a.row(5 + h, x, x + 1, 'O'); a.px(x - 1, 6 + h, 'O'); a.px(x + 2, 6 + h, 'O')
            else: a.px(x - 1, 5 + h, 'O'); a.px(x, 6 + h, 'O'); a.px(x + 1, 6 + h, 'O'); a.px(x + 2, 5 + h, 'O')
    a.px(4, 10 + h, 'k'); a.px(5, 10 + h, 'k'); a.px(18, 10 + h, 'k'); a.px(19, 10 + h, 'k')
    if p['mouth'] == 'open': a.row(10 + h, 8, 15, 'O'); a.row(11 + h, 9, 14, 'k'); a.row(12 + h, 10, 13, 'O')
    elif p['mouth'] == 'flat': a.row(11 + h, 8, 15, 'O')
    else: a.px(7, 10 + h, 'O'); a.row(11 + h, 8, 15, 'O'); a.px(16, 10 + h, 'O')
    # hands
    if pose == 'wave': s = [0, -1, 0, -1][f]; a.rows(20, 12 + s, ['l.l', 'GGG', '.GG', 'GG.', 'G..'])
    else: a.rows(17, 14 + h, ['G.', 'GG', '.G'])
    if pose == 'thinking': a.rows(6, 12 + h, ['.GG', 'GGG', 'GG.'])
    else: a.rows(5, 14 + h, ['.G', 'GG', 'G.'])
    if pose == 'working':  # the tongue and the fly
        if f in (1, 2): 
            for i in range(6): a.px(12 + i, 11 + h - i // 2, 'k')
    a.outline()
    if pose == 'working':
        fx, fy = [(20, 5), (18, 8), (13, 11), (23, 23)][f]
        if f < 3: a.px(fx, fy + h, 'e'); a.px(fx - 1, fy - 1 + h, 'P'); a.px(fx + 1, fy - 1 + h, 'P')
    if pose == 'done' and f: a.over(3, 22, ['L.R..R..L..R..L.RL'[:18]]); a.px(1, 6, 'W'); a.px(22, 6, 'W')
    return extras(a, p, 20, 0, 11, 0)


def boat(p):
    a = Art(); f = p['f']; pose = p['pose']
    bob = {'idle': [0, 0, 0, 1, 1, 1, 1, 0], 'done': [0, -3, -1], 'working': [0, 1, 0, 1], 'sleeping': [2, 2], 'wave': [0, 1, 0, 1], 'thinking': [0, 1], 'error': [0, 1]}.get(pose, [0])
    y = 1 + bob[f % len(bob)]
    # sail
    a.rows(11, 2 + y, ['P', 'Pp', 'Ppp', 'PPpp', 'PPppp', 'PPPppp', 'PPPpppp']); a.rows(5, 3 + y, ['.....P', '....PP', '...PPP', '..PPPP', '.PPPPP', 'PPPPPP'])
    flag = f % 2 if pose in ('wave', 'done', 'working') else 0
    a.col(11, 0 + y - (1 if y else 0), 2 + y, 'B')
    a.rows(12, y - 1, [['RRRr', 'RRr.'], ['RR..', 'RRRr']][flag]) if y - 1 >= 0 else a.rows(12, 0, ['RRRr', 'RRr.'])
    # hull
    a.rows(0, 9 + y, ['.PP..................pp', '.PPPP..............pppp', '..PPPPPPPPPPPPPPPPpppp.', '..PPPPPPPPPPPPPPPPpppp.', '...PPPPPPPPPPPPPPpppp..', '...PPPPPPPPPPPPPPpppp..', '....PPPPPPPPPPPPpppp...', '....PPPPPPPPPPPPpppp...', '.....PPPPPPPPPPpppp....', '.....qqqqqqqqqqqqqq....'])
    a.row(11 + y, 3, 20, 'P')
    eyes(a, [(8, 12 + y), (14, 12 + y)], p)
    a.px(6, 14 + y, 'k'); a.px(16, 14 + y, 'k')
    if p['mouth'] == 'open': a.row(14 + y, 10, 12, 'O'); a.px(11, 15 + y, 'O')
    elif p['mouth'] == 'flat': a.row(15 + y, 10, 12, 'O')
    else: a.px(10, 14 + y, 'O'); a.px(11, 15 + y, 'O'); a.px(12, 14 + y, 'O')
    if pose == 'working':
        k = [0, 1, 2, 1][f]; 
        for i in range(8): a.px(18 + i // 2 - k + 1, 11 + y + i, 'B')
    a.outline()
    # its own bit of river, in front of the hull
    ph = {'idle': f // 2, 'working': f, 'wave': f, 'done': f}.get(pose, f)
    for x in range(N):
        top = 19 + (1 if (x + ph * 2) % 8 in (0, 1, 2, 3) else 0)
        for yy in range(top, 24): a.px(x, yy, 'L' if yy == top else 'R' if yy < 21 else 'r')
    for x in (0, 23): 
        for yy in range(19, 24): a.px(x, yy, '.' if yy in (19, 23) else a.get(x, yy))
    if pose == 'done' and f: a.px(1, 16, 'L'); a.px(22, 16, 'L'); a.px(0, 13, 'L'); a.px(3, 4, 'W'); a.px(20, 4, 'W')
    return extras(a, p, 19, 1, 20, 1)


CREW = {'ferryman': ferryman, 'otter': otter, 'heron': heron, 'turtle': turtle, 'frog': frog, 'boat': boat}
GAZE = [(0, 0), (0, -1), (1, -1), (1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1)]
FRAMES = {'idle': 8, 'working': 4, 'thinking': 2, 'done': 3, 'sleeping': 2, 'error': 2, 'wave': 4, 'look': 9}


def settings(pose, f):
    p = dict(pose=pose, f=f, up=0, eyes='open', look=(0, 0), mouth='smile')
    if pose == 'idle': p['up'] = [0, 0, 0, 0, 1, 1, 1, 1][f]; p['look'] = (1, 0) if f in (2, 3) else (0, 0)
    if pose == 'working': p['mouth'] = 'flat'
    if pose == 'thinking': p['look'] = (1, -1); p['mouth'] = 'flat'
    if pose == 'done' and f: p['eyes'] = 'happy'; p['mouth'] = 'open'
    if pose == 'sleeping': p['eyes'] = 'shut'; p['up'] = f; p['mouth'] = 'flat'
    if pose == 'error': p['eyes'] = 'dazed'; p['mouth'] = 'open'
    if pose == 'wave': p['eyes'] = 'open' if f == 0 else 'happy'
    if pose == 'look': p['look'] = GAZE[f]
    return p


def frames(who):
    return {pose: [CREW[who](settings(pose, f)).g for f in range(n)] for pose, n in FRAMES.items()}


def blink(who, pose, strip):
    """What a blink paints over each frame: the pixels that change when the same frame's eyes are shut."""
    out = []
    for f, g in enumerate(strip):
        shut = CREW[who]({**settings(pose, f), 'eyes': 'shut'}).g
        out.append([[c if c != o and c != '.' else '.' for c, o in zip(a, b)] for a, b in zip(shut, g)])
    return out


def paths(strip):
    d = {}
    for i, g in enumerate(strip):
        for y, r in enumerate(g):
            x = 0
            while x < N:
                n = 1
                while x + n < N and r[x + n] == r[x]: n += 1
                if r[x] != '.': d.setdefault(TOKENS[r[x]][0], []).append(f'M{x + i * N} {y}h{n}v1h-{n}z')
                x += n
    order = list(dict.fromkeys(t for t, _ in TOKENS.values()))
    return [[t, ''.join(d[t])] for t in order if t in d]


def rgb(hsl):
    h, s, l = (float(v.strip('%')) for v in hsl.split()); s /= 100; l /= 100
    k = lambda n: (n + h / 30) % 12; m = s * min(l, 1 - l)
    return tuple(round(255 * (l - m * max(-1, min(k(n) - 3, 9 - k(n), 1)))) for n in (0, 8, 4))


def preview(path, only=None, z=5):
    names = only or list(CREW); cells = [(pose, f) for pose in ('idle', 'working', 'thinking', 'done', 'sleeping', 'error', 'wave') for f in ((0, 5) if pose == 'idle' else range(FRAMES[pose]))] + [('look', 2), ('look', 7)]
    G = 26; w = len(cells) * G * z; hh = len(names) * 2 * G * z; img = bytearray(w * hh * 3)
    def fill(x0, y0, ww, h2, c):
        for y in range(y0, y0 + h2): img[(y * w + x0) * 3:(y * w + x0 + ww) * 3] = bytes(c) * ww
    for i, who in enumerate(names):
        fr = frames(who)
        for t, bg in enumerate(((22, 22, 24), (244, 246, 250))):
            oy = (i * 2 + t) * G * z; fill(0, oy, w, G * z, bg)
            for j, (pose, f) in enumerate(cells):
                for y, r in enumerate(fr[pose][f]):
                    for x, c in enumerate(r):
                        if c != '.': fill((j * G + x + 1) * z, oy + (y + 1) * z, z, z, rgb(TOKENS[c][1]))
    raw = b''.join(b'\0' + bytes(img[y * w * 3:(y + 1) * w * 3]) for y in range(hh))
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    pathlib.Path(path).write_bytes(b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, hh, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw, 6)) + ch(b'IEND', b''))


def write():
    out = pathlib.Path(__file__).resolve().parent.parent / 'src/mascot/crew'
    out.mkdir(exist_ok=True)
    q = lambda v: '[' + ', '.join(f'["{t}", "{d}"]' for t, d in v) + ']'
    for who in CREW:
        fr = frames(who)
        lines = [f'  {pose}: {{ paths: {q(paths(fr[pose]))}' + (f', blink: {q(paths(blink(who, pose, fr[pose])))}' if pose in ('idle', 'look') else '') + ' },' for pose in FRAMES]
        (out / f'{who}.ts').write_text('// Written by packages/ui/scripts/crew.py: change the drawing there and run it.\nimport type { MascotBody } from "../cast";\n\nconst body: MascotBody = {\n' + '\n'.join(lines) + '\n};\n\nexport default body;\n')
    css = '\n'.join(f'  --id-{t}: {v};' for t, v in dict(TOKENS.values()).items())
    print(css if '--css' in sys.argv else f'wrote {len(CREW)} characters to {out}')


if __name__ == '__main__':
    if '--preview' in sys.argv: preview(sys.argv[sys.argv.index('--preview') + 1], [a for a in sys.argv if a in CREW] or None)
    else: write()
