import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { checkSize, MAX_PACKAGE_BYTES, rooibosPassed, buildConfig, checkLicenseKey } from '../scripts/roku.mjs'
import { OUTPUTS, over } from '../scripts/make-roku-ui.mjs'

const manifest = Object.fromEntries(
  readFileSync('roku/manifest', 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.includes('='))
    .map((line) => line.split('=').map((part) => part.trim())),
)

/** Largura e altura do cabeçalho IHDR do PNG. */
function pngSize(path) {
  const buf = readFileSync(path)
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)]
}

describe('app Roku — manifest e ativos exigidos pela loja', () => {
  it('declara as chaves que a análise estática da Roku exige', () => {
    expect(manifest).toMatchObject({ title: 'Pulse Player', ui_resolutions: 'fhd', rsg_version: '1.3' })
  })

  it.each([
    ['mm_icon_focus_fhd', 540, 405],
    ['mm_icon_focus_hd', 290, 218],
    ['splash_screen_fhd', 1920, 1080],
    ['splash_screen_hd', 1280, 720],
  ])('%s aponta para uma imagem %ix%i', (key, width, height) => {
    expect(manifest[key]).toMatch(/^pkg:\/images\/.+\.png$/)
    expect(pngSize(manifest[key].replace('pkg:/', 'roku/'))).toEqual([width, height])
  })

  it('splash usa o fundo grafite da marca', () => {
    expect(manifest.splash_color).toBe('#0B0F0C')
  })
})

describe('app Roku — imagens da interface (npm run roku:ui)', () => {
  it.each(OUTPUTS.map(([name, render]) => [name, render]))('%s está igual ao que o script gera', (name, render) => {
    expect(readFileSync(`roku/images/ui/${name}`).equals(render())).toBe(true)
  })

  it('mistura cores com opacidade como o navegador (white/10 sobre o painel #121215)', () => {
    // 255 × 0,1 + 18 × 0,9 = 41,7 → 42; 255 × 0,1 + 21 × 0,9 = 44,4 → 44
    expect(over([255, 255, 255], 0.1, [18, 18, 21])).toEqual([42, 42, 44])
  })

  it('9-patch tem a marca preta de 1 px no topo e na esquerda', () => {
    const buf = readFileSync('roku/images/ui/btn.9.png')
    expect(buf.subarray(1, 4).toString('ascii')).toBe('PNG')
    expect(pngSize('roku/images/ui/btn.9.png')).toEqual([19, 19]) // 2 × raio 8 + 1, mais a borda da marca
  })
})

describe('app Roku — resultado dos testes Rooibos no simulador', () => {
  it.each([
    ['RESULT: Success\n[Rooibos Result]: PASS\n[Rooibos Shutdown]', true],
    ['RESULT: Fail\n[Rooibos Result]: FAIL\n[Rooibos Shutdown]', false],
    ['>>>>>> It: trava aqui', false], // travou ou quebrou antes do relatório
    ['', false],
  ])('%j → passou=%s', (output, passed) => {
    expect(rooibosPassed(output)).toBe(passed)
  })
})

describe('app Roku — limite de tamanho do pacote', () => {
  it('aceita até 4 MB e recusa acima', () => {
    expect(checkSize(MAX_PACKAGE_BYTES)).toBe(MAX_PACKAGE_BYTES)
    expect(() => checkSize(MAX_PACKAGE_BYTES + 1)).toThrow(/limite/)
  })
})

describe('app Roku — configuração do build (pkg:/build-config.json)', () => {
  it('leva o endereço do pareamento sem a barra final; sem ele o pareamento fica desligado', () => {
    expect(buildConfig({ PULSE_PAIR_BASE_URL: ' https://par.exemplo.com/ ' }).pairBaseUrl).toBe('https://par.exemplo.com')
    expect(buildConfig({ VITE_PAIR_BASE_URL: 'http://localhost:8788' }).pairBaseUrl).toBe('http://localhost:8788')
    expect(buildConfig({})).toEqual({ pairBaseUrl: '', demoPlaylistUrl: '', licenseBaseUrl: '' })
    expect(buildConfig({ PULSE_LICENSE_BASE_URL: 'https://pulseplayer.com.br/' }).licenseBaseUrl).toBe('https://pulseplayer.com.br')
  })

  it('leva a lista de demonstração dos revisores (PULSE_DEMO_PLAYLIST_URL do CI ou VITE_ do web)', () => {
    expect(buildConfig({ PULSE_DEMO_PLAYLIST_URL: ' https://exemplo.com/demo.m3u ' }).demoPlaylistUrl).toBe('https://exemplo.com/demo.m3u')
    expect(buildConfig({ VITE_DEMO_PLAYLIST_URL: 'https://exemplo.com/d.m3u' }).demoPlaylistUrl).toBe('https://exemplo.com/d.m3u')
  })
})

describe('app Roku — chave pública RSA da licença (pkg:/license-rsa.pem)', () => {
  it('o par do make-license-keys --rsa sai em PEM e o build aceita, inclusive com \n escrito numa linha só (CI)', async () => {
    const { rsaPair } = await import('../scripts/make-license-keys.mjs')
    const { licenseRsaPem } = await import('../scripts/roku.mjs')
    const { publicPem, privateJwk } = await rsaPair()
    expect(JSON.parse(privateJwk).kty).toBe('RSA')
    expect(licenseRsaPem({ PULSE_LICENSE_RSA_PUBLIC_KEY: publicPem })).toBe(publicPem)
    expect(licenseRsaPem({ PULSE_LICENSE_RSA_PUBLIC_KEY: publicPem.trim().replace(/\n/g, '\n') })).toBe(publicPem)
    expect(licenseRsaPem({})).toBe('')
    expect(licenseRsaPem({ PULSE_LICENSE_RSA_PUBLIC_KEY: 'não é pem' })).toBe('')
  })
})

describe('app Roku — licença ligada exige a chave RSA (auditoria 2026-11-26, item 5)', () => {
  const PEM = '-----BEGIN PUBLIC KEY-----\nMIIB\n-----END PUBLIC KEY-----\n'
  it('sem a chave o build falha: o app aceitaria qualquer resposta de licença', () => {
    expect(() => checkLicenseKey({ licenseBaseUrl: 'https://pulseplayer.com.br' }, '')).toThrow(/PULSE_LICENSE_RSA_PUBLIC_KEY/)
  })
  it('com a chave, sem licença ou com o servidor local do simulador, segue', () => {
    expect(() => checkLicenseKey({ licenseBaseUrl: 'https://pulseplayer.com.br' }, PEM)).not.toThrow()
    expect(() => checkLicenseKey({ licenseBaseUrl: '' }, '')).not.toThrow()
    expect(() => checkLicenseKey({ licenseBaseUrl: 'http://localhost:8789' }, '')).not.toThrow()
  })
})

describe('app Roku — tela de bloqueio só com o Roku Pay (D8)', () => {
  it('nenhum texto da tela cita site, QR, código de ativação, preço de fora ou outra forma de pagar', () => {
    const source = readFileSync('roku/components/screens/ActivationScreen.bs', 'utf8')
    // Só os textos entre aspas: comentários podem explicar a regra.
    const texts = [...source.matchAll(/"([^"\n]*)"/g)].map((m) => m[1]).join(' | ')
    for (const banned of [/qr/i, /site/i, /c[óo]digo/i, /https?:/i, /pix/i, /cart[ãa]o/i, /mercado ?pago/i, /\bR\$/]) {
      expect(texts).not.toMatch(banned)
    }
    expect(texts).toMatch(/Assinar/)
  })
})

describe('app Roku — build gratuito sem Roku Pay (npm run roku:build:free)', () => {
  // A análise estática da Roku cobra a RP 4.5 (Enhanced Subscription Recovery) de todo pacote que chama o Roku Pay;
  // a 1ª publicação sai sem assinatura e sem nenhuma dessas chamadas.
  const ROKU_PAY = /ChannelStore|DoRecovery|inDunning|getAllPurchases|doOrder|getCatalog/
  it('troca os arquivos do Roku Pay por substitutos sem nenhuma chamada a ele', () => {
    const free = JSON.parse(readFileSync('bsconfig.free.json', 'utf8'))
    for (const file of ['source/license/rokupay.bs', 'components/screens/HomeRecovery.bs', 'components/screens/ActivationScreen.bs']) {
      expect(free.files).toContain(`!${file}`)
    }
    for (const stub of ['roku/free/HomeRecovery.bs', 'roku/free/ActivationScreen.bs']) {
      expect(readFileSync(stub, 'utf8')).not.toMatch(ROKU_PAY)
    }
  })
  it('o Roku Pay só aparece nos arquivos que o build gratuito troca', () => {
    const swapped = ['roku/source/license/rokupay.bs', 'roku/components/screens/HomeRecovery.bs', 'roku/components/screens/ActivationScreen.bs']
    const others = ['roku/source/license/licensing.bs', 'roku/components/screens/HomeScreen.bs', 'roku/components/screens/AccountTab.bs']
    for (const file of swapped) expect(readFileSync(file, 'utf8')).toMatch(ROKU_PAY)
    for (const file of others) expect(readFileSync(file, 'utf8').replace(/^\s*'.*$/gm, '')).not.toMatch(ROKU_PAY)
  })
})

describe('app Roku — controle parental chega a toda Task que filtra', () => {
  it('quem cria uma Task com o campo "parental" preenche esse campo (senão nada é filtrado)', () => {
    const dir = 'roku/components'
    const tasks = readdirSync(`${dir}/tasks`)
      .filter((file) => file.endsWith('.xml') && /<field id="parental"/.test(readFileSync(`${dir}/tasks/${file}`, 'utf8')))
      .map((file) => file.replace('.xml', ''))
    expect(tasks.length).toBeGreaterThan(0)
    const screens = readdirSync(`${dir}/screens`).filter((file) => file.endsWith('.bs'))
    const missing = []
    for (const task of tasks) {
      for (const file of screens) {
        const code = readFileSync(`${dir}/screens/${file}`, 'utf8')
        for (const created of code.matchAll(new RegExp(String.raw`(\S+) = CreateObject\("roSGNode", "${task}"\)`, 'g'))) {
          if (!code.includes(`${created[1]}.parental =`)) missing.push(`${file} → ${task}`)
        }
      }
    }
    expect(missing).toEqual([])
  })
})
