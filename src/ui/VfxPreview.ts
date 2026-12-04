import type {Game} from '../core/Game'
import type {Point} from '../core/geometry'
import type {CanvasRenderer} from '../rendering/CanvasRenderer'
import {vfxQuality,type VfxQuality} from '../config/vfx'

export function installVfxPreview(game:Game,renderer:CanvasRenderer,sync:()=>void) {
  const pane=document.createElement('aside')
  pane.className='debug'
  pane.setAttribute('aria-label','VFX Preview')
  const title=document.createElement('strong')
  title.textContent='VFX Preview'
  const status=document.createElement('output')
  status.textContent='Start a run to inspect combat effects.'
  status.style.display='block'
  pane.append(title,status)
  const controls=document.createElement('div')
  pane.append(controls)
  renderer.canvas.parentElement?.append(pane)

  function action(name:string,play:(target:Point)=>void) {
    const button=document.createElement('button')
    button.type='button';button.textContent=name
    button.onclick=()=>{
      if(game.state!=='PLAYING'){status.textContent='Start or resume the run.';return}
      game.tainted=true
      game.clearArena()
      renderer.clear()
      game.skills.reset()
      game.infectionEnabled=false
      game.xp=-10000
      delete game.ranks.gravity
      const target={x:game.width*.50,y:game.height*.56}
      play(target)
      sync()
      status.textContent=name==='Swipe'||name==='Blood Magic' ? name+' · Drag across the arena' : name
    }
    controls.append(button)
  }
  function group(point:Point,count=9,tanks=false) {
    for(let i=0;i<count;i++){
      const x=point.x+(i%5-2)*32,y=point.y+(Math.floor(i/5)-.5)*34
      if(game.director.map.walk({x,y},tanks?16:10)){
        const mob=game.spawn(tanks?'tank':'normal',x,y)
        mob.speed=0
      }
    }
  }
  action('Swipe',p=>{group(p,10,true)})
  action('Meteor',p=>{group(p);game.skills.cast('meteor','keyboard',p)})
  action('Thunder',p=>{group(p);game.skills.cast('thunder','keyboard',p)})
  action('Freeze',p=>{group(p);game.skills.cast('freeze','keyboard',p)})
  action('Blood Magic',p=>{group(p,10,true);game.ranks.gravity=1})
  action('Chain Reaction',p=>{group(p,15);game.burst(p.x-65,p.y-15,46,5)})
  action('Elite destruction',p=>{const tank=game.spawn('tank',p.x,p.y);game.damage(tank,tank.hp,undefined,true)})
  action('Boss destruction',p=>{const boss=game.spawn('tank',p.x,p.y,undefined,'boss');game.damage(boss,boss.hp)})
  action('Elemental overlap',p=>{
    group(p,15)
    game.skills.cast('meteor','keyboard',p)
    game.skills.cast('freeze','keyboard',p)
    game.skills.cast('thunder','keyboard',p)
  })
  const selector=document.createElement('select')
  selector.setAttribute('aria-label','Preview quality')
  for(const quality of vfxQuality){
    const option=document.createElement('option');option.value=option.textContent=quality;selector.append(option)
  }
  selector.value=renderer.vfxQuality
  selector.onchange=()=>{renderer.vfxQuality=selector.value as VfxQuality}
  controls.append(selector)
}
