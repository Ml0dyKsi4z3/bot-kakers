// Walidacja Steam trade linku. Bez zależności od discord.js.
//
// Prawidłowy link wygląda tak:
//   https://steamcommunity.com/tradeoffer/new/?partner=123456789&token=AbCdEfGh
//
// Z wklejonego tekstu wyciągamy TYLKO taki link i zapisujemy jego znormalizowaną postać
// (zawsze https i dokładnie ta domena), więc do bazy i do panelu nie trafi nic innego.
const TRADE_RE = /https?:\/\/(?:www\.)?steamcommunity\.com\/tradeoffer\/new\/\?partner=(\d{1,12})&token=([A-Za-z0-9_-]{4,16})(?![A-Za-z0-9_-])/i;

/** Zwraca znormalizowany trade link albo null, jeśli tekst nie zawiera prawidłowego linku. */
function normalizeTradeLink(raw) {
  const m = String(raw ?? '').match(TRADE_RE);
  return m ? `https://steamcommunity.com/tradeoffer/new/?partner=${m[1]}&token=${m[2]}` : null;
}

/** Czy wartość jest dokładnie znormalizowanym trade linkiem (użyteczne przed zrobieniem z niej linku w HTML). */
const isTradeLink = (value) => typeof value === 'string' && normalizeTradeLink(value) === value;

module.exports = { normalizeTradeLink, isTradeLink };
