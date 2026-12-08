#!/usr/bin/env python3
# silas-pixels.py — amostragem de pixels das capturas de cabeçalho (Silas, auditoria v9.1).
# Para cada captura + rect do nome (do JSON lado a lado), identifica a cor de fundo
# (mediana de uma faixa sem texto) e as cores de primeiro plano dentro do rect do nome,
# e calcula o contraste WCAG de cada cor dominante contra o fundo.
# Uso: python3 silas-pixels.py <png> <json-com-nameRect>
import json, sys
from PIL import Image
from collections import Counter

def lum(rgb):
    def f(c):
        c /= 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = rgb
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)

def ratio(fg, bg):
    l1, l2 = lum(fg), lum(bg)
    a, c = max(l1, l2), min(l1, l2)
    return (a + 0.05) / (c + 0.05)

def dist(a, b):
    return sum((x - y) ** 2 for x, y in zip(a, b)) ** 0.5

png_path, json_path = sys.argv[1], sys.argv[2]
meta = json.load(open(json_path))
img = Image.open(png_path).convert('RGB')
W, H = img.size
nr = meta['nameRect']  # x,y,w,h em px CSS; screenshot scale 1, clip y=0
x0, y0 = int(nr['x']), int(nr['y'])
x1, y1 = int(nr['x'] + nr['w']), int(nr['y'] + nr['h'])
# fundo: faixa à direita do nome (sem texto) na mesma altura
bg_box = (min(x1 + 15, W - 40), y0 + 2, min(x1 + 55, W - 1), y1 - 2)
bg_pixels = [img.getpixel((x, y)) for x in range(bg_box[0], bg_box[2]) for y in range(bg_box[1], bg_box[3])]
bg = Counter(bg_pixels).most_common(1)[0][0]
# primeiro plano: pixels do rect do nome distantes do fundo
fg = Counter()
for y in range(max(y0, 0), min(y1, H)):
    for x in range(max(x0, 0), min(x1, W)):
        p = img.getpixel((x, y))
        if dist(p, bg) > 60:
            fg[(p[0] // 16 * 16, p[1] // 16 * 16, p[2] // 16 * 16)] += 1
top = fg.most_common(6)
print(f"arquivo={png_path} tamanho={W}x{H}")
print(f"fundo amostrado=#{bg[0]:02X}{bg[1]:02X}{bg[2]:02X} (n={len(bg_pixels)})")
print(f"rect nome x={x0} y={y0} w={nr['w']} h={nr['h']}")
for color, n in top:
    # cor representativa: média dos pixels do balde — aproxima pelo centro do balde +8
    rep = (color[0] + 8, color[1] + 8, color[2] + 8)
    print(f"  cor ~#{rep[0]:02X}{rep[1]:02X}{rep[2]:02X} pixels={n} contraste={ratio(rep, bg):.2f}:1")
print(f"total pixels de texto no rect: {sum(fg.values())}")
