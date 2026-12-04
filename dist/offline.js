const root = new URL(self.registration.scope)
const prefix = 'zomburst:' + root.pathname + ':'
const version = new URL(self.location.href).searchParams.get('build') || 'local'
const cacheName = prefix + version

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const response = await fetch(root, { cache: 'reload' })
    if (!response.ok) throw Error('Arena shell is unavailable')
    const html = await response.clone().text()
    const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)]
      .map(match => new URL(match[1], root))
      .filter(url => url.origin === root.origin && url.pathname.startsWith(root.pathname))
    const cache = await caches.open(cacheName)
    for (const file of ['arena.webp','bridge.webp','menu-cathedral.webp','menu-primary.webp','menu-secondary.webp','combat-combo.webp','combat-violet.webp','combat-gold.webp','combat-ember.webp','combat-ice.webp','menu-hero.webp','menu-stat-plate.webp','difficulty-frame.webp','difficulty-tile-0.webp','difficulty-tile-1.webp','difficulty-tile-2.webp','difficulty-tile-3.webp','difficulty-tile-4.webp','cinzel.ttf','talent-node-atlas.webp','talent-icons.webp','talent-destruction.webp','talent-chain.webp','talent-arcane.webp','talent-horde.webp','talent-economy.webp','talent-inspector.webp','talent-crown.webp','talent-footer.webp','defeat-overlord.webp','boss-heal.webp','boss-idle.webp','boss-move.webp','boss-death.webp','soul-death.webp','portal-opening.webp','portal-close.webp','spell-motes.webp','divine-cards.webp','cathedral.webp','normal.webp','imp.webp','runner.webp','tank.webp','exploder.webp','queen.webp','saint.webp','barlow-bold.ttf']) {
      assets.push(new URL('art/' + file, root))
    }
    await cache.addAll(assets)
    await cache.put(root, response)
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== cacheName).map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) return
  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    if (event.request.mode === 'navigate') return fetch(event.request).catch(() => cache.match(root))
    return (await cache.match(event.request, { ignoreVary: true })) || fetch(event.request)
  })())
})


