<script setup>
import { ref, nextTick, onBeforeUnmount } from 'vue'
import { useAuthStore, listDisplayName } from '@/stores/authStore'
import { registerBackHandler, pushFocusScope, focusFirstIn } from '@/utils/spatialNavigation'
import PairPanel from '@/components/PairPanel.vue'
import SiteInboxPrompt from '@/components/SiteInboxPrompt.vue'
import { isPairingAvailable } from '@/services/pairingApi'
import { useLicenseStore } from '@/stores/licenseStore'
import { isStoreBuild } from '@/services/licenseApi'
import { describeError } from '@/services/xtreamApi'

/**
 * Gerenciador de listas (servidores/playlists salvos). O pai abre com `open()` (via ref) e é
 * avisado por `changed` quando a lista ativa muda (ativar ou adicionar) e por `logged-out`
 * quando o usuário sai da conta. Cuida do próprio foco, escopo de navegação e tecla Voltar.
 */
const emit = defineEmits(['changed', 'logged-out'])

const auth = useAuthStore()
const license = useLicenseStore()

const emptyForm = () => ({ label: '', dns: '', username: '', password: '' })

const isOpen = ref(false)
const formError = ref('')
const formErrorDetail = ref('')
const isConnecting = ref(false)
const isSwitching = ref(false)
const form = ref(emptyForm())

/** RFC-016: a coluna "Adicionar" mostra o formulário ou o painel do celular (só com o pareamento configurado). */
const pairingOn = isPairingAvailable()
const view = ref('form') // 'form' | 'pair'

let triggerId = 'acc-lists'
let popScope = null
let cleanupBack = null

function clearErrors() {
  formError.value = ''
  formErrorDetail.value = ''
}

function release() {
  if (popScope) {
    popScope()
    popScope = null
  }
  if (cleanupBack) {
    cleanupBack()
    cleanupBack = null
  }
}

function open() {
  triggerId = document.activeElement?.id || 'acc-lists'
  isOpen.value = true
  view.value = 'form'
  clearErrors()
  form.value = emptyForm()

  nextTick(() => {
    const el = document.getElementById('modal-lists')
    if (el) {
      if (popScope) popScope()
      popScope = pushFocusScope(el)
      focusFirstIn(el)
    }
  })

  if (cleanupBack) cleanupBack()
  cleanupBack = registerBackHandler(() => {
    if (!isOpen.value) return false
    if (view.value === 'pair') showForm() // Voltar sai do painel do celular antes de fechar o modal
    else close()
    return true
  })
}

function showPair() {
  clearErrors()
  view.value = 'pair'
}

function showForm() {
  view.value = 'form'
  nextTick(() => document.getElementById('btn-pair-phone')?.focus())
}

function onPairDone() {
  close()
  emit('changed')
}

function close() {
  isOpen.value = false
  release()
  const idToFocus = triggerId || 'acc-lists'
  nextTick(() => {
    document.getElementById(idToFocus)?.focus()
  })
}

async function switchList(listId) {
  try {
    isSwitching.value = true
    clearErrors()
    const ok = await auth.switchList(listId)
    if (!ok) {
      formError.value = auth.error || 'Não foi possível alternar para a lista selecionada.'
      formErrorDetail.value = auth.errorDetail || ''
      return
    }
    close()
    emit('changed')
  } catch (err) {
    const described = describeError(err)
    formError.value = described.message
    formErrorDetail.value = described.detail
  } finally {
    isSwitching.value = false
  }
}

// Excluir apaga também a senha salva e, com o controle remoto, um OK sem querer é fácil: o 1º aperte só pede confirmação.
const confirmRemoveId = ref('')

function askRemove(listId) {
  if (confirmRemoveId.value !== listId) {
    confirmRemoveId.value = listId
    return
  }
  confirmRemoveId.value = ''
  removeList(listId)
}

async function removeList(listId) {
  try {
    clearErrors()
    const activeBefore = auth.currentListId
    const ok = await auth.removeList(listId)
    if (!ok) {
      formError.value = auth.error || 'Não foi possível trocar para outra lista; a lista não foi excluída.'
      formErrorDetail.value = auth.errorDetail || ''
    } else if (!auth.isAuthenticated) {
      close()
      emit('logged-out')
    } else if (auth.currentListId !== activeBefore) {
      close()
      emit('changed')
    }
  } catch (err) {
    const described = describeError(err)
    formError.value = described.message
    formErrorDetail.value = described.detail
  }
}

async function addList() {
  if (!form.value.dns) {
    formError.value = 'Informe o endereço do servidor ou da playlist.'
    formErrorDetail.value = 'Campo de endereço vazio.'
    return
  }

  try {
    isConnecting.value = true
    clearErrors()
    const ok = await auth.login({
      dns: form.value.dns,
      username: form.value.username,
      password: form.value.password,
      label: form.value.label || '',
    })
    if (!ok) {
      formError.value = auth.error || 'Não foi possível conectar a esta lista. Verifique os dados.'
      formErrorDetail.value = auth.errorDetail || ''
      return
    }
    close()
    emit('changed')
  } catch (err) {
    const described = describeError(err)
    formError.value = described.message
    formErrorDetail.value = described.detail
  } finally {
    isConnecting.value = false
  }
}

async function logout() {
  await auth.logout()
  close()
  emit('logged-out')
}

onBeforeUnmount(release)

defineExpose({ open, close, isOpen })
</script>

<template>
  <div
    v-if="isOpen"
    id="modal-lists"
    class="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-12 select-none"
    role="dialog"
    aria-modal="true"
    data-focus-group="modal-lists-dialog"
  >
    <!-- No celular deitado o modal inteiro rola (as partes não disputam a altura da tela). -->
    <div
      class="w-full max-w-[70rem] max-h-full bg-[#121215] border border-white/10 rounded-2xl p-8 flex flex-col shadow-2xl phone:p-4 phone:overflow-y-auto phone-portrait:max-h-full"
    >
      <!-- Topo do modal -->
      <header class="flex items-center justify-between gap-4 pb-5 border-b border-white/[0.08] phone:pb-3">
        <div class="min-w-0">
          <h2 class="text-tv-xl font-bold text-white tracking-tight phone:text-2xl">Gerenciador de Listas</h2>
          <p class="text-tv-xs text-neutral-400 mt-1 phone:hidden">
            Alterne entre suas listas cadastradas ou adicione um novo servidor ou playlist
          </p>
        </div>
        <button
          id="modal-close-btn"
          type="button"
          class="tv-btn !px-4 !py-2 text-tv-sm flex items-center gap-2"
          @click="close"
        >
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
          <span>Fechar</span>
        </button>
      </header>

      <!-- RFC-018: o código do aparelho serve para assinar, para Minha TV no site e para o suporte. No topo: no fim da
           tela ele ficava escondido embaixo do formulário no celular. -->
      <p v-if="license.code" id="device-code" class="mt-4 text-tv-sm text-neutral-300 phone:mt-3">
        Código do aparelho: <span class="font-mono font-bold tracking-widest text-tv-accent">{{ license.code }}</span>
        <!-- Versão das lojas: nada que leve a pagamento fora da loja (RFC-018 D4) -->
        <span class="block text-tv-xs text-neutral-500">{{ isStoreBuild() ? 'Use em Minha TV no site.' : 'Use para assinar e em Minha TV no site.' }}</span>
      </p>

      <!-- Mensagem de erro -->
      <div
        v-if="formError"
        class="mt-4 p-4 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-tv-xs flex flex-col gap-2"
        role="alert"
      >
        <div class="flex items-center gap-2">
          <svg class="w-4 h-4 text-red-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span class="font-semibold">{{ formError }}</span>
        </div>
        <p
          v-if="formErrorDetail"
          class="font-mono text-tv-xs text-red-300/90 bg-black/50 border border-red-500/20 rounded p-2.5 break-all"
        >
          Causa técnica: {{ formErrorDetail }}
        </p>
      </div>

      <!-- Conteúdo do modal: 2 colunas -->
      <div class="grid grid-cols-2 gap-8 flex-1 min-h-0 pt-6 phone:flex-none phone:gap-4 phone:pt-3 phone-portrait:grid-cols-1 phone-portrait:gap-6">
        <!-- Coluna 1: listas salvas. Cada coluna é um grupo de foco: Esquerda/Direita atravessam de uma para a outra
             mesmo quando os botões não estão na mesma altura. -->
        <div class="flex flex-col min-h-0" data-focus-group="modal-lists-saved">
          <h3 class="text-tv-sm font-bold text-neutral-200 mb-3 uppercase tracking-wider">
            Listas Salvas ({{ auth.savedLists.length }})
          </h3>

          <div class="flex-1 overflow-y-auto pr-3 space-y-3">
            <div
              v-for="(list, index) in auth.savedLists"
              :id="'saved-list-card-' + list.id"
              :key="list.id"
              class="rounded-xl border p-4 flex items-center justify-between transition-colors"
              :class="
                list.id === auth.currentListId
                  ? 'border-tv-accent bg-white/[0.04]'
                  : 'border-white/10 bg-white/[0.02]'
              "
            >
              <div class="min-w-0 pr-3">
                <div class="flex items-center gap-2.5 phone-portrait:flex-wrap phone-portrait:gap-y-1">
                  <span class="text-tv-sm font-bold text-white truncate">
                    {{ listDisplayName(list, index) }}
                  </span>
                  <span
                    v-if="list.id === auth.currentListId"
                    class="px-2 py-0.5 rounded text-tv-xs font-bold whitespace-nowrap shrink-0 bg-[#10b981]/15 text-[#10b981] border border-[#10b981]/30 uppercase"
                  >
                    ATIVA
                  </span>
                  <span
                    v-if="list.insecure"
                    class="px-2 py-0.5 rounded text-tv-xs font-bold whitespace-nowrap shrink-0 bg-[#f59e0b]/15 text-[#f59e0b] border border-[#f59e0b]/30 uppercase"
                  >
                    SEM CRIPTOGRAFIA
                  </span>
                </div>
              </div>

              <div class="flex items-center gap-2 shrink-0">
                <button
                  v-if="list.id !== auth.currentListId"
                  :id="'btn-switch-' + list.id"
                  type="button"
                  class="tv-btn tv-btn-primary !px-4 !py-1.5 text-tv-xs font-semibold"
                  :disabled="isSwitching"
                  @click="switchList(list.id)"
                >
                  Ativar
                </button>

                <button
                  :id="'btn-remove-' + list.id"
                  type="button"
                  class="tv-btn !p-2 whitespace-nowrap"
                  :class="confirmRemoveId === list.id ? '!px-4 text-red-300 border-red-400' : 'text-neutral-400 hover:text-red-400'"
                  :title="confirmRemoveId === list.id ? 'Aperte de novo para excluir' : 'Excluir lista'"
                  @click="askRemove(list.id)"
                  @blur="confirmRemoveId = ''"
                >
                  <span v-if="confirmRemoveId === list.id" class="text-tv-xs font-semibold">Confirmar exclusão</span>
                  <svg v-else class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75">
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                  </svg>
                </button>
              </div>
            </div>

            <div
              v-if="auth.savedLists.length === 0"
              class="text-tv-sm text-neutral-500 py-6 text-center"
            >
              Nenhuma lista adicional cadastrada.
            </div>
          </div>

          <!-- Botão Sair da Conta -->
          <div class="pt-4 border-t border-white/[0.06] mt-auto">
            <button
              id="btn-modal-logout"
              type="button"
              class="tv-btn !px-4 !py-2 text-tv-xs text-red-400 hover:text-red-300 flex items-center gap-2"
              @click="logout"
            >
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              <span>Sair da conta atual</span>
            </button>
          </div>
        </div>

        <!-- Coluna 2: adicionar nova lista -->
        <div
          class="flex flex-col min-h-0 pl-6 border-l border-white/[0.08] phone:pl-4 phone-portrait:pl-0 phone-portrait:border-l-0 phone-portrait:pt-5 phone-portrait:border-t"
          data-focus-group="modal-lists-add"
        >
          <h3 class="text-tv-sm font-bold text-neutral-200 mb-1 uppercase tracking-wider">
            Adicionar Nova Lista
          </h3>

          <div v-if="view === 'pair'" class="flex-1 min-h-0 flex flex-col overflow-y-auto pr-2 pb-2">
            <PairPanel class="flex-1" :qr-rem="11" compact show-manual @manual="showForm" @done="onPairDone" />
          </div>

          <template v-else>
            <p class="text-tv-xs text-neutral-400 mb-3 phone:hidden desktop:hidden">
              Navegue com as setas e pressione OK para abrir o teclado
            </p>

            <template v-if="pairingOn">
              <button id="btn-pair-phone" type="button" class="tv-btn tv-btn-primary w-full !py-3 mb-2" @click="showPair">
                Enviar pelo celular
              </button>
              <p class="mb-3 text-center text-tv-xs text-neutral-500">ou digite</p>
            </template>

            <!-- pb-[20rem]: espaço para o teclado da TV, só enquanto ele está aberto (body.tv-keyboard-open) -->
            <form class="space-y-3.5 overflow-y-auto pr-2 pb-2 [.tv-keyboard-open_&]:pb-[20rem]" @submit.prevent="addList">
              <div>
                <label for="new-list-label" class="block text-tv-xs text-neutral-400 mb-1 font-medium">
                  Nome / Apelido (opcional)
                </label>
                <input
                  id="new-list-label"
                  v-model="form.label"
                  type="text"
                  readonly="readonly"
                  data-tv-editing="false"
                  class="tv-input w-full"
                  placeholder="Ex: Minha lista"
                />
              </div>

              <div>
                <label for="new-list-dns" class="block text-tv-xs text-neutral-400 mb-1 font-medium">
                  Link Curto ou URL do Servidor
                </label>
                <input
                  id="new-list-dns"
                  v-model="form.dns"
                  type="text"
                  autocomplete="off"
                  autocapitalize="off"
                  autocorrect="off"
                  spellcheck="false"
                  readonly="readonly"
                  data-tv-editing="false"
                  class="tv-input w-full"
                  placeholder="Ex: servidor.com:8080"
                />
              </div>

              <div>
                <label for="new-list-user" class="block text-tv-xs text-neutral-400 mb-1 font-medium">
                  Usuário (opcional para link curto)
                </label>
                <input
                  id="new-list-user"
                  v-model="form.username"
                  type="text"
                  autocomplete="off"
                  autocapitalize="off"
                  autocorrect="off"
                  spellcheck="false"
                  readonly="readonly"
                  data-tv-editing="false"
                  class="tv-input w-full"
                  placeholder="Seu usuário"
                />
              </div>

              <div>
                <label for="new-list-pass" class="block text-tv-xs text-neutral-400 mb-1 font-medium">
                  Senha (opcional para link curto)
                </label>
                <input
                  id="new-list-pass"
                  v-model="form.password"
                  type="text"
                  autocomplete="off"
                  autocapitalize="off"
                  autocorrect="off"
                  spellcheck="false"
                  readonly="readonly"
                  data-tv-editing="false"
                  class="tv-input w-full"
                  placeholder="Sua senha"
                />
              </div>

              <div class="pt-2">
                <button
                  id="btn-save-new-list"
                  type="submit"
                  class="tv-btn tv-btn-primary w-full !py-3 font-semibold flex items-center justify-center gap-2 text-tv-sm"
                  :disabled="isConnecting"
                >
                  <svg
                    v-if="isConnecting"
                    class="w-4 h-4 animate-spin text-black"
                    viewBox="0 0 24 24"
                    fill="none"
                  >
                    <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.5" opacity="0.25" />
                    <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
                  </svg>
                  <span>{{ isConnecting ? 'Conectando...' : 'Conectar e Salvar Lista' }}</span>
                </button>
              </div>
            </form>
          </template>
        </div>
      </div>

      <!-- RFC-021: lista enviada pelo site chega aqui também (a TV confirma antes) -->
      <div class="px-10 pb-6 phone:px-0 phone:pb-0">
        <SiteInboxPrompt :dialog="false" />
      </div>
    </div>
  </div>
</template>
