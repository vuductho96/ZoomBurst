import type { Game } from '../core/Game'
import type { CanvasRenderer } from '../rendering/CanvasRenderer'
import { polygonClearance,type ArenaConfig,type ZoneKind } from '../spawn/ArenaMap'
import { footprint,summons,type Skin } from '../spawn/SpawnDirector'
import type { Point } from '../core/geometry'

const colors={walkable:'#7eda86',forbidden:'#ff585c',obstacle:'#ff9352',spawn:'#40dcdf',boss:'#ffd765'}
export function openMapEditor(g:Game,renderer:CanvasRenderer){
  const field=renderer.canvas.parentElement!, d=g.director,m=d.map
  const layer=document.createElement('canvas'), ui=document.createElement('aside')
  layer.style.cssText='position:absolute;inset:0;width:100%;height:100%;touch-action:none;z-index:5'
  ui.style.cssText='position:fixed;right:6px;top:4px;z-index:12;background:#141317f0;color:ivory;padding:5px;max-width:min(640px,98vw);font:12px system-ui'
  ui.innerHTML='<details open><summary>Spawn map editor</summary><div><select aria-label="Tool">'+
    ['Inspect','Move vertex','Preferred point',...Object.keys(colors)].map(k=>'<option>'+k+'</option>').join('')+
    '</select><select aria-label="Enemy">'+Object.keys(summons).map(k=>'<option>'+k+'</option>').join('')+
    '</select><label> Margin <input type="number" min="0" max="50" style="width:48px"></label>'+
    ['Overlay','Grid','Finish polygon','Delete','Undo','Redo','Simulate','Save JSON','Load JSON'].map(k=>'<button style="padding:3px 6px">'+k+'</button>').join('')+
    '<input type="file" accept=".json" hidden><output style="display:block"></output></div></details>'
  document.body.append(ui);field.append(layer)
  const [tool,enemy]=ui.querySelectorAll('select'),margin=ui.querySelector('input')!,load=ui.querySelector<HTMLInputElement>('[type=file]')!,status=ui.querySelector('output')!
  const past:string[]=[],future:string[]=[]
  let draft:number[][]=[],selection=-1,drag=-1,grid=true,on=true,simulation=false,next=0,msg=''
  let pointer:Point={x:g.width/2,y:g.height/2}
  const skin=()=>enemy.value as Skin
  const snapshot=()=>JSON.stringify(m.config)
  const saveUndo=()=>{past.push(snapshot());if(past.length>60)past.shift();future.length=0}
  function rebuild(){
    g.resize(g.width,g.height);margin.value=String(m.config.margin);g.tainted=true
    draft=[];selection=-1;drag=-1
  }
  function restore(text:string){
    const obj:ArenaConfig=JSON.parse(text)
    const point=(p:unknown)=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isFinite(v)&&v>=0&&v<=1)
    if(obj.background!==m.config.background || !Array.isArray(obj.regions)||obj.regions.length>200||
      !obj.regions.every(z=>Object.hasOwn(colors,z.kind)&&Array.isArray(z.points)&&z.points.length>=3&&z.points.length<=128&&z.points.every(point))||
      !Array.isArray(obj.preferred)||!obj.preferred.every(point)||!Number.isFinite(obj.margin)||obj.margin<0||obj.margin>50||
      !Number.isFinite(obj.navigationCell)||obj.navigationCell<8||obj.navigationCell>96)throw Error('Invalid cathedral map JSON')
    m.config=obj;rebuild()
  }
  margin.value=String(m.config.margin)
  margin.onchange=()=>{saveUndo();m.config.margin=Math.max(0,Math.min(50,Number(margin.value)||0));rebuild()}
  tool.onchange=()=>{draft=[];drag=-1}
  load.onchange=async()=>{try{const f=load.files?.[0];if(f){const prev=snapshot();restore(await f.text());past.push(prev);future.length=0}}catch(e){msg=String(e)}load.value=''}
  ui.onclick=e=>{
    const button=(e.target as HTMLElement).closest('button');if(!button)return
    switch(button.textContent){
      case 'Overlay':on=!on;layer.hidden=!on;break
      case 'Grid':grid=!grid;break
      case 'Finish polygon':if(draft.length>=3 && Object.hasOwn(colors,tool.value)){saveUndo();m.config.regions.push({kind:tool.value as ZoneKind,points:draft});rebuild()}break
      case 'Delete':if(selection>=0){saveUndo();m.config.regions.splice(selection,1);rebuild()}break
      case 'Undo':if(past.length){future.push(snapshot());restore(past.pop()!)}break
      case 'Redo':if(future.length){past.push(snapshot());restore(future.pop()!)}break
      case 'Simulate':simulation=!simulation;g.tainted=true;break
      case 'Load JSON':load.click();break
      case 'Save JSON':{const url=URL.createObjectURL(new Blob([JSON.stringify(m.config,null,2)],{type:'application/json'}));const a=document.createElement('a');a.download='cathedral-map.json';a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);break}
    }
  }
  function position(e:PointerEvent){pointer=renderer.screenToWorld(e.clientX,e.clientY);return m.normalized(pointer).map(v=>Math.min(1,Math.max(0,v)))}
  layer.onpointerdown=e=>{
    const uv=position(e)
    if(tool.value==='Move vertex'){
      let best=18
      m.polygons.forEach((z,i)=>z.points.forEach((v,j)=>{const distance=Math.hypot(v.x-pointer.x,v.y-pointer.y);if(distance<best){best=distance;selection=i;drag=j}}))
      if(drag>=0){saveUndo();layer.setPointerCapture(e.pointerId)}
    }else if(tool.value==='Preferred point'){saveUndo();m.config.preferred.push(uv);rebuild()}
    else if(tool.value==='Inspect'){selection=-1;m.polygons.forEach((z,i)=>{if(polygonClearance(pointer,z.points)>=0)selection=i})}
    else draft.push(uv)
  }
  layer.onpointermove=e=>{const uv=position(e);if(drag>=0){m.config.regions[selection].points[drag]=uv;m.resize(g.width,g.height)}}
  layer.onpointerup=layer.onpointercancel=()=>{if(drag>=0){const selected=selection;rebuild();selection=selected}}
  function render(){
    requestAnimationFrame(render)
    const editing=on && g.state==='PLAYING'
    d.inspecting=editing;layer.hidden=!editing
    if(!editing)return
    if(simulation&&g.time>=next){next=g.time+.65;const n=summons[skin()].min;if(g.zombies.size+d.pending+n<=500)d.request(skin(),n)}
    const w=renderer.canvas.width,h=renderer.canvas.height
    if(layer.width!==w||layer.height!==h){layer.width=w;layer.height=h}
    const c=layer.getContext('2d')!;c.setTransform(w/g.width,0,0,h/g.height,0,0);c.clearRect(0,0,g.width,g.height)
    const circle=(p:Point,r:number,color:string)=>{c.strokeStyle=color;c.beginPath();c.arc(p.x,p.y,r,0,Math.PI*2);c.stroke()}
    if(grid){c.strokeStyle='#ffffff25';c.beginPath();for(let x=0;x<g.width;x+=m.config.navigationCell){c.moveTo(x,0);c.lineTo(x,g.height)}for(let y=0;y<g.height;y+=m.config.navigationCell){c.moveTo(0,y);c.lineTo(g.width,y)}c.stroke()}
    m.polygons.forEach((z,i)=>{const color=colors[z.kind];c.beginPath();for(const p of z.points)c.lineTo(p.x,p.y);c.closePath()
      c.fillStyle=color+'17';c.fill();if(z.kind==='obstacle'||z.kind==='forbidden'){c.lineWidth=2*m.config.margin;c.strokeStyle='#ffc64a55';c.stroke()}
      c.lineWidth=i===selection?3:1;c.strokeStyle=color;c.stroke();c.lineWidth=1;for(const p of z.points)c.fillRect(p.x-2,p.y-2,4,4)})
    for(const p of m.config.preferred)circle(m.world(p[0],p[1]),3,'#fff')
    c.strokeStyle='#fff';c.beginPath();for(const [x,y] of draft){const p=m.world(x,y);c.lineTo(p.x,p.y);c.fillRect(p.x-2,p.y-2,4,4)}c.stroke()
    for(const z of g.zombies.values())circle(z,z.radius,'#ffd8aa99')
    for(const p of d.portals){circle(p,p.radius,'#dc8bff');for(const t of p.targets)circle(t,5,'#d4a8eb')}
    for(const {p} of d.rejected){c.fillStyle='#ff4444';c.fillRect(p.x,p.y,2,2)}
    const def=summons[skin()],ok=d.isValidSpawnPosition(pointer,skin(),def.min)
    circle(pointer,def.portal,ok?'#9eff9e':'#ff5151');circle(pointer,footprint(skin()),'#fff')
    status.textContent='Enemies '+g.zombies.size+' · Pending '+d.pending+' · Portals '+d.portals.length+' · '+(ok?'Valid':d.lastReason)+(simulation?' · Simulating':'')+' '+msg
  }
  render()
}
