import { expect,it } from 'vitest'
import { Game } from '../../src/core/Game'
import { types } from '../../src/config/balance'
import { summons,type Skin } from '../../src/spawn/SpawnDirector'
import type { Point } from '../../src/core/geometry'
function seeded(seed:number){return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)}
// Independent winding-number oracle, sampled around the entire footprint.
function inside(p:Point,poly:Point[]){
  let winding=0
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length], cross=(b.x-a.x)*(p.y-a.y)-(p.x-a.x)*(b.y-a.y)
    if(a.y<=p.y && b.y>p.y && cross>0)winding++
    if(a.y>p.y && b.y<=p.y && cross<0)winding--
  }
  return winding!==0
}
it('validates 12,000 seeded portal/group footprints across viewport shapes',()=>{
  const rand=seeded(239),g=new Game(rand),d=g.director
  let accepted=0,totalMs=0
  for(const [w,h] of [[900,520],[640,1100],[1190,480]]){
    g.resize(w,h)
    for(let i=0;i<4000;i++){
      const p={x:rand()*w,y:rand()*h},skin=(Object.keys(summons) as Skin[])[i%7],def=summons[skin]
      const n=def.min+Math.floor(rand()*(def.max-def.min+1))
      const start=performance.now(),ok=d.isValidSpawnPosition(p,skin,n)
      totalMs+=performance.now()-start
      if(!ok)continue
      accepted++
      for(const [center,radius] of [[p,def.portal],...d.offsets(skin,n).map(v=>[{x:p.x+v.x,y:p.y+v.y},skin==='queen'?20:10*types[def.type].size])] as [Point,number][]){
        for(let k=0;k<16;k++){
          const angle=k*Math.PI/8,q={x:center.x+Math.cos(angle)*radius,y:center.y+Math.sin(angle)*radius}
          const regions=d.map.polygons.filter(z=>inside(q,z.points)).map(z=>z.kind)
          if(!regions.includes('walkable')||!regions.includes('spawn')||regions.includes('forbidden')||regions.includes('obstacle')||
            (def.boss&&!regions.includes('boss'))||q.x<0||q.y<0||q.x>w||q.y>h)throw Error('Footprint intersects blocked geometry')
        }
      }
    }
  }
  console.log('Spawn QA',{attempts:12000,accepted,meanUs:totalMs/12})
  expect(accepted).toBeGreaterThan(1000)
})
it('reserves once, activates once, cancels pending and never rewards emergence',()=>{
  const g=new Game(seeded(41));g.start()
  for(let i=0;i<20;i++)g.step(1/60)
  expect(g.zombies.size).toBe(0);expect(g.gold).toBe(0)
  for(const p of g.director.portals)for(const q of g.director.portals){
    if(p!==q)expect(Math.hypot(p.x-q.x,p.y-q.y)).toBeGreaterThanOrEqual(p.radius+q.radius)
  }
  for(let i=0;i<240;i++)g.step(1/60)
  expect(g.zombies.size+g.director.pending).toBe(g.stats.attempted)
  expect(g.zombies.size).toBeGreaterThanOrEqual(30)
  for(const z of g.zombies.values())expect(g.director.map.walk(z,z.radius)).toBe(true)
  const target=g.zombies.values().next().value!
  g.damage(target,100);const gold=g.gold;g.damage(target,100);expect(g.gold).toBe(gold)
  g.pause();expect(g.director.pending).toBe(0);expect(g.director.portals).toHaveLength(0)
  g.resize(640,1000);for(const z of g.zombies.values())expect(g.director.map.walk(z,z.radius)).toBe(true)
})

it('tracks the integrated spawn budget and moves around an interior solid',()=>{
  const g=new Game(seeded(51));g.start()
  const map=g.director.map
  map.config.regions.push({kind:'obstacle',points:[[.47,.3],[.53,.3],[.53,.7],[.47,.7]]})
  map.resize(g.width,g.height)
  const start=map.world(.43,.49), target=map.world(.58,.5)
  const walker=g.spawn('runner',start.x,start.y,target)
  let expected=30
  for(let i=0;i<1800;i++){
    g.step(1/60)
    expected+=g.stats.spawnRate/60
    expect(map.exact(walker)).toBeGreaterThanOrEqual(walker.radius)
    expect(g.zombies.size+g.director.pending).toBeLessThanOrEqual(500)
  }
  expect(g.stats.attempted).toBeCloseTo(Math.floor(expected+1e-7),0)
  expect(g.zombies.size+g.director.pending).toBe(g.stats.attempted+1)
  console.log('30s budget',{attempts:g.stats.attempted,active:g.zombies.size,pending:g.director.pending})
})

it('retains a valid reservation anchor and budget across a viewport resize',()=>{
  const g=new Game(seeded(14));g.start();g.clearArena()
  expect(g.director.request('queen',1)).toBe(true)
  const p=g.director.portals[0],before=g.director.map.normalized(p)
  g.resize(1000,600)
  expect(g.director.portals[0]).toBe(p)
  const after=g.director.map.normalized(p)
  expect(after[0]).toBeCloseTo(before[0],8)
  expect(after[1]).toBeCloseTo(before[1],8)
  expect(g.director.pending).toBe(1)
})

it('summons the unique boss only in the last ten seconds and awards its kill once',()=>{
  const g=new Game(seeded(76));g.start();g.clearArena()
  g.time=289
  for(let i=0;i<30;i++)g.step(1/60)
  expect(g.director.portals.some(p=>p.skin==='boss')).toBe(false)
  const mob=g.spawn('normal',300,260)
  expect(g.director.request('imp',3)).toBe(true)
  g.time=289.99
  g.step(1/60)
  expect(g.zombies.has(mob.id)).toBe(false)
  expect(g.kills+g.gold+g.xp).toBe(0)
  expect(g.director.portals.map(portal=>portal.skin)).toEqual(['boss'])
  for(let i=0;i<90;i++)g.step(1/60)
  const boss=g.activeBoss!
  expect(boss).toMatchObject({skin:'boss',hp:72,radius:41})
  expect(g.director.map.inside(boss,'boss',41)).toBe(true)
  expect([...g.zombies.values()]).toEqual([boss])
  expect(g.director.pendingHorde).toBe(0)
  g.damage(boss,120)
  const reward=g.gold
  expect(reward).toBeGreaterThanOrEqual(60)
  g.damage(boss,120)
  expect(g.gold).toBe(reward)
  for(let i=0;i<120;i++)g.step(1/60)
  expect(g.activeBoss).toBeNull()
  expect(g.director.portals.some(p=>p.skin==='boss')).toBe(false)
})

it('ends the five-minute run in defeat without a boss kill',()=>{
  const g=new Game(seeded(42));g.start();g.clearArena()
  g.time=299.99
  g.step(1/60)
  expect(g.state).toBe('GAME_OVER')
  expect(g.time).toBe(300)
})

it('lets a runner evade a swipe without becoming immune to skill damage',()=>{
  const g=new Game(()=>0);g.start();g.clearArena()
  const runner=g.spawn('runner',350,260)
  g.time=1
  g.step(1/60,[[{x:290,y:260},{x:400,y:260}]])
  expect(runner.alive).toBe(true)
  expect(runner.y).toBeGreaterThan(290)
  g.skillImpact(runner,10,1)
  expect(runner.alive).toBe(false)
})
