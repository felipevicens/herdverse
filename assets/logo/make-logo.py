# Draws the herdverse logo: the word in a hand-made 5x7 pixel font with a creature peeking from behind the letters.
# Usage: python3 assets/logo/make-logo.py   (writes docs/logo.png and assets/logo/logo.png)
from PIL import Image
import os, sys, subprocess, tempfile

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
SPRITE = os.path.join(ROOT, 'web', 'sprites', 'claude', 'rot-south.png')
HUE, ACCESSORY = 135, 'wizard'  # the green creature with the wizard hat
S = 6  # screen pixels per art pixel
L = 2  # art pixels per letter pixel

G = {
  'h': ['X....', 'X....', 'XXXX.', 'X...X', 'X...X', 'X...X', 'X...X'],
  'e': ['.....', '.....', '.XXX.', 'X...X', 'XXXXX', 'X....', '.XXXX'],
  'r': ['.....', '.....', 'X.XX.', 'XX..X', 'X....', 'X....', 'X....'],
  'd': ['....X', '....X', '.XXXX', 'X...X', 'X...X', 'X...X', '.XXXX'],
  'v': ['.....', '.....', 'X...X', 'X...X', 'X...X', '.X.X.', '..X..'],
  's': ['.....', '.....', '.XXXX', 'X....', '.XXX.', '....X', 'XXXX.'],
}
WORD = 'herdverse'
INK, GREEN, SHADE = (244, 244, 244), (143, 224, 176), (0, 0, 0)
PAD_T, PAD = 42, 4  # room above the letters for the creature

STEP = 6 * L
w = len(WORD) * STEP - L
h = 7 * L
cw, ch = w + 2 * PAD, h + PAD_T + PAD
art = Image.new('RGBA', (cw, ch), (0, 0, 0, 0))
px = art.load()

# letters as a mask with their colour
mask = {}
for i, c in enumerate(WORD):
    col = GREEN if i >= 4 else INK  # "herd" white, "verse" green
    for y, row in enumerate(G[c]):
        for x, v in enumerate(row):
            if v == 'X':
                for a in range(L):
                    for b in range(L):
                        mask[(PAD + i * STEP + x * L + a, PAD_T + y * L + b)] = col

# creature behind the letters, only its top shows above the x-height line
# recolored and accessorized with the viewer's own code (web/sprites.js and web/accessories.js)
base = Image.open(SPRITE).convert('RGBA')
with tempfile.TemporaryDirectory() as d:
    fin, fout = os.path.join(d, 'in.rgba'), os.path.join(d, 'out.rgba')
    open(fin, 'wb').write(base.tobytes())
    subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'creature.mjs'), fin, fout, str(HUE), ACCESSORY], check=True)
    sp = Image.frombytes('RGBA', base.size, open(fout, 'rb').read())
sp = sp.crop(sp.getbbox())
cx = PAD + 3 * STEP + 4 - sp.width // 2 + 6
cy = PAD_T + h - sp.height - 8
art.alpha_composite(sp, (cx, cy))

# outline (1 art pixel) around the letters, then the letters on top
out = set()
for (x, y) in mask:
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            if (x + dx, y + dy) not in mask:
                out.add((x + dx, y + dy))
for (x, y) in out:
    if 0 <= x < cw and 0 <= y < ch:
        px[x, y] = SHADE + (255,)
for (x, y), col in mask.items():
    px[x, y] = col + (255,)
# a soft drop shadow row under the word
for (x, y) in list(mask):
    if (x, y + 1) not in mask and (x, y + 2) not in out and 0 <= y + 2 < ch:
        pass

img = art.resize((cw * S, ch * S), Image.NEAREST)
for dest in (os.path.join(ROOT, 'docs', 'logo.png'), os.path.join(ROOT, 'assets', 'logo', 'logo.png')):
    img.save(dest)
print(img.size)
