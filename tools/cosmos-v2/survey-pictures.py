"""COS-V2-17b: pictures of the survey (survey-doubtful.py): the diagram and the depth with all the stars, only the good distances, only the doubtful ones, within 100 and 300 pc; and the
share of the light the doubtful ones have in the page. Every star has the same light here (else the doubtful ones, of G 20, cannot be seen at all). The page is not touched."""
import json, os, numpy as np
from PIL import Image, ImageDraw, ImageFont
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..')); D = os.path.join(ROOT, 'tmp', 'cos-v2-17b', 'survey'); LV = os.path.join(ROOT, 'tmp', 'cos-v2-06'); OUT = os.path.join(ROOT, 'tmp', 'cos-v2-17b', 'captures', 'survey'); os.makedirs(OUT, exist_ok=True)
index = json.load(open(os.path.join(LV, 'index.json'))); info = json.load(open(os.path.join(D, 'survey.json'))); c = info['both']['columns']; B = np.memmap(os.path.join(D, 'both.f64'), dtype='<f8', mode='r').reshape(-1, len(c))
where = np.fromfile(os.path.join(D, 'stars.i32'), '<i4'); doubt = np.fromfile(os.path.join(D, 'doubtful.u8'), np.uint8); packs = [np.fromfile(os.path.join(LV, p['file']), np.uint8) for p in index['packs']]
pos = np.empty((len(where), 3), np.float32); byte_m = np.empty(len(where), np.uint8); at = 0
for b in index['blocks']:
    r = packs[b['pack']][b['starsOffset']:b['starsOffset'] + 11 * b['count']].reshape(-1, 11); q = r[:, 0:6:2].astype(np.float32) + 256 * r[:, 1:6:2].astype(np.float32); pos[at:at + b['count']] = np.array(b['center']) - b['half'] + q / 65535 * 2 * b['half']; byte_m[at:at + b['count']] = r[:, 7]; at += b['count']
have = where >= 0; w = where[have]; 
def col(n): v = np.full(len(where), np.nan); v[have] = B[w, c.index(n)]; return v
plx, g, br = col('plx'), col('g'), col('bp_rp'); dist = np.hypot(np.hypot(pos[:, 0], pos[:, 1]), pos[:, 2]); absG = g + 5 + 5 * np.log10(plx / 1000)
print('place against parallax, worst of 99.9 %:', np.nanpercentile(np.abs(dist[have] * plx[have] / 1000 - 1), 99.9))
font = lambda s: ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', s)
def paint(x, y, W, H, amber, gain):  # equal light a star, a small soft dot, L / (1 + L)
    k = (x >= 0) & (x < W) & (y >= 0) & (y < H); h = np.bincount((y[k].astype(int) * W + x[k].astype(int)), minlength=W * H).reshape(H, W).astype(float)
    s = h.copy(); s[1:] += .4 * h[:-1]; s[:-1] += .4 * h[1:]; s[:, 1:] += .4 * h[:, :-1]; s[:, :-1] += .4 * h[:, 1:]; v = s * gain; v = (v / (1 + v)) ** (1 / 2.2); tint = np.array([1, .82, .48]) if amber else np.array([.86, .9, 1]); return np.array([5, 6, 14]) + v[..., None] * (tint * 255 - np.array([5, 6, 14]))
SETS = [('toate stelele', np.ones(len(where), bool), False), ('doar distanțe bune (și cele care nu pot fi judecate)', doubt != 1, False), ('doar distanțe îndoielnice', doubt == 1, True)]
for pc in (100, 300):
    near = dist <= pc
    for kind in ('diagram', 'depth'):
        W, H = 620, 760 if kind == 'diagram' else 620; img = Image.new('RGB', (3 * W + 80, H + 110), (5, 6, 14)); dr = ImageDraw.Draw(img)
        for i, (name, m, amber) in enumerate(SETS):
            k = near & m
            if kind == 'diagram':
                k &= np.isfinite(br) & np.isfinite(absG); x = (br[k] + 1) / 7 * W; y = (absG[k] + 3) / 23 * H; gain = .5 if amber or pc == 100 else .12
            else:
                el = np.radians(28); a = pos[k]; f = np.array([np.cos(el), 0, -np.sin(el)]); u = np.array([np.sin(el), 0, np.cos(el)]); d0 = 2.7 * pc; z = a @ f + d0; x = W / 2 + (-a[:, 1]) / z * W * 1.22; y = H / 2 - (a @ u) / z * W * 1.22; gain = .35 if amber else (.12 if pc == 100 else .02)
            ox = 20 + i * (W + 20); img.paste(Image.fromarray(np.clip(paint(x, y, W, H, amber, gain), 0, 255).astype(np.uint8)), (ox, 60)); n = int((near & m).sum()); dr.text((ox, 12), name, font=font(18), fill=(238, 241, 255)); dr.text((ox, 35), f'{n:,}'.replace(',', '.') + (f' stele; {int(k.sum()):,} cu culoare'.replace(',', '.') if kind == 'diagram' else ' stele'), font=font(14), fill=(164, 171, 204)); dr.rectangle((ox, 60, ox + W, 60 + H), outline=(50, 54, 80))
            if kind == 'diagram':
                for v in range(-1, 7): dr.text((ox + (v + 1) / 7 * W + 2, 62 + H), str(v), font=font(12), fill=(164, 171, 204))
                for v in range(0, 20, 5): dr.text((ox + 4, 60 + (v + 3) / 23 * H - 8), str(v), font=font(12), fill=(164, 171, 204))
                dr.rectangle((ox + 2.5 / 7 * W, 60 + 18 / 23 * H, ox + 5 / 7 * W, 60 + 20 / 23 * H), outline=(255, 210, 122))
        dr.text((20, H + 82), ('BP−RP (orizontal), M_G (vertical); chenarul: M_G 15–17, BP−RP 1,5–4. ' if kind == 'diagram' else 'Văzut din afară, cu Soarele în centru. ') + f'Până la {pc} pc. Toate stelele au aceeași lumină; „doar îndoielnice” e desenat mai tare.', font=font(14), fill=(164, 171, 204)); img.save(os.path.join(OUT, f'{kind}-{pc}pc.png')); print(kind, pc)
flux = 10 ** (-.4 * g); print('share of the light seen from the Sun that the doubtful have:', float(np.nansum(flux[doubt == 1]) / np.nansum(flux)), 'brightest doubtful G', float(np.nanmin(g[doubt == 1])), 'median', float(np.nanmedian(g[doubt == 1])))
for t, (a, b) in enumerate([(0, 100), (100, 200), (200, 300.5)]): k = (dist >= a) & (dist < b); print(a, b, 'stars', int(k.sum()), 'doubtful', int((k & (doubt == 1)).sum()), 'not judged', int((k & (doubt == 255)).sum()))
