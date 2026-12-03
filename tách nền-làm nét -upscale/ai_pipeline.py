"""CPU GIF reconstruction pipeline. All working masks use source coordinates."""
import argparse
import json
import math
import os
import tempfile
import traceback
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageSequence
from pymatting import estimate_alpha_cf, estimate_foreground_ml

STAGES = ["Extract", "Hybrid mask", "Alpha matting", "Color reconstruction",
          "Temporal alpha", "Quality gate", "Texture restoration", "Adaptive fusion", "Final export"]


def stage(number, i, count):
    print(f"{number}/9 {STAGES[number-1]} | {i+1}/{count}", flush=True)


def session(path):
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = min(4, os.cpu_count() or 1)
    return ort.InferenceSession(str(path), opts, providers=["CPUExecutionProvider"])


def infer(model, rgb):
    tensor = np.ascontiguousarray(rgb.transpose(2, 0, 1)[None], dtype=np.float32)
    return model.run([model.get_outputs()[0].name], {model.get_inputs()[0].name: tensor})[0][0]


def hybrid(rgb, opacity, model, tolerance, magenta, prefer_chroma=False):
    h, w = opacity.shape
    border = np.zeros((h, w), bool)
    border[[0, -1], :] = True
    border[:, [0, -1]] = True
    opaque = opacity > .95
    samples = rgb[border & opaque]
    transparent_bg = (border & opaque).sum() < border.sum() * .4
    if transparent_bg:
        key = opacity
        bg = np.zeros(3)
    else:
        if magenta:
            samples = samples[np.minimum(samples[:, 0], samples[:, 2]) > samples[:, 1]+.08]
            if not len(samples):
                raise ValueError("No magenta background on the border")
        bg = np.median(samples, axis=0)
        dist = np.linalg.norm(rgb-bg, axis=2)*255
        if min(bg[0], bg[2])-bg[1] > .25:
            pink = np.minimum(rgb[:,:,0], rgb[:,:,2])-rgb[:,:,1] > .25
            shade = np.maximum(abs(rgb[:,:,0]-bg[0]), abs(rgb[:,:,2]-bg[2]))
            hue = abs(rgb[:,:,0]-rgb[:,:,2]-(bg[0]-bg[2]))
            alt = 255*(shade + .5*hue + .25*np.maximum(0, rgb[:,:,1]-bg[1]))
            dist = np.where(pink, np.minimum(dist, alt), dist)
        key = np.clip((dist-tolerance*.8)/max(18,tolerance), 0, 1)
    net = cv2.resize(rgb, (1024, 1024)) / max(rgb.max(), .001)
    net -= np.array([.485,.456,.406], np.float32)
    mask = infer(model, net)[0]
    mask = cv2.resize((mask-mask.min())/max(np.ptp(mask), 1e-6), (w,h))
    # Keep fine details connected to a detected character, discard isolated noise.
    support = ((key>.08) & opaque).astype(np.uint8)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(support, connectivity=8)
    votes = np.bincount(labels[mask>.30], minlength=n)
    keep = (votes>0) & (stats[:,cv2.CC_STAT_AREA]>=3)
    keep[0] = False
    core = keep[labels] & (key>.8)
    fg = cv2.erode(core.astype(np.uint8), np.ones((3,3),np.uint8)).astype(bool)
    fg |= core & (mask>.8)
    trimap = np.zeros((h,w), np.float64)
    trimap[keep[labels]] = .5
    trimap[fg] = 1
    # Non-character effects can have zero ISNet votes despite a reliable key.
    solid_pink = min(bg[0],bg[2])-bg[1] > .25 and np.mean(key[border]<.08) > .95
    chroma = solid_pink and (prefer_chroma or not fg.any() or not np.any((mask>.9)&core))
    if chroma:
        keep = stats[:,cv2.CC_STAT_AREA]>=3
        keep[0] = False
        support = keep[labels]
        trimap.fill(0)
        trimap[support] = .5
        trimap[support & (key>.85)] = 1
    return trimap, bg, key, mask, chroma


def motion(current, previous):
    flow = cv2.calcOpticalFlowFarneback(current, previous, None,.5,3,15,3,5,1.2,0)
    yy, xx = np.indices(current.shape, dtype=np.float32)
    return flow + np.stack([xx,yy],axis=-1)


def warp(arr, coords):
    return cv2.remap(arr, coords, None, cv2.INTER_LINEAR)


def asbyte(a):
    return np.rint(255*np.clip(a,0,1)).astype(np.uint8)


def restore(model, src, scale):
    h,w = src.shape[:2]
    result = np.empty((h*scale,w*scale,3), np.float32)
    for y in range(0,h,128):
        for x in range(0,w,128):
            t,l = max(0,y-16), max(0,x-16)
            b,r = min(h,y+128),min(w,x+128)
            tile = src[t:b+16,l:r+16]
            sr = infer(model,tile).transpose(1,2,0)
            core = sr[(y-t)*4:(b-t)*4,(x-l)*4:(r-l)*4]
            result[y*scale:b*scale,x*scale:r*scale] = cv2.resize(core, ((r-x)*scale,(b-y)*scale),interpolation=cv2.INTER_AREA)
    return result


def run(args, tmp):
    out = args.output
    out.mkdir(parents=True,exist_ok=False)
    mask_model = session(args.cache/'isnet.onnx')
    boxes, frames, checks = [], [], []
    prev_gray = prev_alpha = None
    prefer_chroma = False
    with Image.open(args.source) as gif:
        count = gif.n_frames
        w,h = gif.size
        for i,frame in enumerate(ImageSequence.Iterator(gif)):
            stage(1,i,count)
            rgba = np.asarray(frame.convert("RGBA"), np.float32)/255
            rgb, op = rgba[:,:,:3], rgba[:,:,3]
            stage(2,i,count)
            tri,bg,key,semantic,chroma = hybrid(rgb,op,mask_model,args.tolerance,args.magenta,prefer_chroma)
            prefer_chroma |= chroma
            stage(3,i,count)
            if (not chroma and not np.any(tri==1)) or not np.any(tri==0):
                (out/'qa.json').write_text(json.dumps(dict(passed=False,frame=i+1,error="Missing foreground or background seeds")))
                raise ValueError(f"Frame {i+1}: missing foreground or background seeds")
            if chroma:
                alpha = np.where(tri>0,key,0).astype(float)
            else:
                alpha = estimate_alpha_cf(rgb.astype(float),tri) if np.any(tri==.5) else tri.copy()
            alpha = np.minimum(alpha,op)
            stage(4,i,count)
            # Invert the local background mixture and regularize low-coverage colors.
            fg = estimate_foreground_ml(rgb.astype(float),alpha) if alpha.any() else rgb
            weight = (.4*alpha*(1-alpha))[:,:,None]
            unmixed = np.clip((rgb-(1-alpha[:,:,None])*bg)/np.maximum(.1,alpha[:,:,None]),0,1)
            fg = fg*(1-weight)+unmixed*weight
            stage(5,i,count)
            gray = cv2.cvtColor(asbyte(rgb),cv2.COLOR_RGB2GRAY)
            alpha = alpha.astype(np.float32)
            if prev_gray is not None:
                coords = motion(gray,prev_gray)
                old = warp(prev_alpha,coords)
                consistent = (abs(old-alpha)<.2) & (cv2.absdiff(gray,warp(prev_gray,coords))<15)
                alpha += .25*consistent*(tri==.5)*(old-alpha)
            prev_gray,prev_alpha = gray,alpha
            stage(6,i,count)
            area = float(np.mean(alpha>.1))
            # Check disagreements with independent high-confidence ISNet pixels.
            subject = (semantic>.9) & (key>.65) & (op>.95)
            if chroma:
                subject = (tri==1)
            retained = float(alpha[subject].mean()) if subject.any() else 0.
            suspicious = (semantic<.05) & (key<.55) & (alpha>.3)
            leak = float(suspicious.sum()/max(1,(alpha>.3).sum()))
            ok = 0<area<.995 and retained>.65 and leak<.035 and np.isfinite(fg).all()
            if chroma:
                leak = float(alpha[key<.03].mean()) if np.any(key<.03) else 1.
                ok = area<.995 and leak<.035 and (not subject.any() or retained>.65) and np.isfinite(fg).all()
            checks.append(dict(frame=i+1,coverage=area,backgroundLeak=leak,
                               foregroundRetention=retained,maskMode='chroma' if chroma else 'hybrid',passed=bool(ok)))
            (out/'qa.json').write_text(json.dumps(dict(passed=bool(ok),frames=checks),indent=2))
            if not ok:
                raise ValueError(f"Frame {i+1} failed quality gate; see qa.json")
            yy,xx = np.where(alpha>.03)
            if xx.size:
                boxes.append((xx.min(),yy.min(),xx.max()+1,yy.max()+1))
            np.savez(tmp/f'{i}.npz',fg=asbyte(fg),alpha=asbyte(alpha),gray=gray)
            frames.append(dict(file=f'frames/frame_{i+1:04}.png',durationMs=frame.info.get('duration',100)))
    del mask_model
    if not boxes:
        (out/'qa.json').write_text(json.dumps(dict(passed=False,error="All frames are transparent",frames=checks)))
        raise ValueError("All frames are transparent")
    sr = session(args.cache/'sr.onnx')
    x,y = np.min(boxes,axis=0)[:2]
    r,b = np.max(boxes,axis=0)[2:]
    x,y,r,b = map(int,(x,y,r,b))
    pivot = ((x+r)/2,b)
    x,y,r,b = max(0,x-2),max(0,y-2),min(w,r+2),min(h,b+2)
    scale = args.scale
    size = ((r-x)*scale,(b-y)*scale)
    (out/'frames').mkdir()
    prev_gray = prev_tex = None
    # Page atlases to bound the sheet allocation.
    cols = max(1,min(math.ceil(math.sqrt(count)),4096//size[0]))
    rows = max(1,4096//size[1])
    for i,f in enumerate(frames):
        stage(7,i,count)
        with np.load(tmp/f'{i}.npz') as data:
            fg = data['fg'][y:b,x:r]
            alpha = data['alpha'][y:b,x:r]
            gray = data['gray'][y:b,x:r]
        smooth = cv2.bilateralFilter(fg,5,15,3).astype(np.float32)/255
        base = cv2.resize(fg.astype(np.float32)/255,size,interpolation=cv2.INTER_CUBIC)
        ai = restore(sr,smooth,scale)
        stage(8,i,count)
        lines = cv2.Canny(fg,50,120).astype(np.float32)/255
        edge = cv2.resize(cv2.GaussianBlur(lines,(3,3),0),size)[:,:,None]
        texture = base + (.45-.3*edge)*(ai-base)
        texture += np.clip(texture-cv2.GaussianBlur(texture,(3,3),0),-.05,.05)*args.sharpen/100
        if prev_gray is not None:
            coords = motion(gray,prev_gray)
            stable = cv2.absdiff(gray,warp(prev_gray,coords))<12
            # Upsample the displacement, then add destination coordinates.
            grid = np.indices(gray.shape,dtype=np.float32)[::-1].transpose(1,2,0)
            displacement = cv2.resize(coords-grid,size)*scale
            dest = np.indices(texture.shape[:2],dtype=np.float32)[::-1].transpose(1,2,0)
            old = warp(prev_tex,dest+displacement)
            close = np.max(abs(old-texture),axis=2)<.1
            texture += (.18*close*cv2.resize(stable.astype(np.float32),size))[:,:,None]*(old-texture)
        prev_tex,prev_gray = texture,gray
        stage(9,i,count)
        a = cv2.resize(alpha,size,interpolation=cv2.INTER_LINEAR)
        color = asbyte(texture)
        color[a==0] = 0
        pic = Image.fromarray(np.dstack((color,a)))
        pic.save(out/f['file'])
        slot = i%(cols*rows)
        if slot==0:
            atlas = Image.new('RGBA',(cols*size[0],min(rows,math.ceil((count-i)/cols))*size[1]))
        left,top = slot%cols*size[0],slot//cols*size[1]
        atlas.paste(pic,(left,top))
        sheet = f'atlas_{i//(cols*rows)+1:03}.png'
        f.update(atlas=sheet,rect=[left,top,*size])
        if slot+1==cols*rows or i==count-1:
            atlas.save(out/sheet)
    meta = dict(frameCount=count,width=size[0],height=size[1],sourceSize=dict(width=w,height=h),
                sourceCrop=dict(x=x,y=y,width=r-x,height=b-y),
                pivot=dict(x=(pivot[0]-x)*scale,y=(pivot[1]-y)*scale),frames=frames)
    (out/'animation.json').write_text(json.dumps(meta,indent=2))
    preview = Path(__file__).with_name('ai-preview.html').read_text(encoding='utf-8')
    (out/'preview.html').write_text(preview.replace('__FRAMES__',json.dumps(frames)),encoding='utf-8')


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    for name in ('source','output','cache'):
        p.add_argument(name,type=Path)
    p.add_argument('--scale',type=int,choices=range(1,5),default=2)
    p.add_argument('--tolerance',type=int,default=48)
    p.add_argument('--sharpen',type=int,default=85)
    p.add_argument('--magenta',action='store_true')
    args = p.parse_args()
    try:
        with tempfile.TemporaryDirectory() as folder:
            run(args,Path(folder))
    except Exception as exc:
        if args.output.is_dir():
            (args.output/'error.log').write_text(traceback.format_exc(),encoding='utf-8')
        raise SystemExit(str(exc))

