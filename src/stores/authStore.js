import { ref, shallowRef, computed } from 'vue'
import { defineStore } from 'pinia'
import { storage } from '@/services/storage'
import { encryptSecret, decryptSecret } from '@/services/crypto'
import { clearCatalog } from '@/services/catalogDb'
import {
  authenticate,
  resolveShortInput,
  describeError,
  XtreamError,
  ERROR_CODES,
  MISSING_CREDENTIALS_ERROR,
} from '@/services/xtreamApi'
import { importM3uCatalog, readM3u, hashText } from '@/services/m3uParser'
import { usePlayerStore } from '@/stores/playerStore'
import { useCatalogStore } from '@/stores/catalogStore'
import { useProfileStore } from '@/stores/profileStore'

const SESSION_KEY = 'auth:session'
const SAVED_LISTS_KEY = 'auth:savedLists'

/** Id estável da lista M3U, sem pôr a URL (que pode carregar um token) dentro do id. */
function m3uListId(url) {
  return `list_m3u_${hashText(url)}`
}

function originOf(url) {
  try {
    return new URL(url).origin
  } catch (_) {
    return ''
  }
}

/** M3U: a URL pode ter token, então vai cifrada como a senha do Xtream (texto só sem WebCrypto). */
async function protectM3u(item) {
  if (item.urlEnc) return item
  const urlEnc = await encryptSecret(JSON.stringify({ baseUrl: item.baseUrl, resolvedUrl: item.resolvedUrl }))
  if (!urlEnc) return item
  return { ...item, baseUrl: originOf(item.baseUrl), resolvedUrl: null, urlEnc }
}

/** Inverso de protectM3u; `null` se a URL não puder ser recuperada. */
async function revealM3u(item) {
  if (!item.urlEnc) return { ...item }
  const json = await decryptSecret(item.urlEnc)
  return json === null ? null : { ...item, ...JSON.parse(json), urlEnc: null }
}

/** Versão persistida: a senha (ou a URL, no M3U) vai cifrada (texto só se não houver WebCrypto). */
async function toStoredSession(session) {
  if (session.type === 'm3u') return protectM3u(session)
  const passwordEnc = await encryptSecret(session.password)
  return { ...session, password: passwordEnc ? null : session.password, passwordEnc }
}

/**
 * Versão persistida de uma lista salva: a senha vai só cifrada (texto puro apenas
 * como fallback quando o WebView não tem WebCrypto). Também limpa dados legados
 * que guardavam as duas formas ao mesmo tempo.
 */
async function protectListItem(item) {
  if (item && item.type === 'm3u') {
    if (item.urlEnc) return item
    return protectM3u({ ...item, id: m3uListId(item.resolvedUrl || item.baseUrl) }) // id legado tinha a URL
  }
  if (!item || !item.password) return item
  const passwordEnc = await encryptSecret(item.password)
  if (!passwordEnc) return item
  return { ...item, password: null, passwordEnc }
}

/** Reconstrói a sessão em memória; `null` se a senha não puder ser recuperada. */
async function restoreSession(saved) {
  if (!saved || !saved.baseUrl || !saved.username) return null
  if (saved.type === 'm3u') {
    const revealed = await revealM3u(saved)
    if (!revealed) {
      await storage.remove(SESSION_KEY) // chave perdida/dado adulterado: exige novo login
      return null
    }
    return { ...revealed, id: m3uListId(revealed.resolvedUrl || revealed.baseUrl) }
  }
  if (!saved.passwordEnc) return saved.password ? { ...saved } : null

  const password = await decryptSecret(saved.passwordEnc)
  if (password === null) {
    await storage.remove(SESSION_KEY) // chave perdida/dado adulterado: exige novo login
    return null
  }
  return { ...saved, password, passwordEnc: null }
}

/**
 * Nome da lista para a tela: o apelido que o usuário deu, senão "Lista N". Usuário e endereço do servidor nunca
 * aparecem (a TV fica na sala). Os rótulos automáticos ("usuario @ host", "Lista M3U @ host") continuam gravados
 * nas listas já salvas e são tratados aqui como "sem apelido".
 */
export function listDisplayName(list, index) {
  const label = String(list?.label || '').trim()
  const automatic = !label || label.startsWith('Lista M3U @ ') || (list.username && label.startsWith(`${list.username} @ `))
  return automatic ? `Lista ${index + 1}` : label
}

/**
 * Sessão do usuário e gerenciamento de múltiplas listas (RFC-003 / RFC-005).
 */
export const useAuthStore = defineStore('auth', () => {
  const session = ref(null) // { id, label, baseUrl, resolvedUrl, username, password, userInfo, serverInfo, savedAt, type }
  const savedLists = shallowRef([]) // [{ id, label, baseUrl, resolvedUrl, username, passwordEnc, password, updatedAt, type }]
  const hydrated = ref(false)
  const loading = ref(false)
  const error = ref('')
  const errorDetail = ref('')

  const isAuthenticated = computed(() => session.value !== null)
  const username = computed(() => session.value?.username ?? '')
  const currentListId = computed(() => session.value?.id ?? '')
  const activeListLabel = computed(() => {
    if (!session.value) return ''
    const index = savedLists.value.findIndex((item) => item.id === session.value.id)
    return listDisplayName(session.value, Math.max(index, 0))
  })
  /** Host a usar nas chamadas: o final (pós-redirect) quando existir. */
  const apiBase = computed(() => session.value?.resolvedUrl || session.value?.baseUrl || '')
  const credentials = computed(() =>
    session.value ? { username: session.value.username, password: session.value.password } : null,
  )

  /** Carrega a sessão salva e a lista de servidores salvos. */
  async function hydrate() {
    if (hydrated.value) return
    try {
      const saved = await storage.get(SESSION_KEY)
      session.value = await restoreSession(saved)
      // Sessão legada ou gravada quando a cifra falhou uma vez: passa a cifrar a URL (M3U) ou a senha (Xtream).
      const plain = session.value && (session.value.type === 'm3u' ? !saved.urlEnc : saved.password && !saved.passwordEnc)
      if (plain) await storage.set(SESSION_KEY, await toStoredSession(session.value))
    } catch (err) {
      console.error('[auth] Falha ao ler sessão salva:', err)
      session.value = null
    }
    // Separado da sessão: falhar ao ler ou migrar as listas salvas não pode deslogar o usuário.
    try {
      const lists = await storage.get(SAVED_LISTS_KEY)
      if (Array.isArray(lists) && lists.length > 0) {
        const protectedLists = await Promise.all(lists.map(protectListItem))
        savedLists.value = protectedLists
        if (protectedLists.some((item, i) => item !== lists[i])) {
          await storage.set(SAVED_LISTS_KEY, protectedLists)
        }
      } else if (session.value) {
        // Migração da sessão existente para savedLists
        const initial = await protectListItem({
          id: session.value.id || `list_${session.value.username}`,
          label: session.value.label || session.value.username,
          baseUrl: session.value.baseUrl,
          resolvedUrl: session.value.resolvedUrl,
          username: session.value.username,
          passwordEnc: null,
          password: session.value.password || null,
          type: session.value.type || 'xtream',
          updatedAt: session.value.savedAt || new Date().toISOString(),
        })
        savedLists.value = [initial]
        await storage.set(SAVED_LISTS_KEY, [initial])
      }
    } catch (err) {
      console.error('[auth] Falha ao ler listas salvas:', err)
    }
    hydrated.value = true
  }

  /** @returns {Promise<boolean>} true em caso de sucesso. */
  async function login({ dns, username: user, password, label }) {
    if (loading.value) return false
    loading.value = true
    error.value = ''
    errorDetail.value = ''

    try {
      const resolved = await resolveShortInput({ dns, username: user, password })

      if (resolved.mode === 'm3u') {
        let hostLabel = ''
        try {
          hostLabel = new URL(resolved.resolvedUrl).hostname
        } catch (_) {
          hostLabel = 'm3u'
        }
        const finalLabel = (label && String(label).trim()) || `Lista M3U @ ${hostLabel}`
        const listId = m3uListId(resolved.resolvedUrl)

        const listItem = {
          id: listId,
          type: 'm3u',
          label: finalLabel,
          baseUrl: resolved.baseUrl,
          resolvedUrl: resolved.resolvedUrl,
          username: resolved.username || 'M3U Playlist',
          password: null,
          passwordEnc: null,
          insecure: /^http:\/\//i.test(resolved.resolvedUrl),
          updatedAt: new Date().toISOString(),
        }

        const next = {
          id: listId,
          type: 'm3u',
          label: finalLabel,
          baseUrl: resolved.baseUrl,
          resolvedUrl: resolved.resolvedUrl,
          username: resolved.username || 'M3U Playlist',
          password: '',
          userInfo: { auth: 1, status: 'Active', exp_date: null },
          serverInfo: { port: '', server_protocol: 'http' },
          savedAt: new Date().toISOString(),
        }

        // Lista vazia ou ilegível falha aqui, antes de apagar o catálogo da lista que está aberta.
        const parsed = await readM3u(resolved.m3uText)

        // Descarta catálogo anterior e importa a lista M3U diretamente (só salva a lista se a importação der certo)
        try {
          const catalogStore = useCatalogStore()
          await catalogStore.resetCatalogState()
        } catch (_) {
          await clearCatalog()
        }
        try {
          const player = usePlayerStore()
          await player.reset()
        } catch (err) {
          console.warn('[auth] Falha ao limpar o player:', err)
        }

        await importM3uCatalog(resolved.m3uText, { parsed })

        const storedItem = await protectListItem(listItem)
        const nextSaved = [...savedLists.value]
        const existingIdx = nextSaved.findIndex((l) => l.id === listId)
        if (existingIdx !== -1) {
          nextSaved[existingIdx] = storedItem
        } else {
          nextSaved.push(storedItem)
        }
        savedLists.value = nextSaved
        try {
          await storage.set(SAVED_LISTS_KEY, nextSaved)
          await storage.set(SESSION_KEY, await toStoredSession(next))
        } catch (err) {
          console.warn('[auth] Falha ao persistir a lista ou a sessão:', err)
        }

        session.value = next
        hydrated.value = true
        return true
      }

      // Modo Xtream Codes
      const result = await authenticate({
        dns: resolved.resolvedUrl,
        username: resolved.username,
        password: resolved.password,
      })

      let hostLabel = ''
      try {
        hostLabel = new URL(result.baseUrl).hostname
      } catch (_) {
        hostLabel = result.baseUrl
      }
      const finalLabel = (label && String(label).trim()) || `${String(resolved.username).trim()} @ ${hostLabel}`
      const listId = `list_${result.baseUrl}_${String(resolved.username).trim()}`.replace(/[^a-z0-9_]/gi, '_')

      const passwordEnc = await encryptSecret(resolved.password)

      const listItem = {
        id: listId,
        type: 'xtream',
        label: finalLabel,
        baseUrl: result.baseUrl,
        resolvedUrl: result.resolvedUrl,
        username: String(resolved.username).trim(),
        password: passwordEnc ? null : String(resolved.password),
        passwordEnc: passwordEnc || null,
        insecure: result.insecure,
        updatedAt: new Date().toISOString(),
      }

      // Atualiza a lista de servidores salvos (savedLists)
      const existingIdx = savedLists.value.findIndex(
        (l) => l.id === listId || (l.baseUrl === result.baseUrl && l.username === listItem.username),
      )
      const nextSaved = [...savedLists.value]
      if (existingIdx !== -1) {
        nextSaved[existingIdx] = listItem
      } else {
        nextSaved.push(listItem)
      }
      savedLists.value = nextSaved
      try {
        await storage.set(SAVED_LISTS_KEY, nextSaved)
      } catch (err) {
        console.warn('[auth] Falha ao persistir savedLists:', err)
      }

      // Objeto 100% plano: Proxies reativos não podem ser clonados pelo IndexedDB.
      const next = {
        id: listId,
        type: 'xtream',
        label: finalLabel,
        baseUrl: result.baseUrl,
        resolvedUrl: result.resolvedUrl,
        username: String(resolved.username).trim(),
        password: String(resolved.password),
        userInfo: result.userInfo,
        serverInfo: result.serverInfo,
        savedAt: new Date().toISOString(),
      }

      // Conta/servidor possivelmente diferente: descarta o catálogo anterior.
      try {
        const catalogStore = useCatalogStore()
        await catalogStore.resetCatalogState()
      } catch (_) {
        await clearCatalog()
      }
      try {
        const player = usePlayerStore()
        await player.reset()
      } catch (err) {
        console.warn('[auth] Falha ao limpar o player:', err)
      }

      // Sessão só depois da limpeza: se o app fechar no meio, não reabre na conta nova com o catálogo da antiga.
      try {
        await storage.set(SESSION_KEY, await toStoredSession(next))
      } catch (err) {
        console.warn('[auth] Não foi possível persistir a sessão:', err)
      }

      session.value = next
      hydrated.value = true
      return true
    } catch (err) {
      console.warn('[auth] Falha no login:', err && (err.code || err.message), err && (err.technicalDetail || err.detail))
      if (err && (err.code === 'missing_credentials' || err.code === 'MISSING_CREDENTIALS')) {
        error.value = MISSING_CREDENTIALS_ERROR
      } else {
        error.value = describeError(err).message
      }
      errorDetail.value = describeError(err).detail
      return false
    } finally {
      loading.value = false
    }
  }

  /** Alterna entre listas salvas sem precisar digitar novamente. */
  async function switchList(listId) {
    if (loading.value) return false
    const item = savedLists.value.find((l) => l.id === listId)
    if (!item) {
      error.value = 'Lista não encontrada.'
      return false
    }

    loading.value = true
    error.value = ''
    errorDetail.value = ''
    try {
      if (item.type === 'm3u') {
        const urls = await revealM3u(item)
        if (!urls) throw new XtreamError(ERROR_CODES.SAVED_DATA_UNREADABLE, 'URL da lista não pôde ser decifrada')
        const next = {
          id: item.id,
          type: 'm3u',
          label: item.label,
          baseUrl: urls.baseUrl,
          resolvedUrl: urls.resolvedUrl,
          username: item.username || 'M3U Playlist',
          password: '',
          userInfo: { auth: 1, status: 'Active', exp_date: null },
          serverInfo: { port: '', server_protocol: 'http' },
          savedAt: new Date().toISOString(),
        }

        try {
          const catalogStore = useCatalogStore()
          await catalogStore.resetCatalogState()
        } catch (_) {
          await clearCatalog()
        }
        try {
          const player = usePlayerStore()
          await player.reset()
        } catch (err) {
          console.warn('[auth] Falha ao limpar o player:', err)
        }
        await storage.set(SESSION_KEY, await toStoredSession(next))
        // A sessão nova vale já: baixar a M3U aqui deixava o Início carregar seções com a sessão antiga durante o
        // download e gravar a lista velha por cima (auditoria 2026-11-27, item 1). O catálogo baixa a lista nova
        // quando a tela pede (importM3uOnce do catalogStore).
        session.value = next
        return true
      }

      let password = item.password
      if (!password && item.passwordEnc) {
        password = await decryptSecret(item.passwordEnc)
      }
      if (!password) {
        throw new XtreamError(ERROR_CODES.SAVED_DATA_UNREADABLE, 'Senha salva não pôde ser decifrada')
      }

      const result = await authenticate({ dns: item.baseUrl, username: item.username, password })

      const next = {
        id: item.id,
        type: 'xtream',
        label: item.label,
        baseUrl: result.baseUrl,
        resolvedUrl: result.resolvedUrl,
        username: item.username,
        password: String(password),
        userInfo: result.userInfo,
        serverInfo: result.serverInfo,
        savedAt: new Date().toISOString(),
      }

      try {
        const catalogStore = useCatalogStore()
        await catalogStore.resetCatalogState()
      } catch (_) {
        await clearCatalog()
      }
      try {
        const player = usePlayerStore()
        await player.reset()
      } catch (err) {
        console.warn('[auth] Falha ao limpar o player:', err)
      }
      await storage.set(SESSION_KEY, await toStoredSession(next))

      session.value = next
      return true
    } catch (err) {
      console.warn('[auth] Falha ao alternar lista:', err)
      const described = describeError(err)
      error.value = described.message
      errorDetail.value = described.detail
      return false
    } finally {
      loading.value = false
    }
  }

  /**
   * Remove uma lista salva. Se for a ativa, troca antes para a próxima: se a troca falhar (ex.: sem rede) a lista
   * continua salva, em vez de deixar a sessão presa a uma lista que não existe mais.
   * @returns {Promise<boolean>} false se não foi possível trocar de lista (nada foi removido).
   */
  async function removeList(listId) {
    const remaining = savedLists.value.filter((l) => l.id !== listId)
    const wasActive = Boolean(session.value && session.value.id === listId)
    if (wasActive && remaining.length > 0 && !(await switchList(remaining[0].id))) return false

    savedLists.value = remaining
    try {
      await storage.set(SAVED_LISTS_KEY, remaining)
    } catch (err) {
      console.warn('[auth] Falha ao atualizar savedLists após remoção:', err)
    }
    if (wasActive && remaining.length === 0) await logout()
    // Histórico, fila e escolhas parentais desta lista, em todos os perfis: o link M3U leva a senha da lista.
    const profileIds = useProfileStore().profiles.map((p) => p.id).concat('default')
    const keys = profileIds.flatMap((p) =>
      ['player:customQueue', 'player:watchHistory', 'parental:categories'].map((prefix) => `${prefix}:${p}:${listId}`),
    )
    await Promise.all(keys.map((k) => storage.remove(k).catch(() => {})))
    return true
  }

  async function logout() {
    session.value = null
    error.value = ''
    errorDetail.value = ''
    try {
      const catalogStore = useCatalogStore()
      await catalogStore.resetCatalogState()
    } catch (_) {
      await clearCatalog()
    }
    try {
      const player = usePlayerStore()
      await player.reset()
    } catch (err) {
      console.warn('[auth] Falha ao limpar o player:', err)
    }
    try {
      await storage.remove(SESSION_KEY)
    } catch (err) {
      console.warn('[auth] Falha ao remover sessão:', err)
    }
  }

  function clearError() {
    error.value = ''
    errorDetail.value = ''
  }

  return {
    session,
    savedLists,
    hydrated,
    loading,
    error,
    errorDetail,
    isAuthenticated,
    username,
    currentListId,
    activeListLabel,
    apiBase,
    credentials,
    hydrate,
    login,
    switchList,
    removeList,
    logout,
    clearError,
  }
})
