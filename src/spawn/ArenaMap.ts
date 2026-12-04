import cathedralData from './cathedral.json'
import { segmentDistanceSquared, type Point } from '../core/geometry'

export type ZoneKind = 'walkable'|'forbidden'|'obstacle'|'spawn'|'boss'
export interface Region { kind:ZoneKind; points:number[][]; low?:boolean }
export interface ArenaConfig {
  world:number[]; background:string; margin:number; navigationCell:number; preferred:number[][]; regions:Region[]
}
export const cathedral = cathedralData as ArenaConfig
const rectangle = (kind:ZoneKind,left:number,top:number,right:number,bottom:number):Region =>
  ({kind,points:[[left,top],[right,top],[right,bottom],[left,bottom]]})
export const arenas = [
  {title:'Cathedral',bossScale:1.08,config:cathedral},
  {title:'Ruined Arena',bossScale:1.15,config:{...cathedral,background:'arena',regions:[
    rectangle('walkable',.105,.205,.9,.80),rectangle('spawn',.105,.205,.9,.80),
    rectangle('boss',.2,.235,.8,.77),
  ]}},
  {title:'Crimson Bridge',bossScale:1.20,config:{...cathedral,background:'bridge',regions:[
    rectangle('walkable',.10,.435,.91,.82),rectangle('spawn',.10,.435,.91,.82),
    rectangle('boss',.26,.438,.77,.818),
    rectangle('obstacle',.105,.434,.27,.53),rectangle('obstacle',.80,.434,.90,.50),
  ],preferred:[[.36,.64],[.54,.64],[.65,.64]]}},
]
export function polygonClearance(p:Point, poly:Point[]) {
  let inside=false, d=Infinity
  for(let j=poly.length-1,i=0;i<poly.length;j=i++){
    const a=poly[i],b=poly[j]
    if((a.y>p.y)!==(b.y>p.y) && p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x) inside=!inside
    d=Math.min(d,segmentDistanceSquared(p,a,b))
  }
  return (inside?1:-1)*Math.sqrt(d)
}
export class ArenaMap {
  title = arenas[0].title
  bossScale = arenas[0].bossScale
  config:ArenaConfig=structuredClone(cathedral)
  width=0; height=0
  polygons:{kind:ZoneKind;low?:boolean;points:Point[]}[]=[]
  candidates:Point[]=[]
  private clearance=new Float32Array()
  private columns=0
  constructor(width:number,height:number){ this.resize(width,height) }
  select(arena:typeof arenas[number]){
    this.title=arena.title
    this.bossScale=arena.bossScale
    this.config=structuredClone(arena.config)
    this.resize(this.width,this.height)
  }
  get paintedWidth(){return Math.max(this.width,this.height*1.45)}
  world(x:number,y:number){return {x:(this.width-this.paintedWidth)/2+x*this.paintedWidth,y:y*this.height}}
  normalized(p:Point){return [(p.x-(this.width-this.paintedWidth)/2)/this.paintedWidth,p.y/this.height]}
  resize(w:number,h:number){
    this.width=w;this.height=h
    this.polygons=this.config.regions.map(r=>({...r,points:r.points.map(([x,y])=>this.world(x,y))}))
    const cell=this.config.navigationCell
    this.columns=Math.ceil(w/cell)
    this.clearance=new Float32Array(this.columns*Math.ceil(h/cell))
    this.candidates=this.config.preferred.map(([x,y])=>this.world(x,y))
    for(let i=0;i<this.clearance.length;i++){
      const p={x:(i%this.columns+.5)*cell,y:(Math.floor(i/this.columns)+.5)*cell}
      this.clearance[i]=this.exact(p)
      if(this.clearance[i]>18 && this.inside(p,'spawn',18))this.candidates.push(p)
    }
  }
  inside(p:Point,kind:ZoneKind,r:number){return this.polygons.some(z=>z.kind===kind&&polygonClearance(p,z.points)>=r)}
  exact(p:Point,floating=false){
    let ground=-Infinity,barrier=Math.min(p.x,p.y,this.width-p.x,this.height-p.y)
    for(const z of this.polygons){
      if(z.kind==='walkable')ground=Math.max(ground,polygonClearance(p,z.points))
      if(z.kind==='forbidden'||(z.kind==='obstacle'&&!(floating&&z.low)))barrier=Math.min(barrier,-polygonClearance(p,z.points))
    }
    return Math.min(ground,barrier)
  }
  walk(p:Point,r:number,floating=false){
    if(p.x<r||p.y<r||p.x+r>this.width||p.y+r>this.height)return false
    const c=this.config.navigationCell
    const d=this.clearance[Math.floor(p.y/c)*this.columns+Math.floor(p.x/c)]
    if(d>=r+c*.708)return true
    if(!floating && d<r-c*.708)return false
    return this.exact(p,floating)>=r
  }
}
