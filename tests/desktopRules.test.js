import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'

const { withCors, isAppUrl, externalUrl, parseMachineGuid } = createRequire(import.meta.url)('../desktop/rules.cjs')

describe('desktop/rules.withCors', () => {
  it('troca os Access-Control-* do servidor pelos do app e mantém o resto', () => {
    const out = withCors({ 'Content-Type': ['video/mp2t'], 'access-control-allow-origin': ['https://outro.site'] }, 'GET')
    expect(out.responseHeaders['Content-Type']).toEqual(['video/mp2t'])
    expect(out.responseHeaders['access-control-allow-origin']).toBeUndefined()
    expect(out.responseHeaders['Access-Control-Allow-Origin']).toEqual(['*'])
    expect(out.responseHeaders['Access-Control-Expose-Headers']).toEqual(['Content-Length, Content-Range'])
    expect(out.statusLine).toBeUndefined()
  })

  it('preflight OPTIONS vira 204', () => {
    expect(withCors({}, 'OPTIONS').statusLine).toBe('HTTP/1.1 204 No Content')
  })

  it('aguenta resposta sem cabeçalhos', () => {
    expect(withCors(undefined, 'GET').responseHeaders['Access-Control-Allow-Origin']).toEqual(['*'])
  })
})

describe('desktop/rules.isAppUrl', () => {
  it('só file:// fica dentro da janela', () => {
    expect(isAppUrl('file:///C:/app/dist/index.html#/home')).toBe(true)
    expect(isAppUrl('https://pulseplayer.com.br')).toBe(false)
    expect(isAppUrl('javascript:alert(1)')).toBe(false)
  })
})

describe('desktop/rules.externalUrl', () => {
  it('abre fora só http(s)', () => {
    expect(externalUrl('https://wa.me/55')).toBe('https://wa.me/55')
    expect(externalUrl('HTTP://exemplo.com')).toBe('HTTP://exemplo.com')
  })

  it('bloqueia esquemas que executam ou abrem arquivo local', () => {
    for (const url of ['javascript:alert(1)', 'file:///C:/Windows/system32/calc.exe', 'smb://x/y', 'ms-settings:', '', null]) {
      expect(externalUrl(url)).toBeNull()
    }
  })
})

describe('desktop/rules.parseMachineGuid', () => {
  it('lê o GUID da saída do reg query', () => {
    const out = '\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography\r\n    MachineGuid    REG_SZ    3f2a9c1e-1b2c-4d5e-8f90-0a1b2c3d4e5f\r\n'
    expect(parseMachineGuid(out)).toBe('3f2a9c1e-1b2c-4d5e-8f90-0a1b2c3d4e5f')
  })

  it('devolve vazio quando não acha', () => {
    expect(parseMachineGuid('ERRO: chave não encontrada')).toBe('')
    expect(parseMachineGuid(undefined)).toBe('')
  })
})
