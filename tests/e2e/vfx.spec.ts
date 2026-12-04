import {expect,test,type Page} from '@playwright/test'
import {startFromMenu} from './start-run'
import type {Game} from '../../src/core/Game'
import type {CanvasRenderer} from '../../src/rendering/CanvasRenderer'

async function start(page:Page){
  await page.goto('/?arena=cathedral')
  await startFromMenu(page)
  await page.waitForFunction(()=>Boolean(window.zomburst))
}
async function field(page:Page,count=7){
  return page.evaluate(n=>{
    const game=window.zomburst.game as unknown as Game
    const renderer=window.zomburst.renderer as CanvasRenderer
    game.clearArena();renderer.clear();game.tainted=true;game.xp=-10000
    const x=game.width/2, y=game.height/2
    for(let i=0;i<n;i++){
      const z=game.spawn(i%4===0?'tank':'normal',x+(i%4-1.5)*37,y+(Math.floor(i/4)-.5)*32)
      z.speed=0
    }
    return renderer.worldToScreen(x,y)
  },count)
}

test('VFX appear on actual swipe, Meteor, Thunder, Freeze, gravity and boss death',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  await start(page)
  let center=await field(page,12)
  await page.mouse.move(center.x-120,center.y+25)
  await page.mouse.down()
  await page.mouse.move(center.x+52,center.y-6,{steps:8})
  await page.screenshot({path:'screenshots/premium-vfx-swipe-chain.png',scale:'css'})
  await page.mouse.up()
  center=await field(page,12)
  await page.mouse.move(center.x,center.y)
  await page.keyboard.press('1')
  await page.waitForTimeout(300)
  await page.screenshot({path:'screenshots/premium-vfx-meteor-descent.png',scale:'css'})
  await page.waitForFunction(()=>!(window.zomburst.game as unknown as Game).skills.meteor)
  await page.screenshot({path:'screenshots/premium-vfx-meteor-impact.png',scale:'css'})
  center=await field(page,12)
  await page.mouse.move(center.x,center.y)
  await page.keyboard.press('3')
  await page.waitForTimeout(120)
  await page.screenshot({path:'screenshots/premium-vfx-freeze.png',scale:'css'})
  await page.keyboard.press('2')
  await page.waitForTimeout(140)
  await page.screenshot({path:'screenshots/premium-vfx-thunder-freeze.png',scale:'css'})
  center=await field(page,12)
  await page.evaluate(()=>{(window.zomburst.game as unknown as Game).ranks.gravity=1})
  await page.mouse.move(center.x,center.y)
  await page.mouse.down()
  await page.waitForTimeout(250)
  await page.screenshot({path:'screenshots/premium-vfx-blood.png',scale:'css'})
  await page.mouse.up()
  await page.evaluate(()=>{
    const game=window.zomburst.game as unknown as Game
    game.clearArena()
    const boss=game.spawn('tank',game.width/2,game.height/2,undefined,'boss')
    game.damage(boss,boss.hp)
  })
  await page.waitForTimeout(350)
  await page.screenshot({path:'screenshots/premium-vfx-boss-death.png',scale:'css'})
  expect(errors).toEqual([])
})

test('VFX preview plays actual timed effects in an isolated practice run',async({page})=>{
  await page.goto('/?vfxPreview&arena=cathedral')
  await startFromMenu(page)
  const preview=page.getByRole('complementary',{name:'VFX Preview'})
  await preview.getByRole('button',{name:'Elemental overlap',exact:true}).click()
  const flags=await page.evaluate(()=>{
    const game=window.zomburst.game as unknown as Game
    return {practice:game.tainted, active:game.skills.activeCount, casts:game.skills.castCounts}
  })
  expect(flags.practice).toBe(true)
  expect(flags.active).toBeGreaterThan(0)
  expect(flags.casts).toEqual({meteor:1,thunder:1,freeze:1})
  await page.waitForTimeout(220)
  await page.screenshot({path:'screenshots/premium-vfx-sandbox.png',scale:'css'})
  await preview.getByRole('button',{name:'Chain Reaction',exact:true}).click()
  await expect.poll(()=>page.evaluate(()=>window.zomburst.game.kills)).toBeGreaterThan(5)
})

test('VFX quality persists and adapts during a dense live chain',async({page})=>{
  await page.goto('/?arena=cathedral')
  await page.getByRole('button',{name:'Settings',exact:true}).click()
  const quality=page.getByLabel('VFX quality')
  await expect(quality.locator('option')).toHaveText(['Low','Medium','High','Ultra'])
  await quality.selectOption('Ultra')
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('zomburst.profile') ?? '{}').settings?.vfx)).toBe('Ultra')
  await page.reload()
  await page.getByRole('button',{name:'Settings',exact:true}).click()
  await expect(quality).toHaveValue('Ultra')
  await page.getByRole('button',{name:'Back',exact:true}).click()
  await startFromMenu(page)
  const report=await page.evaluate(async()=>{
    const game=window.zomburst.game as unknown as Game
    const renderer=window.zomburst.renderer as CanvasRenderer
    game.clearArena();renderer.clear();game.tainted=true;game.xp=-10000
    game.infectionEnabled=false
    game.ranks.chain=8
    for(let i=0;i<500;i++){
      game.spawn('normal',80+(i%36)*18,90+Math.floor(i/36)*22).speed=0
    }
    const population=game.zombies.size
    const frames:number[]=[];let previous=0, peak=0, active=0
    await new Promise<void>(resolve=>{
      function capture(now:number){
        if(previous)frames.push(now-previous)
        previous=now
        peak=Math.max(peak,renderer.particleCount)
        if(frames.length===8)game.burst(124,127,72,12)
        if(frames.length===14){game.skills.cast('freeze','keyboard');game.skills.cast('thunder','keyboard',{x:290,y:150})}
        if(renderer.particleCount)active++
        if(frames.length<100)requestAnimationFrame(capture)
        else resolve()
      }
      requestAnimationFrame(capture)
    })
    const sorted=frames.slice().sort((a,b)=>a-b)
    return {population,kills:game.kills,peak,active,p95:sorted[94],mean:frames.reduce((s,v)=>s+v,0)/frames.length}
  })
  console.log('Combat VFX stress',report)
  expect(report.population).toBe(500)
  expect(report.kills).toBeGreaterThan(35)
  expect(report.peak).toBeGreaterThan(0)
  expect(report.peak).toBeLessThanOrEqual(720)
})
