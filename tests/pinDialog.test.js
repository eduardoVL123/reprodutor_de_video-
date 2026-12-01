import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

async function setup() {
  const { defineComponent, ref } = await import('vue')
  const { initSpatialNavigation, stopSpatialNavigation } = await import('@/utils/spatialNavigation')
  const { default: PinDialog } = await import('@/components/PinDialog.vue')
  initSpatialNavigation()
  const submit = vi.fn(async () => true)
  const Host = defineComponent({
    components: { PinDialog },
    setup() {
      return { open: ref(false), submit }
    },
    template: `<button id="open-pin" @click="open = true">Controle parental</button>
      <PinDialog v-if="open" :submit="submit" @cancel="open = false" @done="open = false" />`,
  })
  const wrapper = mount(Host, { attachTo: document.body })
  document.getElementById('open-pin').focus()
  await wrapper.get('#open-pin').trigger('click')
  await flushPromises()
  return { wrapper, submit, stopSpatialNavigation }
}

describe('PinDialog — foco ao cancelar', () => {
  it.each(['Voltar', 'Cancelar'])('%s devolve foco ao botão de origem sem validar PIN', async (action) => {
    const { wrapper, submit, stopSpatialNavigation } = await setup()
    try {
      expect(document.activeElement.id).toBe('pin-input')
      if (action === 'Voltar') {
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Escape', keyCode: 27, bubbles: true, cancelable: true,
        }))
      } else {
        await wrapper.get('#pin-cancel').trigger('click')
      }
      await flushPromises()
      expect(document.getElementById('pin-input')).toBeNull()
      expect(document.activeElement.id).toBe('open-pin')
      expect(submit).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
      stopSpatialNavigation()
    }
  })
})
