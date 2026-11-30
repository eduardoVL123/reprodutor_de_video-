import { describe, it, expect, vi } from 'vitest'

async function setup() {
  const { createPinia, setActivePinia } = await import('pinia')
  setActivePinia(createPinia())
  const { storage } = await import('@/services/storage')
  const { usePlayerStore } = await import('@/stores/playerStore')
  return { storage, usePlayerStore }
}

describe('playerStore — histórico persistido', () => {
  it('descarta entradas corrompidas ao ler o histórico salvo', async () => {
    const { storage, usePlayerStore } = await setup()
    await storage.set('player:watchHistory:p1', [
      { currentTime: 5 },
      null,
      { stream_id: 7, name: 'Filme', section: 'vod', currentTime: 120, duration: 3600, progressPct: 3 },
    ])

    const player = usePlayerStore()
    await player.hydrate(true)

    expect(player.watchHistory).toHaveLength(1)
    expect(player.watchHistory[0]).toMatchObject({ stream_id: 7, name: 'Filme', currentTime: 120 })
  })

  it('descarta itens inválidos da Minha Fila salva', async () => {
    const { storage, usePlayerStore } = await setup()
    await storage.set('player:customQueue:p1', [{ name: 'sem id' }, { stream_id: 1, name: 'ok', section: 'vod' }])

    const player = usePlayerStore()
    await player.hydrate(true)

    expect(player.customQueue.map((q) => q.stream_id)).toEqual([1])
  })

  it('link M3U com usuário e senha não fica em texto no storage, e volta ao reabrir', async () => {
    const { storage, usePlayerStore } = await setup()
    const player = usePlayerStore()
    await player.hydrate(true)
    const url = 'http://srv.test/joao/s3nh4/55.ts'
    player.enqueueItem({ stream_id: 55, name: 'Canal', directUrl: url }, 'live')
    await vi.waitFor(async () => expect(await storage.get('player:customQueue:p1')).toHaveLength(1))
    expect(JSON.stringify(await storage.get('player:customQueue:p1'))).not.toContain('s3nh4')

    const { createPinia, setActivePinia } = await import('pinia')
    setActivePinia(createPinia())
    const reopened = usePlayerStore()
    await reopened.hydrate(true)
    expect(reopened.customQueue[0].directUrl).toBe(url)
  })
})

describe('playerStore — dados anteriores aos perfis', () => {
  const LEGACY_ITEM = { stream_id: 9, name: 'Antigo', section: 'vod', currentTime: 100, duration: 3000, progressPct: 3 }

  it('migra fila e histórico antigos para o perfil Principal e apaga as chaves antigas', async () => {
    const { storage, usePlayerStore } = await setup()
    await storage.set('player:customQueue', [LEGACY_ITEM])
    await storage.set('player:watchHistory', [LEGACY_ITEM])

    const player = usePlayerStore()
    await player.hydrate(true)

    expect(player.customQueue.map((q) => q.stream_id)).toEqual([9])
    expect(player.watchHistory.map((h) => h.stream_id)).toEqual([9])
    expect(await storage.get('player:customQueue')).toBeFalsy()
    expect(await storage.get('player:watchHistory')).toBeFalsy()
  })

  it('limpar a fila e o histórico não faz o conteúdo antigo voltar na próxima abertura', async () => {
    const { storage, usePlayerStore } = await setup()
    await storage.set('player:customQueue', [LEGACY_ITEM])
    await storage.set('player:watchHistory', [LEGACY_ITEM])
    const player = usePlayerStore()
    await player.hydrate(true)

    await player.clearCustomQueue()
    await player.clearHistory()
    await player.hydrate(true)

    expect(player.customQueue).toHaveLength(0)
    expect(player.watchHistory).toHaveLength(0)
  })
})

describe('playerStore — "Continuar assistindo"', () => {
  const MOVIE = { stream_id: 50, name: 'Filme', section: 'vod', container_extension: 'mp4' }
  const channel = (n) => ({ stream_id: 1000 + n, name: `Canal ${n}`, section: 'live' })

  it('trocar de canal várias vezes não expulsa filmes e episódios do histórico', async () => {
    const { usePlayerStore } = await setup()
    const player = usePlayerStore()
    await player.hydrate(true)
    player.playItem(MOVIE)
    player.saveProgress(900, 5400)

    for (let n = 0; n < 20; n++) {
      player.playItem(channel(n))
      player.saveProgress(0, 0)
    }

    expect(player.watchHistory.some((h) => h.section === 'vod' && h.stream_id === 50)).toBe(true)
    expect(player.watchHistory.filter((h) => h.section === 'live').length).toBeLessThanOrEqual(4)
  })

  it('progresso salvo enquanto o histórico ainda carrega não é apagado pela carga (auditoria 2026-11-27, item 10)', async () => {
    const { usePlayerStore } = await setup()
    const { storage } = await import('@/services/storage')
    const player = usePlayerStore()
    await player.hydrate(true)
    const pending = []
    const release = () => pending.forEach((resolve) => resolve(null))
    const get = vi.spyOn(storage, 'get').mockImplementation(() => new Promise((resolve) => pending.push(resolve)))
    const loading = player.hydrate(true) // troca de perfil ou de lista
    player.playItem(MOVIE)
    player.saveProgress(900, 5400)
    release()
    get.mockRestore()
    await loading
    await Promise.resolve()
    expect(player.getSavedTime(50, 'vod')).toBe(900)
  })

  it('carga velha terminando antes da nova não libera o histórico no meio (troca rápida de perfil)', async () => {
    const { usePlayerStore } = await setup()
    const { storage } = await import('@/services/storage')
    const player = usePlayerStore()
    await player.hydrate(true)
    const pending = []
    const get = vi.spyOn(storage, 'get').mockImplementation(() => new Promise((resolve) => pending.push(resolve)))
    const older = player.hydrate(true)
    const newer = player.hydrate(true)
    pending.splice(0, 2).forEach((resolve) => resolve(null)) // a carga velha termina primeiro
    await older
    player.playItem(MOVIE)
    player.saveProgress(900, 5400) // a nova ainda lê: tem de esperar por ela
    pending.forEach((resolve) => resolve(null))
    get.mockRestore()
    await newer
    await Promise.resolve()
    expect(player.getSavedTime(50, 'vod')).toBe(900)
  })

  it('salva o progresso no item indicado, mesmo que o player já esteja em outro', async () => {
    const { usePlayerStore } = await setup()
    const player = usePlayerStore()
    await player.hydrate(true)
    player.playItem(MOVIE)

    player.playItem({ stream_id: 60, name: 'Outro', section: 'vod' })
    player.saveProgress(900, 5400, MOVIE)

    expect(player.getSavedTime(50, 'vod')).toBe(900)
    expect(player.getSavedTime(60, 'vod')).toBe(0)
  })

  it('guarda um único card por série: o episódio mais recente substitui o anterior', async () => {
    const { usePlayerStore } = await setup()
    const player = usePlayerStore()
    await player.hydrate(true)
    const ep = (id, n) => ({ stream_id: id, name: `Série - T1:E${n} - Ep`, section: 'series', seriesId: 'S9' })

    player.playItem(ep(901, 1))
    player.saveProgress(1200, 2700)
    player.playItem(ep(902, 2))
    player.saveProgress(300, 2700)

    const series = player.watchHistory.filter((h) => h.section === 'series')
    expect(series.map((h) => h.stream_id)).toEqual([902])
    expect(series[0].seriesId).toBe('S9')
  })
})

describe('playerStore — histórico por lista', () => {
  const entry = (id) => ({ stream_id: id, name: `F${id}`, section: 'vod', currentTime: 60, duration: 3000, progressPct: 2 })

  it('cada lista tem o seu histórico e a troca de lista recarrega', async () => {
    const { storage, usePlayerStore } = await setup()
    const { useAuthStore } = await import('@/stores/authStore')
    await storage.set('player:watchHistory:p1:A', [entry(1)])
    await storage.set('player:watchHistory:p1:B', [entry(2)])
    const auth = useAuthStore()
    auth.session = { id: 'A' }
    const player = usePlayerStore()
    await player.hydrate(true)
    expect(player.watchHistory.map((i) => i.stream_id)).toEqual([1])

    auth.session = { id: 'B' }
    await vi.waitFor(() => expect(player.watchHistory.map((i) => i.stream_id)).toEqual([2]))
  })

  it('o histórico antigo (só por perfil) passa para a primeira lista que abrir', async () => {
    const { storage, usePlayerStore } = await setup()
    const { useAuthStore } = await import('@/stores/authStore')
    await storage.set('player:watchHistory:p1', [entry(7)])
    useAuthStore().session = { id: 'A' }
    const player = usePlayerStore()
    await player.hydrate(true)

    expect(player.watchHistory.map((i) => i.stream_id)).toEqual([7])
    expect(await storage.get('player:watchHistory:p1')).toBeNull()
    expect(await storage.get('player:watchHistory:p1:A')).toHaveLength(1)
  })
})

describe('playerStore — série longa (auditoria)', () => {
  it('episódio 350 de 400 toca o 350, com a fila em volta dele', async () => {
    const { usePlayerStore } = await setup()
    const player = usePlayerStore()
    const items = Array.from({ length: 400 }, (_, i) => ({ stream_id: 1000 + i, name: `E${i + 1}`, section: 'series', directUrl: `http://srv.test/${i}.mp4` }))
    player.playPlaylist({ items, startIndex: 349 })
    expect(player.currentItem.stream_id).toBe(1349)
    expect(player.queue).toHaveLength(200)
    expect(player.queue[player.queue.length - 1].stream_id).toBe(1399) // o resto da série segue depois dele
  })
})

describe('playerStore — zapping a partir de uma fileira (auditoria 2026-11-11, item 1)', () => {
  const channels = Array.from({ length: 30 }, (_, i) => ({ stream_id: i + 1, name: `Canal ${i + 1}` }))

  async function setupCatalog() {
    const { usePlayerStore } = await setup()
    const { useCatalogStore } = await import('@/stores/catalogStore')
    const catalog = useCatalogStore()
    vi.spyOn(catalog, 'countFor').mockReturnValue(channels.length)
    vi.spyOn(catalog, 'getItems').mockImplementation(async (_s, _c, start, size) => channels.slice(start, start + size))
    const player = usePlayerStore()
    await player.hydrate(true)
    return player
  }

  it('com a posição certa, CH+ vai para o canal seguinte da lista', async () => {
    const player = await setupCatalog()
    await player.playFromCatalog({ section: 'live', categoryId: '*', item: channels[6], indexInCategory: 6 })

    expect(await player.next()).toBe(true)
    expect(player.currentItem.stream_id).toBe(8)
  })

  it('licença bloqueada com o player aberto: o vídeo atual segue, mas CH+/CH-, próximo e fila não trocam (auditoria 2026-11-27, item 3)', async () => {
    const player = await setupCatalog()
    await player.playFromCatalog({ section: 'live', categoryId: '*', item: channels[6], indexInCategory: 6 })
    player.locked = true
    expect(await player.next()).toBe(false)
    expect(await player.prev()).toBe(false)
    player.playAt(0)
    expect(player.currentItem.stream_id).toBe(7)
    player.locked = false
    expect(await player.next()).toBe(true)
  })

  it('posição que não bate com o item: sem "próximo" em vez de tocar o canal errado', async () => {
    const player = await setupCatalog()
    await player.playFromCatalog({ section: 'live', categoryId: '*', item: channels[6], indexInCategory: 0 })

    expect(player.currentItem.stream_id).toBe(7)
    expect(await player.next()).toBe(false)
    expect(await player.prev()).toBe(false)
    expect(player.currentItem.stream_id).toBe(7)
  })
})

describe('playerStore — canal ao vivo (auditoria)', () => {
  it('o mesmo canal no topo do histórico não é regravado a cada salvamento', async () => {
    const { storage, usePlayerStore } = await setup()
    const player = usePlayerStore()
    await player.hydrate(true)
    const channel = { stream_id: 77, name: 'Canal 77', section: 'live' }
    player.saveProgress(10, 0, channel)
    const set = vi.spyOn(storage, 'set')
    const before = player.watchHistory
    for (let i = 0; i < 5; i++) player.saveProgress(20 + i * 10, 0, channel)
    expect(set).not.toHaveBeenCalled()
    expect(player.watchHistory).toBe(before) // nada recalcula na tela de trás
    player.saveProgress(0, 0, { stream_id: 78, name: 'Canal 78', section: 'live' }) // trocar de canal grava
    expect(player.watchHistory[0].stream_id).toBe(78)
  })
})
