"""Draws the site's pictures from the two programs' own artwork (needs Pillow, numpy and opencv-python):
   the joined scene (Bible and candle + Synaxarium and hourglass), the picture shown with shared links, and the icons.
   Run:  python tools/make_images.py

   The scene is one table under one light, not two pictures side by side:
   - both table edges lie on one line, and the Bible is drawn a tenth taller than the Synaxarium;
   - the photograph's wood grain is continued under the Bible and the candle, which keep their own light and shadows;
   - the walls fade into each other behind the Bible, where the change cannot be seen;
   - the candle warms the wood and the near side of the Synaxarium, and the Bible's shadow falls between the books."""
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT.parent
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
SX = 1897                     # where the photograph starts
W, H = SX + 1770, TOP + 1770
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
THINGS = np.maximum(BOOK, CANDLE)

# ---------- The photograph on the full canvas ----------
square = read(DESIGN_S / "synaxarium_square_1770.png")
photo = cv2.warpAffine(square, np.float32([[1, 0, SX], [0, 1, TOP]]), (W, H), borderMode=cv2.BORDER_REPLICATE)
photo[:TOP + 40] = blur(photo[:TOP + 40], 14)

# ---------- One table: the photograph's wood grain, continued to the left ----------
# Taken from the open wood beside the hourglass, without its light, and laid in overlapping strips cut where they agree best.
sixteen = read(DESIGN_S / "synaxarium_16x9.png")
wood = sixteen[1530 - (H - EDGE):, 2262:]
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
plain = bible.copy()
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
drawn = drawn * half ** (smooth((xx - 1500) / 440)[..., None] * below)
toward = (1 - smooth((xx - SX) / 520))[..., None]
low = smooth((yy - EDGE + 260) / 420)[..., None]        # the shadow lies on the wood and climbs a little up the Synaxarium
photo = photo * (1 / half) ** (toward * low * .9)

# ---------- Together ----------
wall = smooth((xx - 1180) / 860)
join = smooth((xx - (SX + 4)) / 124)
mix = (wall * (1 - below[..., 0]) + join * below[..., 0])[..., None]
scene = drawn * (1 - mix) + photo * mix
# Where the candle's plate and the Bible stand on the wood.
foot = blur(np.roll(THINGS[..., 0], 10, 0), 13, 7)[..., None] * below
scene = scene * (1 - .55 * foot)
scene = scene * (1 - THINGS) + bible * THINGS

# The candle's light reaches the second book, a little.
fx, fy = (286 - CUT) * K, EDGE - (EDGE_B - 235) * K
reach = np.exp(-(((xx - fx) / 1900) ** 2 + ((yy - fy) / 1000) ** 2))[..., None] * smooth((xx - 1900) / 260)[..., None]
scene = scene * (1 + reach * np.float32([.42, .24, .02]))

# A little of the same film grain over the drawing as the photograph has.
noise = blur(rng.normal(0, 1, (H, W)).astype(np.float32), .9)
scene = scene + (noise * .012 * (1 - mix[..., 0]))[..., None]

# The edges sink into the page's own color.
PAGE = np.float32([0x12, 0x0B, 0x08]) / 255
fade = np.clip(smooth((90 - xx) / 90) + smooth((xx - W + 90) / 90) + .8 * smooth((60 - yy) / 60), 0, 1)[..., None] * .6
scene = scene * (1 - fade) + PAGE * fade
im = Image.fromarray(np.uint8(np.clip(scene, 0, 1) * 255 + .5))

OUT.mkdir(parents=True, exist_ok=True)
for width in (2400, 1600, 960):
    r = im.resize((width, round(H * width / W)), Image.LANCZOS)
    r.save(OUT / f"scene-{width}.webp", quality=82, method=6)
    if width == 1600:
        r.save(OUT / "scene-1600.jpg", quality=84, optimize=True, progressive=True)
og = im.resize((1200, round(H * 1200 / W)), Image.LANCZOS)
top = max(0, og.height - 630)
og = og.crop((0, top // 2, 1200, top // 2 + 630)) if og.height >= 630 else og.resize((round(og.width * 630 / og.height), 630), Image.LANCZOS)
if og.width > 1200:
    x = (og.width - 1200) // 2
    og = og.crop((x, 0, x + 1200, 630))
og.save(OUT / "share.jpg", quality=86, optimize=True, progressive=True)

for name, folder in (("bible", "ArabicBibleApp"), ("synaxarium", "ArabicSynaxariumApp")):
    icon = Image.open(WORK / folder / "web" / "img" / "icon-512.png").convert("RGBA")
    # The Bible's icon has wide empty edges: without them both icons look the same size side by side.
    x0, y0, x1, y1 = icon.getchannel("A").point(lambda a: 255 * (a > 40)).getbbox()
    r = max(x1 - x0, y1 - y0) // 2 + 6
    icon = icon.crop(((x0 + x1) // 2 - r, (y0 + y1) // 2 - r, (x0 + x1) // 2 + r, (y0 + y1) // 2 + r))
    for s in (256,):
        icon.resize((s, s), Image.LANCZOS).save(OUT / f"{name}-{s}.png", optimize=True)

# The tab icon: the two books cut out of the scene, on a rounded square.
x0 = round((437 - CUT) * K) + 90
side = min(H - 170, W - x0)
books = im.crop((x0, 150, x0 + side, 150 + side)).resize((512, 512), Image.LANCZOS)
corner = Image.new("L", (2048, 2048), 0)
ImageDraw.Draw(corner).rounded_rectangle((0, 0, 2047, 2047), 420, fill=255)
tab = books.convert("RGBA")
tab.putalpha(corner.resize((512, 512), Image.LANCZOS))
tab.resize((192, 192), Image.LANCZOS).save(OUT / "icon-192.png", optimize=True)
books.resize((180, 180), Image.LANCZOS).save(OUT / "apple-touch-icon.png", optimize=True)
tab.resize((48, 48), Image.LANCZOS).save(ROOT / "public" / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
print(im.size, *(f"{p.name}:{p.stat().st_size // 1024}K" for p in sorted(OUT.iterdir())))
