"""Écrit les icônes de lancement, iPhone et Android : le S de web/public/logo.svg, blanc sur bleu nuit."""
import json, math, pathlib
from PIL import Image, ImageDraw
A = pathlib.Path(__file__).resolve().parents[1]
FOND, N = (10, 20, 48), 4096

def dessine(part, rond=False):
    """Le logo, large de [part] de l'image. Android d'avant la version 8 ne découpe rien : l'icône y est ronde."""
    i = Image.new("RGBA", (N, N), (0, 0, 0, 0) if rond else FOND + (255,)); d = ImageDraw.Draw(i)
    if rond: d.ellipse((0, 0, N - 1, N - 1), fill=FOND + (255,))
    k = N * part / 100; o = (N - 100 * k) / 2; p = lambda x, y: (o + x * k, o + y * k)
    arc = lambda cx, cy, de, a: [(cx + 14 * math.cos(math.radians(t)), cy + 14 * math.sin(math.radians(t))) for t in range(de, a, 1 if a > de else -1)]
    trace = [(77, 22), (37.5, 22), *arc(37.5, 36, 270, 90), (62.5, 50), *arc(62.5, 64, -90, 90), (47, 78)]
    for x, y in [trace[0], trace[-1]]: d.ellipse((*p(x - 6.5, y - 6.5), *p(x + 6.5, y + 6.5)), fill="white")
    # Des disques le long du tracé : un trait rond, sans couture.
    for (x, y), (u, v) in zip(trace, trace[1:]):
        n = max(1, int(math.hypot(u - x, v - y) * 12))
        for j in range(n + 1):
            a, b = x + (u - x) * j / n, y + (v - y) * j / n
            d.ellipse((*p(a - 6.5, b - 6.5), *p(a + 6.5, b + 6.5)), fill="white")
    d.ellipse((*p(17.5, 72), *p(29.5, 84)), fill="white")
    return i

plein, rond = dessine(.62).convert("RGB"), dessine(.56, rond=True)
ios = A / "ios/Runner/Assets.xcassets/AppIcon.appiconset"
for x in json.loads((ios / "Contents.json").read_text())["images"]:
    t = round(float(x["size"].split("x")[0]) * int(x["scale"][0]))
    plein.resize((t, t), Image.LANCZOS).save(ios / x["filename"], optimize=True)
res = A / "android/app/src/main/res"
for nom, t in dict(m=48, h=72, xh=96, xxh=144, xxxh=192).items():
    rond.resize((t, t), Image.LANCZOS).save(res / f"mipmap-{nom}dpi/ic_launcher.png", optimize=True)
