import { shadeAtlas } from './AtlasShader'

type Stamp = 'slash'|'molten'|'fracture'|'crystals'|'blood'|'filament'|'soot'|'mist'
type Ease = 'out'|'in'|'steady'
type Blend = 'source-over'|'screen'|'lighter'
interface Layer {
  stamp: Stamp
  pass: 'ground'|'air'
  from: number
  until: number
  scale: readonly [number,number]
  opacity: number
  aspect: number
  spin: number
  offset: number
  blend: Blend
  ease: Ease
  detail: number
}

const layer = (stamp:Stamp,pass:Layer['pass'],from:number,until:number,min:number,max:number,
  opacity:number,aspect:number,spin=0,offset=0,blend:Blend='source-over',ease:Ease='out',detail=0): Layer =>
  ({stamp,pass,from,until,scale:[min,max],opacity,aspect,spin,offset,blend,ease,detail})

export const combatLayers = {
  swipe: [
    layer('slash','air',0,.86,.83,1.4,.91,.62,0,0,'screen'),
    layer('filament','air',.08,.8,.55,1.5,.3,.64,0,0,'lighter','out',2),
  ],
  fire: [
    layer('fracture','ground',0,1,.75,1.95,.80,.61,0,0,'source-over','out'),
    layer('soot','ground',.065,1,.95,2.6,.54,.62,.19,0,'source-over','out',1),
    layer('molten','air',0,.37,.65,1.82,.98,.76,.12,-.12,'screen'),
    layer('slash','air',0,.19,.4,2,.60,.40,-.8,-.07,'lighter','out',1),
    layer('soot','air',.13,.84,.75,1.6,.63,.86,-.5,-.51,'source-over','out',1),
  ],
  shock: [
    layer('fracture','ground',0,.88,.66,1.55,.40,.54,0,0,'screen','out',1),
    layer('filament','air',0,.92,.84,1.63,.93,.67,0,0,'screen'),
    layer('slash','air',0,.42,.42,1.3,.65,.68,2,0,'lighter','out',1),
  ],
  frost: [
    layer('mist','ground',.02,.95,.72,1.91,.52,.63,0,0,'screen','out',1),
    layer('crystals','air',0,1,1.1,1.62,.96,.86,.22,-.08,'source-over'),
    layer('filament','air',.08,.55,.62,1.85,.32,.57,0,0,'screen','out',2),
  ],
  blood: [
    layer('blood','ground',0,1,.72,1.62,.60,.45,-1.3,0,'source-over'),
    layer('blood','air',.02,.87,1.1,1.65,.91,.67,1.47,-.17,'screen'),
    layer('soot','air',.16,1,1,1.52,.40,.83,-.3,-.48,'source-over','out',1),
  ],
  chain: [
    layer('filament','air',0,.7,.62,1.82,.73,.59,.6,0,'screen'),
    layer('fracture','ground',.06,.84,.81,1.81,.56,.71,0,0,'source-over','out',1),
  ],
  stone: [
    layer('fracture','ground',0,1,.84,1.43,.58,.67,0,0,'source-over'),
    layer('soot','air',.02,.94,.65,1.5,.63,.7,.71,-.24,'source-over','out',1),
    layer('slash','air',0,.32,.42,1.5,.49,.83,0,0,'screen'),
  ],
  soul: [
    layer('mist','air',0,.96,.47,1.61,.60,.87,.31,-.24,'screen'),
    layer('slash','air',0,.27,.45,1.42,.63,.68,0,0,'screen'),
  ],
} as const

type Preset = keyof typeof combatLayers
const stamps: Stamp[] = ['slash','molten','fracture','crystals','blood','filament','soot','mist']
const tile = 160
const tau = Math.PI*2
const atlasIndex = Object.fromEntries(stamps.map((name,i)=>[name,i])) as Record<Stamp,number>

function rng(seed: number) {
  return () => ((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
}

function makeAtlas() {
  const canvas=document.createElement('canvas')
  canvas.width=tile*stamps.length;canvas.height=tile
  const c=canvas.getContext('2d')!
  for(const [slot, stamp] of stamps.entries()){
    const random=rng(510+slot*49)
    c.save()
    c.translate(slot*tile+tile/2,tile/2)
    c.beginPath();c.rect(-tile/2+2,-tile/2+2,tile-4,tile-4);c.clip()
    c.lineCap='round';c.lineJoin='round'
    if(stamp==='soot'||stamp==='mist'){
      for(let i=0;i<43;i++){
        const angle=random()*tau,radius=random()*48
        const x=Math.cos(angle)*radius,y=Math.sin(angle)*radius*.78
        const size=9+random()*20
        const falloff=c.createRadialGradient(x,y,1,x,y,size)
        falloff.addColorStop(0,stamp==='soot'?'#45303e39':'#9bbfff30')
        falloff.addColorStop(.55,stamp==='soot'?'#21172121':'#527cdb1b')
        falloff.addColorStop(1,'#ffffff00')
        c.fillStyle=falloff;c.fillRect(x-size,y-size,size*2,size*2)
      }
    }else if(stamp==='crystals'){
      for(let i=0;i<13;i++){
        const x=(random()-.5)*101, y=24+random()*18
        const h=14+random()*60,w=5+random()*10,bend=(random()-.5)*27
        c.beginPath();c.moveTo(x-w,y);c.lineTo(x+bend,y-h);c.lineTo(x+bend+w,y-h*.67)
        c.lineTo(x+w*.82,y-2);c.closePath()
        c.fillStyle=i%2?'#315a9dc7':'#73d7eeae';c.fill()
        c.strokeStyle='#b6edffba';c.lineWidth=.9;c.stroke()
        c.beginPath();c.moveTo(x-w,y);c.lineTo(x+bend,y-h);c.lineTo(x+w*.18,y);c.closePath()
        c.fillStyle='#ccfbffc4';c.fill()
        c.beginPath();c.moveTo(x+bend,y-h);c.lineTo(x+bend+w,y-h*.67);c.lineTo(x+bend*.76,y-h*.64)
        c.fillStyle='#f2ffffe7';c.fill()
      }
    }else if(stamp==='molten'){
      for(let i=0;i<25;i++){
        const a=random()*tau,r=16+random()*54
        const x=Math.cos(a)*r,y=Math.sin(a)*r*.93
        c.beginPath();c.moveTo(x*.14,y*.14);c.quadraticCurveTo(x*.56-y*.12,y*.46+x*.12,x,y)
        c.quadraticCurveTo(x*.6+y*.11,y*.52-x*.11,x*.14,y*.14)
        c.fillStyle=i%3===0?'#ff8b2cda':'#aa292aa9';c.fill()
        c.beginPath();c.moveTo(x*.14,y*.14);c.quadraticCurveTo(x*.56-y*.1,y*.46+x*.1,x*.88,y*.88)
        c.strokeStyle=i%3===0?'#fff0bcdf':'#fcb95cb0';c.lineWidth=1+random()*2;c.stroke()
      }
      c.fillStyle='#fff7cbed'
      c.beginPath();c.moveTo(-11,2);c.lineTo(-7,-9);c.lineTo(4,-7);c.lineTo(13,-2);c.lineTo(4,10);c.closePath();c.fill()
    }else if(stamp==='blood'||stamp==='slash'){
      const blood=stamp==='blood'
      for(let i=0;i<(blood?4:3);i++){
        c.rotate(blood?1.41:.39)
        const fy=blood?1:.72
        c.beginPath();c.moveTo(-71,20*fy)
        c.bezierCurveTo(-48,-35*fy,7,-61*fy,60,-38*fy)
        c.bezierCurveTo(76,-28*fy,63,11*fy,28,17*fy)
        c.bezierCurveTo(57,7*fy,64,-21*fy,48,-26*fy)
        c.bezierCurveTo(2,-43*fy,-39,-26*fy,-71,20*fy)
        c.fillStyle=blood?'#57112bd9':'#8b2958a8';c.fill()
        c.strokeStyle=blood?'#ac1d57b8':'#eb6b97a8';c.lineWidth=2.6;c.stroke()
        c.beginPath();c.moveTo(-59,2*fy);c.bezierCurveTo(-31,-38*fy,13,-53*fy,57,-35*fy)
        c.strokeStyle=blood?'#f583b1d9':'#ffe2a7e8';c.lineWidth=blood?1.7:2.7;c.stroke()
      }
      for(let i=0;i<13;i++){
        const angle=random()*tau,r=23+random()*48
        const x=Math.cos(angle)*r,y=Math.sin(angle)*r, radius=1+random()*2.6
        c.beginPath();c.ellipse(x,y,radius*1.5,radius,angle,0,tau)
        c.fillStyle=blood?'#cf3567a0':'#ffd6a2a0';c.fill()
      }
    }else{
      const electric=stamp==='filament'
      for(let i=0;i<9;i++){
        const a=i*tau/9+random()*.38, dx=Math.cos(a),dy=Math.sin(a),end=37+random()*35
        let x=0,y=0
        c.beginPath()
        for(let j=1;j<=6;j++){
          const distance=(j-1)*end/5
          const jitter=j===1?0:(random()-.5)*19
          x=dx*distance-dy*jitter;y=dy*distance+dx*jitter;c.lineTo(x,y)
        }
        c.strokeStyle=electric?'#326cf394':'#160b13ce';c.lineWidth=electric?5:4.2;c.stroke()
        c.strokeStyle=electric?'#84c9ffe2':'#d45b2dac';c.lineWidth=electric?2:1.5;c.stroke()
        if(electric){c.strokeStyle='#ecfaff';c.lineWidth=.85;c.stroke()}
        c.beginPath();c.moveTo(x*.52,y*.52);c.lineTo(x*.6-dy*11,y*.6+dx*11);c.lineTo(x*.81-dy*18,y*.81+dx*18)
        c.strokeStyle=electric?'#94d0ffad':'#b047289e';c.lineWidth=1;c.stroke()
      }
    }
    c.restore()
  }
  return shadeAtlas(canvas)
}

export class CombatLayers {
  private readonly atlas = makeAtlas()
  constructor(private readonly c:CanvasRenderingContext2D) {}
  private stamp(type:Stamp,x:number,y:number,width:number,height:number) {
    this.c.drawImage(this.atlas,atlasIndex[type]*tile,0,tile,tile,x-width/2,y-height/2,width,height)
  }
  draw(preset:Preset,pass:Layer['pass'],x:number,y:number,size:number,progress:number,seed:number,detail:number,reduced:boolean) {
    const c=this.c
    for(const look of combatLayers[preset]){
      if(look.pass!==pass||progress<look.from||progress>=look.until||look.detail>detail)continue
      const t=(progress-look.from)/(look.until-look.from)
      const ease=look.ease==='out'?1-(1-t)**3:look.ease==='in'?t*t:t
      const radius=size*(look.scale[0]+(look.scale[1]-look.scale[0])*ease)
      const attack=look.from===0?1:Math.min(1,t*8)
      const opacity=look.opacity*attack*(1-t)**(look.pass==='ground'?1:1.38)
      c.save()
      c.translate(x,y+size*look.offset*ease)
      c.rotate((look.pass==='ground'?seed*.21:seed)+look.spin*ease)
      c.globalAlpha=opacity*(reduced?.62:1)
      c.globalCompositeOperation=reduced?'source-over':look.blend
      this.stamp(look.stamp,0,0,radius*2,radius*2*look.aspect)
      c.restore()
    }
  }
  meteor(x:number,y:number,charge:number,detail:number) {
    const c=this.c
    c.save();c.translate(x,y);c.rotate(-.40)
    if(detail){
      c.globalAlpha=.60;this.stamp('soot',0,-64,74,157)
      c.globalAlpha=.70;this.stamp('molten',0,-38,68,128)
    }
    // Broad dark envelope, saturated returning flame, tapered central seam.
    const tail=60+charge*41
    c.globalAlpha=.9
    c.beginPath();c.moveTo(-20,6)
    c.bezierCurveTo(-31,-30,13,-52,-13,-tail)
    c.bezierCurveTo(9,-tail*.8,26,-41,20,-8)
    c.quadraticCurveTo(16,16,-20,6);c.closePath()
    c.fillStyle='#8c2529';c.fill()
    c.beginPath();c.moveTo(-10,5)
    c.bezierCurveTo(-17,-27,21,-37,-4,-tail*.87)
    c.bezierCurveTo(15,-tail*.62,12,-23,10,-4)
    c.closePath();c.fillStyle='#f17b38';c.fill()
    c.beginPath();c.moveTo(-3,3);c.quadraticCurveTo(-3,-16,5,-25)
    c.quadraticCurveTo(9,-42,0,-tail*.63)
    c.quadraticCurveTo(15,-34,6,-12);c.lineTo(5,4);c.closePath()
    c.fillStyle='#ffdc9e';c.fill()
    c.globalAlpha=1
    c.fillStyle='#300e14';c.strokeStyle='#e77b3a';c.lineWidth=1.7
    c.beginPath();c.moveTo(-15,-16);c.lineTo(-4,-19);c.lineTo(10,-16);c.lineTo(17,-5)
    c.lineTo(14,6);c.lineTo(5,15);c.lineTo(-7,16);c.lineTo(-16,7);c.closePath();c.fill();c.stroke()
    c.beginPath();c.moveTo(-12,-13);c.lineTo(-1,-16);c.lineTo(8,-11);c.lineTo(3,-4);c.closePath()
    c.fillStyle='#6c2722';c.fill()
    c.globalAlpha=.79+.21*charge
    this.stamp('fracture',0,0,44,45)
    c.globalCompositeOperation='screen'
    this.stamp('molten',0,0,52,48)
    c.restore()
  }
}
