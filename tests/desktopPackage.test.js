import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'

const read = (file) => readFileSync(file, 'utf8')
const pkg = JSON.parse(read('package.json'))
const builderFile = 'desktop/electron-builder.json'
const builder = () => JSON.parse(read(builderFile))

describe('pacote do app de PC (RFC-027)', () => {
  it('electron-builder.json existe', () => {
    expect(existsSync(builderFile)).toBe(true)
  })

  it('só Microsoft Store: alvo único appx x64, sem nsis nem publish (decisão do dono, RFC-024)', () => {
    const cfg = builder()
    expect(cfg.appId).toBe('com.pulseplayer.app')
    expect(cfg.productName).toBe('Pulse Player')
    expect(cfg.win.target).toEqual([{ target: 'appx', arch: ['x64'] }])
    expect(JSON.stringify(cfg)).not.toMatch(/nsis/i)
    expect(cfg.publish).toBeNull()
  })

  it('o pacote leva só o build e o Electron, nunca código-fonte, servidor ou .env', () => {
    const { files } = builder()
    // dist/ já é bundle único: node_modules no asar seria ~49 MB de peso morto
    expect(files).toEqual(['dist/**', 'desktop/main.cjs', 'desktop/preload.cjs', 'desktop/rules.cjs', 'package.json', '!node_modules/**'])
  })

  it('appx com a cor da marca e os ícones gerados pelo npm run icons', () => {
    const cfg = builder()
    expect(cfg.directories.buildResources).toBe('desktop/build')
    expect(cfg.appx.backgroundColor).toBe('#0B0F0C')
    const icons = read('scripts/make-tv-icons.mjs')
    for (const name of ['StoreLogo', 'Square44x44Logo', 'Square150x150Logo', 'Wide310x150Logo']) {
      expect(icons).toContain(`desktop/build/appx/${name}.png`)
    }
  })

  it('ícone do .exe e da janela é o do Pulse, não o padrão do Electron', () => {
    expect(builder().win.icon).toBe('desktop/build/icon.png')
    expect(read('scripts/make-tv-icons.mjs')).toContain("['desktop/build/icon.png', { width: 256, height: 256 }]")
  })

  it('descrição do manifesto fala do PC, não das TVs (vem do package.json sem extraMetadata)', () => {
    const { description } = builder().extraMetadata
    expect(description).toMatch(/Windows/)
    expect(description).not.toMatch(/Tizen|webOS|TV/)
  })

  it('manifesto pede Windows 10 1809+ e declara o build testado (WACK reclama do 14316 de 2016)', () => {
    const { appx } = builder()
    expect(appx.minVersion).toBe('10.0.17763.0')
    expect(appx.maxVersionTested).toBe('10.0.26100.0')
  })

  it('build local = build do CI: licença, versão da loja e CSP vêm do desktop/build-env.json', () => {
    expect(pkg.scripts['desktop:build']).toMatch(/^vite build --mode desktop && /)
    expect(pkg.scripts.desktop).toMatch(/^vite build --mode desktop && /)
    const env = JSON.parse(read('desktop/build-env.json'))
    expect(env).toMatchObject({
      VITE_DESKTOP_BUILD: '1',
      VITE_LICENSE_STORE_BUILD: '1',
      VITE_LICENSE_BASE_URL: 'https://pulseplayer.com.br',
    })
    expect(env.VITE_LICENSE_PUBLIC_KEY).toMatch(/^\S{40,}$/)
  })

  it('identidade do pacote é a reservada no Partner Center (a Store recusa qualquer diferença)', () => {
    const { appx } = builder()
    expect(appx.identityName).toBe('eduardovalerio.PulsePlay')
    expect(appx.publisher).toBe('CN=941CB951-DCD3-4431-9FB2-EA6603853ACB')
    expect(appx.publisherDisplayName).toBe('eduardo_valerio')
    expect(JSON.stringify(appx)).not.toMatch(/PROVISORIO/)
    // "Pulse Player" já é de outro desenvolvedor na Store; o nome do manifesto tem de ser um dos reservados
    expect(appx.displayName).toBe('Pulse Play')
  })

  it('package.json aponta o Electron e tem o script da loja', () => {
    expect(pkg.main).toBe('desktop/main.cjs')
    expect(pkg.scripts['desktop:build']).toContain(`--config ${builderFile}`)
    expect(pkg.devDependencies['electron-builder']).toBeTruthy()
  })

  it('versão do PC = versionName do Android (a Store exige versão sempre maior)', () => {
    const versionName = /versionName "([^"]+)"/.exec(read('android/app/build.gradle'))[1]
    expect(pkg.version).toBe(versionName)
  })

  it('a saída do electron-builder fica fora do Git', () => {
    expect(read('.gitignore')).toMatch(/^release\/?$/m)
  })
})
