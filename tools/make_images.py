"""Draws the site's pictures from the three programs' own artwork (needs Pillow, numpy and opencv-python):
   the joined scene (Bible and candle + Katameros + Synaxarium and hourglass), the picture shown with shared links, and the icons.
   Run:  python tools/make_images.py

   The scene is one table under one light, not three pictures side by side:
   - both table edges lie on one line, and the Bible is drawn a tenth taller than the Synaxarium;
   - the photograph's wood grain is continued under the Bible and the candle, which keep their own light and shadows;
   - the walls fade into each other behind the Katameros, where the change cannot be seen;
   - the Bible stands a little nearer to the candle than in its own picture, and the wall and the wood behind it are filled in;
   - the Katameros (tools/art/katameros-book.png) stands between both books, a little in front of them: it is turned upright,
     takes the candle's light from the left, and its shadow falls on its neighbours and on the wood."""
import os
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
WORK = Path(os.environ.get("INVITE_WORK", ROOT.parent))        # the folder that holds both programs' projects
OUT = ROOT / "public" / "img"
DESIGN_B, DESIGN_S = WORK / "ArabicBibleApp" / "design", WORK / "ArabicSynaxariumApp" / "design"


def read(path):
    return np.asarray(Image.open(path).convert("RGB"), np.float32) / 255


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def blur(a, sx, sy=None):
    return cv2.GaussianBlur(a, (0, 0), sx, sigmaY=sy or sx, borderType=cv2.BORDER_REPLICATE)


# ---------- Places, in pixels of the finished scene ----------
K = 4.0                       # one unit of the Bible's picture (measured 900 units wide)
S = 1770 / 900                # one unit of the Synaxarium's square picture, kept at its own size
CUT = 174                     # empty units taken off the Bible picture's left
EDGE_B, EDGE_S = 331, 600     # the table's far edge in each picture, in its units
TOP = 50                      # the wall is continued this much above the photograph
EDGE = TOP + round(EDGE_S * S)
MOVE = 190                    # the Bible stands this much nearer to the candle than in its own picture
SX = 2510                     # where the photograph starts
MORE = 70                     # the table is continued this much under the photograph
W, H = SX + 1770, TOP + 1770 + MORE
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)

# ---------- The Bible's picture on the full canvas ----------
wide = read(DESIGN_B / "bible-candle.png")
place = np.float32([[K * 900 / 3840, 0, -CUT * K], [0, K * 900 / 3840, EDGE - EDGE_B * K]])
bible = cv2.warpAffine(wide, place, (W, H), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE)


def shape(*parts):
    """A soft-edged mask of polygons and ellipses given in the Bible picture's units."""
    m = np.zeros((H * 2, W * 2), np.uint8)
    at = lambda p: ((np.float32(p) - [CUT, EDGE_B]) * K + [0, EDGE]) * 2
    for kind, *v in parts:
        if kind == "poly":
            cv2.fillPoly(m, [np.int32(at(v[0]).round())], 255)
        else:
            (cx, cy), (rx, ry) = at(v[0]), np.float32(v[1]) * K * 2
            cv2.ellipse(m, (int(cx), int(cy)), (int(rx), int(ry)), 0, 0, 360, 255, -1)
    return cv2.resize(m, (W, H), interpolation=cv2.INTER_AREA).astype(np.float32)[..., None] / 255


BOOK = shape(("poly", [(438.3, 97.4), (597, 81.2), (657.4, 86.4), (645.3, 391.5), (644.4, 394.2), (641.5, 396.2),
                       (498.5, 453.6), (493.7, 452.1), (493.8, 446), (447, 428.2), (439.3, 431), (435.4, 429.6)]))
CANDLE = shape(("poly", [(250.2, 278), (321.8, 278), (321.8, 440), (250.2, 440)]), ("oval", (286, 437), (58.4, 11.6)),
               ("oval", (286, 441.7), (58.4, 11.8)), ("oval", (286, 278), (35.8, 6)))

# The picture without the Bible: each row goes from what is seen on the book's left to what is seen on its right.
left = blur(bible[:, 985:1025].mean(1, keepdims=True), .1, 34)
right = blur(bible[:, 2090:2150].mean(1, keepdims=True), .1, 34)
for a, side in ((left, slice(985, 1025)), (right, slice(2090, 2150))):        # the table's edge stays sharp
    real = bible[:, side].mean(1, keepdims=True)
    a[EDGE - 60:EDGE + 60] = blur(real, .1, 3)[EDGE - 60:EDGE + 60]
across = smooth((xx[0] - 1010) / 1110)[None, :, None]
hide = (smooth((xx[0] - 985) / 45) * (1 - smooth((xx[0] - 2080) / 70)))[None, :, None]
empty = bible * (1 - hide) + (left * (1 - across) + right * across) * hide
moved = np.roll(bible, -MOVE, 1)
BOOK = np.roll(BOOK, -MOVE, 1)
THINGS = np.maximum(BOOK, CANDLE)
bible = bible * (1 - BOOK) + moved * BOOK

# ---------- The photograph on the full canvas ----------
square = read(DESIGN_S / "synaxarium_square_1770.png")
photo = cv2.warpAffine(cv2.copyMakeBorder(square, 0, MORE, 0, 0, cv2.BORDER_REFLECT_101), np.float32([[1, 0, SX], [0, 1, TOP]]), (W, H), borderMode=cv2.BORDER_REPLICATE)
photo[:TOP + 40] = blur(photo[:TOP + 40], 14)

# ---------- One table: the photograph's wood grain, continued to the left ----------
# Taken from the open wood beside the hourglass, without its light, and laid in overlapping strips cut where they agree best.
sixteen = read(DESIGN_S / "synaxarium_16x9.png")
wood = cv2.copyMakeBorder(sixteen, 0, MORE, 0, 0, cv2.BORDER_REFLECT_101)[1530 + MORE - (H - EDGE):, 2262:]
wood = wood @ np.float32([.3, .59, .11])           # its brightness only: the color stays the drawing's own
grain = (wood / blur(wood, 38, 26))[..., None]
usable = grain.shape[1]
grain = np.concatenate([grain, grain[:, ::-1]], 1)
rng = np.random.default_rng(12)
STRIP, LAP = 230, 90
length = SX + 260
table = np.zeros((H - EDGE, length + STRIP, 1), np.float32)
table[:, :STRIP] = grain[:, 40:40 + STRIP]
x, last = STRIP, 40
while x < length:
    old = table[:, x - LAP:x]
    starts = rng.integers(0, usable - STRIP, 40) + usable * rng.integers(0, 2, 40)      # never across the mirror's line
    starts = starts[np.abs(starts - last) > 70]
    cost = [float(((grain[:, s:s + LAP] - old) ** 2).mean()) for s in starts]
    s = starts[int(np.argmin(cost))]
    last = s
    new = grain[:, s:s + STRIP]
    gap = ((new[:, :LAP] - old) ** 2).sum(2)
    path = gap.copy()
    for r in range(1, len(path)):
        up = path[r - 1]
        path[r] += np.minimum(up, np.minimum(np.roll(up, 1), np.roll(up, -1)))
    c = int(path[-1].argmin())
    for r in range(len(path) - 1, -1, -1):
        if r < len(path) - 1:
            lo = max(0, c - 1)
            c = lo + int(path[r, lo:c + 2].argmin())
        a = smooth((np.arange(LAP) - c + 4) / 8)[:, None]
        table[r, x - LAP:x] = old[r] * (1 - a) + new[r, :LAP] * a
    table[:, x:x + STRIP - LAP] = new[:, LAP:]
    x += STRIP - LAP
detail = np.ones((H, W, 1), np.float32)
detail[EDGE:, :length] = table[:, :length]

# The drawn table keeps its own light and shadows and takes the wood's grain; its bright far edge is evened out first.
plain = empty.copy()
r0, r1 = EDGE - 12, EDGE + 12
ramp = ((np.arange(r0, r1) - r0) / (r1 - r0))[:, None, None]
plain[r0:r1] = plain[r0 - 1:r0] * (1 - smooth(ramp * 1.6 - .3)) + plain[r1:r1 + 1] * smooth(ramp * 1.6 - .3)
below = smooth((yy - EDGE + 3) / 6)[..., None]
drawn = plain * (1 + below * (np.clip(detail, .35, 1.8) - 1))

# Between the books both tables meet in one tone: each goes half of the way to the other.
row = slice(EDGE + 6, H)
near_photo = blur(photo[row, SX + 6:SX + 100].mean(1, keepdims=True), .1, 30)
near_drawn = blur(drawn[row, SX + 60:SX + 130].mean(1, keepdims=True), .1, 30)
half = np.ones((H, 1, 3), np.float32)
half[row] = np.sqrt(near_photo / np.maximum(near_drawn, 1e-3))
half[:EDGE + 6] = half[EDGE + 6]
half = np.clip(half, .4, 3)
drawn = drawn * half ** (smooth((xx - SX + 397) / 440)[..., None] * below)
toward = (1 - smooth((xx - SX) / 520))[..., None]
low = smooth((yy - EDGE + 260) / 420)[..., None]        # the shadow lies on the wood and climbs a little up the Synaxarium
photo = photo * (1 / half) ** (toward * low * .9)

# ---------- Together ----------
wall = smooth((xx - SX + 900) / 940)
join = smooth((xx - (SX + 4)) / 124)
mix = (wall * (1 - below[..., 0]) + join * below[..., 0])[..., None]
scene = drawn * (1 - mix) + photo * mix
# Where the candle's plate and the Bible stand on the wood.
foot = blur(np.roll(THINGS[..., 0], 10, 0), 13, 7)[..., None] * below
scene = scene * (1 - .55 * foot)
scene = scene * (1 - THINGS) + bible * THINGS

# The candle's light reaches the second book, a little.
fx, fy = (286 - CUT) * K, EDGE - (EDGE_B - 235) * K
reach = np.exp(-(((xx - fx) / 1900) ** 2 + ((yy - fy) / 1000) ** 2))[..., None] * smooth((xx - SX - 3) / 260)[..., None]
scene = scene * (1 + reach * np.float32([.42, .24, .02]))

# The Katameros: turned upright, set between the books and a little in front of them.
art = np.asarray(Image.open(ROOT / "tools" / "art" / "katameros-book.png"), np.float32) / 255
art[..., :3] *= art[..., 3:]
TALL, TURN, MID, FOOT = 1400, 4.6, 2182, 1800                   # its height, its turning, its middle and its lowest point
size = TALL / 949
turn = cv2.getRotationMatrix2D((512, 511), -TURN, size)
turn[:, 2] += [MID - 512, FOOT - TALL / 2 - 20 - 511]
art = cv2.warpAffine(art, turn, (W, H), flags=cv2.INTER_CUBIC, borderValue=(0, 0, 0, 0))
art = np.clip(art, 0, 1)
KAT = art[..., 3:]
# Its shadow: close around it on the books behind it, and wider on the wood, away from the candle.
close = blur(np.roll(KAT[..., 0], 26, 1), 34)[..., None]
wide_shadow = blur(np.roll(KAT[..., 0], (16, 90), (0, 1)), 110, 40)[..., None]
under = blur(np.roll(KAT[..., 0], 12, 0), 14, 8)[..., None] * below
scene = scene * (1 - .62 * close) * (1 - .35 * wide_shadow) * (1 - .6 * under)
# Its light: the church window of its own picture gives way to the candle on the left.
side = np.clip((xx - MID + 560) / 1120, 0, 1)[..., None]
down = np.clip((yy - FOOT + TALL) / TALL, 0, 1)[..., None]
light = (np.float32([.98, .86, .72]) * (1 - side) + np.float32([.60, .57, .58]) * side) * (1.04 - .26 * down ** 2)
body = (art[..., :3] / np.maximum(KAT, 1e-3)) ** 1.08 * light
scene = scene * (1 - KAT) + body * KAT

# A little of the same film grain over the drawing as the photograph has.
noise = blur(rng.normal(0, 1, (H, W)).astype(np.float32), .9)
scene = scene + (noise * .012 * (1 - mix[..., 0]))[..., None]

# The edges sink into the page's own color.
PAGE = np.float32([0x12, 0x0B, 0x08]) / 255
fade = np.clip(smooth((90 - xx) / 90) + smooth((xx - W + 90) / 90) + .8 * smooth((60 - yy) / 60), 0, 1)[..., None] * .6
scene = scene * (1 - fade) + PAGE * fade
front = .92 * smooth((yy - H + 170) / 150)[..., None]          # and the table's near edge, where the wood was continued
scene = scene * (1 - front) + PAGE * front
im = Image.fromarray(np.uint8(np.clip(scene, 0, 1) * 255 + .5))

OUT.mkdir(parents=True, exist_ok=True)
for width in (2400, 1600, 960):
    r = im.resize((width, round(H * width / W)), Image.LANCZOS)
    r.save(OUT / f"scene-{width}.webp", quality=82, method=6)
    if width == 1600:
        r.save(OUT / "scene-1600.jpg", quality=84, optimize=True, progressive=True)
# The picture shown with shared links is taller than the scene: the dark wall goes on above it and the page's color below it.
og = im.crop((120, 0, 4240, H)).resize((1200, round(H * 1200 / 4120)), Image.LANCZOS)
over = (630 - og.height) * 2 // 3
tall = cv2.copyMakeBorder(np.asarray(og, np.float32) / 255, over, 630 - og.height - over, 0, 0, cv2.BORDER_REPLICATE)
tall[:over + 6] = blur(tall[:over + 6], 30, 6)
ends = np.arange(630, dtype=np.float32)[:, None, None]
dim = np.clip(.8 * (1 - smooth(ends / (over + 40))) + smooth((ends - 630 + 50) / 50), 0, 1)
og = Image.fromarray(np.uint8(np.clip(tall * (1 - dim) + PAGE * dim, 0, 1) * 255 + .5))
og.save(OUT / "share.jpg", quality=86, optimize=True, progressive=True)

for name, file in (("bible", WORK / "ArabicBibleApp" / "web" / "img" / "icon-512.png"), ("synaxarium", WORK / "ArabicSynaxariumApp" / "web" / "img" / "icon-512.png"),
                   ("katameros", ROOT / "tools" / "art" / "katameros-icon.png")):
    icon = Image.open(file).convert("RGBA")
    # The Bible's icon has wide empty edges: without them both icons look the same size side by side.
    x0, y0, x1, y1 = icon.getchannel("A").point(lambda a: 255 * (a > 40)).getbbox()
    r = max(x1 - x0, y1 - y0) // 2 + 6
    icon = icon.crop(((x0 + x1) // 2 - r, (y0 + y1) // 2 - r, (x0 + x1) // 2 + r, (y0 + y1) // 2 + r))
    for s in (256,):
        icon.resize((s, s), Image.LANCZOS).save(OUT / f"{name}-{s}.png", optimize=True)

# The tab icon: the three books cut out of the scene, the Katameros in the middle, on a rounded square.
books = im.crop((MID - 850, 150, MID + 850, 1850)).resize((512, 512), Image.LANCZOS)
corner = Image.new("L", (2048, 2048), 0)
ImageDraw.Draw(corner).rounded_rectangle((0, 0, 2047, 2047), 420, fill=255)
tab = books.convert("RGBA")
tab.putalpha(corner.resize((512, 512), Image.LANCZOS))
tab.resize((192, 192), Image.LANCZOS).save(OUT / "icon-192.png", optimize=True)
books.resize((180, 180), Image.LANCZOS).save(OUT / "apple-touch-icon.png", optimize=True)
tab.resize((48, 48), Image.LANCZOS).save(ROOT / "public" / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
print(im.size, *(f"{p.name}:{p.stat().st_size // 1024}K" for p in sorted(OUT.iterdir())))
