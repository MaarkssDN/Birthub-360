# Amostragem de pixels SILAS v8 — pior contraste renderizado por título/subtítulo,
# medido nos screenshots frescos (sem interações), usando os rects do suplemento.
# O fundo atrás do texto inclui os glows atmosféricos (radial-gradient no body):
# amostra o fundo real nas faixas ao lado dos glifos e usa o extremo que PIORA o
# contraste (mais escuro no claro; mais claro no escuro).
import json, math
from PIL import Image

SUP = json.load(open('/home/hatch/workspace/Birth-Hub-360-Landing-v8/evidencias/v8/silas-v8-suplemento.json'))
BASE = '/home/hatch/workspace/Birth-Hub-360-Landing-v8/evidencias/v8/screenshots/'

def parse_rgb(s):
    p = s[s.find('(')+1:s.find(')')].split(',')
    return tuple(int(float(x)) for x in p[:3])

def lum(c):
    def f(v):
        v /= 255.0
        return v/12.92 if v <= 0.03928 else ((v+0.055)/1.055)**2.4
    return 0.2126*f(c[0]) + 0.7152*f(c[1]) + 0.0722*f(c[2])

def ratio(fg, bg):
    a, b = lum(fg), lum(bg)
    return (max(a,b)+0.05)/(min(a,b)+0.05)

def dist(a, b):
    return math.sqrt(sum((x-y)**2 for x, y in zip(a, b)))

out = {}
for theme, shot in (('light', 'silas-v8-full-1440-light-fresh.png'), ('dark', 'silas-v8-full-1440-dark-fresh.png')):
    img = Image.open(BASE + shot).convert('RGB')
    W, H = img.size
    px = img.load()
    data = SUP[theme]
    rows = []
    def sample_bg(ex0, ex1, ty0, ty1, fg, label):
        # zonas laterais ao texto, dentro do rect do elemento
        pts = []
        for y in range(max(0, int(ty0)), min(H, int(ty1) + 1), 2):
            for x in range(max(0, int(ex0)), min(W, int(ex1) + 1), 2):
                pts.append(px[x, y])
        if len(pts) < 100:
            # fallback: banda inteira excluindo pixels próximos da cor do texto
            pts = []
            for y in range(max(0, int(ty0)), min(H, int(ty1) + 1), 2):
                for x in range(max(0, int(ex0)), min(W, int(ex1) + 1), 2):
                    c = px[x, y]
                    if dist(c, fg) > 70:
                        pts.append(c)
        if not pts:
            return None
        # cor de fundo mediana; descarta outliers (outros elementos: ponto dourado
        # do .demo-note, rótulo "Inteligência" ao lado do h3) — o fundo real atrás
        # do texto é localmente uniforme; o gradiente atmosférico varia pouco
        def med_channel(i):
            s = sorted(c[i] for c in pts)
            return s[len(s) // 2]
        medc = (med_channel(0), med_channel(1), med_channel(2))
        filt = [c for c in pts if dist(c, medc) <= 60]
        use = filt if len(filt) >= 20 else pts
        ls = sorted(lum(c) for c in use)
        med = ls[len(ls) // 2]
        worst = ls[0] if theme == 'light' else ls[-1]
        return {'n': len(use), 'excluded': len(pts) - len(use), 'worst_ratio': round((max(lum(fg), worst) + 0.05) / (min(lum(fg), worst) + 0.05), 2),
                'median_ratio': round((max(lum(fg), med) + 0.05) / (min(lum(fg), med) + 0.05), 2),
                'worst_lum': round(worst, 3), 'median_lum': round(med, 3), 'median_bg': medc}
    items = []
    for it in data['headings'] + data['subs']:
        fg = parse_rgb(it['color'])
        r, t = it['rect'], it['textRect']
        # zonas: esquerda e direita do texto, dentro do rect do elemento
        res_l = sample_bg(r['x'], t['x'] - 2, t['y'], t['y'] + t['h'], fg, it.get('sel',''))
        res_r = sample_bg(t['x'] + t['w'] + 2, r['x'] + r['w'], t['y'], t['y'] + t['h'], fg, it.get('sel',''))
        cands = [x for x in (res_l, res_r) if x]
        if not cands:
            items.append({**it, 'pixel': None, 'center_offset': round(abs(t['cx'] - it['container']['cx']), 1)})
            continue
        worst = min(cands, key=lambda c: c['worst_ratio'])
        items.append({**it, 'pixel': worst, 'center_offset': round(abs(t['cx'] - it['container']['cx']), 1)})
    # linhas do h1
    h1rows = []
    for row in data['rows']:
        h1 = row['h1rect']
        for key, colkey in (('w', 'colorW'), ('t', 'colorT')):
            fg = parse_rgb(row[colkey])
            rr = row['rectW'] if key == 'w' else row['rectT']
            x0 = min(row['rectW']['x'], row['rectT']['x'])
            x1 = max(row['rectW']['x'] + row['rectW']['w'], row['rectT']['x'] + row['rectT']['w'])
            res_l = sample_bg(row['rectRow']['x'], x0 - 2, rr['y'], rr['y'] + rr['h'], fg, row['row'] + key)
            res_r = sample_bg(x1 + 2, row['rectRow']['x'] + row['rectRow']['w'], rr['y'], rr['y'] + rr['h'], fg, row['row'] + key)
            cands = [x for x in (res_l, res_r) if x]
            worst = min(cands, key=lambda c: c['worst_ratio']) if cands else None
            h1rows.append({'row': row['row'], 'part': key, 'color': row[colkey], 'pixel': worst})
        content_cx = (min(row['rectW']['x'], row['rectT']['x']) + max(row['rectW']['x'] + row['rectW']['w'], row['rectT']['x'] + row['rectT']['w'])) / 2
        h1rows.append({'row': row['row'], 'part': 'CENTER', 'center_offset': round(abs(content_cx - (h1['x'] + h1['w'] / 2)), 1)})
    plate_lum = round(lum(parse_rgb(data['plate']['bg'])), 4) if data['plate'] else None
    out[theme] = {'items': items, 'h1rows': h1rows, 'plate_lum': plate_lum, 'shot': shot, 'size': [W, H]}
    print(f"== {theme} ({W}x{H}) plate_lum={plate_lum}")
    worst_all = 99
    for it in items:
        p = it.get('pixel')
        r_ = p['worst_ratio'] if p else None
        if r_ and r_ < worst_all: worst_all = r_
        flag = '  <<<' if (r_ and r_ < 4.5) else ''
        print(f"  {str(r_):>5} med={p['median_ratio'] if p else '-':>5} ctr_off={it['center_offset']:>6}px  {it['sel']:<26} '{it['text'][:38]}'{flag}")
    for hr in h1rows:
        if hr['part'] == 'CENTER':
            print(f"  CENTER off={hr['center_offset']}px  {hr['row']}")
        else:
            p = hr['pixel']
            print(f"  {str(p['worst_ratio'] if p else '-'):>5} med={p['median_ratio'] if p else '-':>5}  h1 {hr['row']}.{hr['part']} {hr['color']}")
    print(f"  PIOR razao pixel: {worst_all}")

json.dump(out, open('/home/hatch/workspace/Birth-Hub-360-Landing-v8/evidencias/v8/silas-v8-pixels.json', 'w'), indent=2, ensure_ascii=False)
print('JSON: silas-v8-pixels.json')
