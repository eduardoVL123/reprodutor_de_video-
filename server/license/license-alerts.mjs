/**
 * Avisos para o dono: o que antes ficava só no log (console.warn) e ninguém lia a tempo. Cada `key` manda no máximo uma
 * vez por `everyMs` (tabela `alerts` no D1, vale para todos os isolates); o texto vai sempre para o log também.
 * O texto leva só ids internos (pedido, assinatura): nada de e-mail, IP ou chave de aparelho, porque sai da Cloudflare.
 */
export const ALERT_EVERY_MS = 6 * 3600 * 1000

/** `send(text)`: entrega o aviso (Telegram no Worker); null = só log (Node local e testes). */
export function createAlerts({ db, now = Date.now, send = null }) {
  return async function alert(key, text, everyMs = ALERT_EVERY_MS) {
    console.warn(text)
    if (!send) return false
    try {
      const at = now()
      // Só grava (e devolve linha) se a chave nunca mandou ou mandou há mais de everyMs: atômico entre isolates.
      const row = await db
        .prepare(
          `INSERT INTO alerts (key, sent_at) VALUES (?, ?)
           ON CONFLICT (key) DO UPDATE SET sent_at = excluded.sent_at WHERE alerts.sent_at <= ?
           RETURNING sent_at`,
        )
        .bind(key, at, at - everyMs)
        .first()
      if (!row) return false
      await send(text)
      return true
    } catch (err) {
      // Aviso que falhou não pode derrubar o pedido nem o cron que o gerou.
      console.warn(`[alerta] não enviado: ${err && err.message}`)
      return false
    }
  }
}

/** Bot do Telegram (segredos TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID); null se faltar algum. */
export function telegramSender({ token, chatId, fetchImpl = (...a) => fetch(...a) }) {
  if (!token || !chatId) return null
  return async (text) => {
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: `Pulse Player\n${text}`, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(5000), // Telegram lento não segura o pedido nem o cron
    })
    if (!res.ok) throw new Error(`Telegram respondeu ${res.status}`)
  }
}
