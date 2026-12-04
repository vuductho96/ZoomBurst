import { test,expect } from '@playwright/test'
import type { Game } from '../../src/core/Game'
import { startFromMenu } from './start-run'

const game = () => (window as unknown as {zomburst:{game:Game}}).zomburst.game

test('shows the real summoning sequence and map editor and exports JSON',async({page})=>{
  await page.goto('/?mapEditor')
  await startFromMenu(page)
  await page.waitForFunction(()=>!!window.zomburst && !!document.querySelector('summary'))
  await page.getByRole('button',{name:'Overlay',exact:true}).click()
  await page.evaluate(()=>{
    const g=window.zomburst.game as unknown as Game
    g.clearArena();g.tainted=true
    for(const s of ['queen','tank','imp','runner'] as const) g.director.request(s,s==='imp'?4:s==='runner'?3:1)
  })
  await page.waitForTimeout(370)
  await page.screenshot({path:'screenshots/phase04c-portals.png',scale:'css'})
  await page.getByRole('button',{name:'Overlay',exact:true}).click()
  await page.getByRole('button',{name:'Simulate',exact:true}).click()
  await page.waitForTimeout(500)
  await page.screenshot({path:'screenshots/phase04c-map.png',scale:'css'})
  const margin=page.getByRole('spinbutton',{name:/Margin/i})
  await margin.fill('6');await margin.press('Tab')
  await page.getByRole('button',{name:'Undo'}).click();await expect(margin).toHaveValue('3')
  await page.getByRole('button',{name:'Redo'}).click();await expect(margin).toHaveValue('6')
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'Save JSON'}).click()
  expect((await download).suggestedFilename()).toBe('cathedral-map.json')
})

test('measures frame intervals at three live arena populations',async({page})=>{
  await page.goto('/');await startFromMenu(page)
  for(const population of [100,250,500]){
    const result=await page.evaluate(async count=>{
      const g=window.zomburst.game as unknown as Game
      g.clearArena();g.infectionEnabled=false;g.tainted=true
      const valid=g.director.map.candidates.filter(p=>g.director.map.walk(p,22))
      for(let i=0;i<count;i++){const p=valid[i%valid.length];g.spawn('normal',p.x,p.y)}
      const ms:number[]=[];let last=0
      await new Promise<void>(resolve=>{function frame(t:number){if(last)ms.push(t-last);last=t;if(ms.length<90)requestAnimationFrame(frame);else resolve()}requestAnimationFrame(frame)})
      ms.sort((a,b)=>a-b)
      return {start:count,end:g.zombies.size,mean:ms.reduce((a,b)=>a+b)/ms.length,p95:ms[85]}
    },population)
    console.log('Portal frame QA',result);expect(result.end).toBeGreaterThanOrEqual(population)
  }
})

test('shows the final-ten-second boss and the supplied soul animation',async({page})=>{
  const fetched=new Set<string>()
  page.on('response',r=>{if(r.ok())fetched.add(new URL(r.url()).pathname.split('/').at(-1)!)})
  await page.goto('/')
  await startFromMenu(page)
  await page.evaluate(()=>{
    const g=window.zomburst.game as unknown as Game
    g.clearArena();g.tainted=true
    const normal=g.spawn('normal',g.width/2,g.height/2)
    g.damage(normal,1)
  })
  await page.waitForTimeout(250)
  await page.screenshot({path:'screenshots/soul-death.png',scale:'css'})
  await page.evaluate(()=>{
    const g=window.zomburst.game as unknown as Game
    g.spawn('normal',g.width/2-110,g.height/2)
    g.time=289.8
  })
  await expect(page.getByText('Cathedral Overlord approaches')).toBeVisible()
  await page.screenshot({path:'screenshots/boss-entrance.png',scale:'css'})
  const health=page.getByRole('progressbar',{name:'Boss health'})
  await expect(health).toBeVisible()
  await expect(health).toHaveAttribute('max','72')
  expect(await page.evaluate(()=>window.zomburst.game.zombies.size)).toBe(1)
  expect([...fetched]).toEqual(expect.arrayContaining(['boss-idle.webp','boss-move.webp','boss-death.webp','soul-death.webp']))
})

test('plays boss healing on the bridge and loses at 0:00 if the boss survives',async({page})=>{
  await page.goto('/?arena=bridge')
  await page.screenshot({path:'screenshots/art-main-menu.png'})
  await page.getByRole('button',{name:'Play',exact:true}).click()
  await page.screenshot({path:'screenshots/art-difficulty.png'})
  await page.getByRole('button',{name:'Start Run',exact:true}).click()
  await page.waitForFunction(()=>window.zomburst.game.state==='PLAYING')
  await page.evaluate(()=>{
    const g=window.zomburst.game as unknown as Game
    g.infectionEnabled=false;g.time=289.98
  })
  await expect(page.getByRole('progressbar',{name:'Boss health'})).toBeVisible()
  await page.evaluate(()=>{
    const g=window.zomburst.game as unknown as Game
    g.damage(g.activeBoss!,37)
  })
  await expect(page.getByText('Boss Healing',{exact:true})).toBeVisible()
  await page.screenshot({path:'screenshots/art-boss-heal-bridge.png'})
  await expect.poll(()=>page.evaluate(()=>{
    const g=window.zomburst.game as unknown as Game
    return g.activeBoss?.hp ?? 0
  })).toBeGreaterThan(35)
  await page.evaluate(()=>{window.zomburst.game.time=299.99})
  await expect(page.getByRole('heading',{name:'Time Up',exact:true})).toBeVisible()
})
