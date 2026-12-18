// embedbuttons.js: przyciski pod embedami z biblioteki (embed builder): linki, nadawanie ról, odpowiedzi i inne embedy.
// Działa „obok” panelpro.js: formularz embeda dostaje sekcję „Przyciski”, a po zapisie/wysłaniu bot dokłada przyciski do wysłanych wiadomości.
const db = require('../core/db.js');
const {
  Events,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} = require('discord.js');

let client = null;
let guildId = null;
const eph = MessageFlags.Ephemeral;
const MAX_BUTTONS = 25;
const FORM_ROWS = 10;
const TYPES = { link: '🔗 Link', role: '🎭 Rola (nadaj/zdejmij)', reply: '💬 Odpowiedź (tylko dla klikającego)', embed: '🧩 Inny embed (tylko dla klikającego)' };
const STYLES = { primary: ['Niebieski', ButtonStyle.Primary], secondary: ['Szary', ButtonStyle.Secondary], success: ['Zielony', ButtonStyle.Success], danger: ['Czerwony', ButtonStyle.Danger] };
const EMOJI_RE = /^(?:<a?:\w{2,32}:\d{15,22}>|\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}])*|[\u{1F1E6}-\u{1F1FF}]{2}|[0-9#*]\uFE0F?\u20E3)$/u;

const store = () => {
  const g = db.guild(guildId);
  g.embeds ??= {};
  return g.embeds;
};
const short = (e) => String(e?.message ?? e).slice(0, 120);
const rid = () => Math.random().toString(36).slice(2, 8);
const okUrl = (v) => {
  try {
    return ['http:', 'https:'].includes(new URL(v).protocol) && v.length <= 512;
  } catch {
    return false;
  }
};

// ---------- budowanie komponentów ----------
function toEmbed(d) {
  const e = new EmbedBuilder().setColor(d.color ?? 0x5865f2);
  if (d.title) e.setTitle(d.title);
  if (d.description) e.setDescription(d.description);
  if (d.url) e.setURL(d.url);
  if (d.author) e.setAuthor({ name: d.author });
  if (d.footer) e.setFooter({ text: d.footer });
  if (d.imageUrl) e.setImage(d.imageUrl);
  if (d.thumbnailUrl) e.setThumbnail(d.thumbnailUrl);
  if (d.fields?.length) e.addFields(d.fields);
  return e;
}

function buildRows(rec) {
  const rows = [];
  for (let i = 0; i < (rec.buttons ?? []).length && rows.length < 5; i += 5) {
    const row = new ActionRowBuilder();
    for (const b of rec.buttons.slice(i, i + 5)) {
      const btn = new ButtonBuilder();
      if (b.label) btn.setLabel(b.label);
      if (b.emoji) btn.setEmoji(b.emoji);
      if (b.type === 'link') btn.setStyle(ButtonStyle.Link).setURL(b.url);
      else btn.setStyle(STYLES[b.style]?.[1] ?? ButtonStyle.Secondary).setCustomId(`eb:${rec.id}:${b.id}`);
      row.addComponents(btn);
    }
    rows.push(row);
  }
  return rows;
}

/** Ustawia (lub usuwa) przyciski na wszystkich wysłanych kopiach embeda. Zwraca { ok, fail }. */
async function applyToSent(rec) {
  let ok = 0;
  let fail = 0;
  let lastErr = '';
  const components = buildRows(rec);
  for (const s of rec.sent ?? []) {
    try {
      const ch = await client.channels.fetch(s.channelId);
      const msg = await ch.messages.fetch(s.messageId);
      await msg.edit({ components, allowedMentions: { parse: [] } });
      ok++;
    } catch (err) {
      if (![10003, 10008].includes(err?.code)) {
        fail++;
        lastErr = short(err);
      }
    }
  }
  return { ok, fail, lastErr };
}

// ---------- kliknięcia ----------
async function onInteraction(i) {
  if (!i.isButton() || !i.customId.startsWith('eb:') || i.guildId !== guildId) return;
  try {
    const [, eid, bid] = i.customId.split(':');
    const rec = store()[eid];
    const b = rec?.buttons?.find((x) => x.id === bid);
    if (!b) return await i.reply({ content: '❌ Ten przycisk już nie istnieje.', flags: eph });
    if (b.type === 'reply') return await i.reply({ content: b.text, flags: eph, allowedMentions: { parse: [] } });
    if (b.type === 'embed') {
      const target = store()[b.embedId];
      if (!target) return await i.reply({ content: '❌ Ten embed został usunięty.', flags: eph });
      return await i.reply({ embeds: [toEmbed(target.data)], flags: eph, allowedMentions: { parse: [] } });
    }
    if (b.type === 'role') {
      const role = i.guild.roles.cache.get(b.roleId);
      if (!role) return await i.reply({ content: '❌ Tej roli już nie ma na serwerze.', flags: eph });
      if (!role.editable) return await i.reply({ content: '❌ Nie mogę nadać tej roli (rola bota musi być wyżej).', flags: eph });
      if (i.member.roles.cache.has(role.id)) {
        await i.member.roles.remove(role.id, 'Przycisk w embedzie');
        return await i.reply({ content: `➖ Zdjęto rolę **${role.name}**.`, flags: eph });
      }
      await i.member.roles.add(role.id, 'Przycisk w embedzie');
      return await i.reply({ content: `➕ Dodano rolę **${role.name}**.`, flags: eph });
    }
  } catch (err) {
    console.warn('Przyciski embedów:', short(err));
    if (!i.replied && !i.deferred) await i.reply({ content: '❌ Coś poszło nie tak.', flags: eph }).catch(() => {});
  }
}

function start(opts) {
  client = opts.client;
  guildId = opts.guildId;
  client.on(Events.InteractionCreate, (i) => onInteraction(i));
}

// ---------- część dla panelu ----------
function web({ esc, options, ctx, gid }) {
  guildId ??= gid;

  function parseButtons(form, existing) {
    const str = (k) => (form.get(k) ?? '').trim();
    const out = [];
    const used = new Set();
    for (let i = 0; i < MAX_BUTTONS; i++) {
      const type = str(`bt_type_${i}`);
      const label = str(`bt_label_${i}`);
      const emoji = str(`bt_emoji_${i}`);
      const value = { link: str(`bt_url_${i}`), role: str(`bt_role_${i}`), reply: str(`bt_text_${i}`), embed: str(`bt_embed_${i}`) };
      if (!label && !emoji && !Object.values(value).some(Boolean)) continue;
      const n = i + 1;
      if (!TYPES[type]) return { error: `Przycisk ${n}: wybierz typ.` };
      if (!label && !emoji) return { error: `Przycisk ${n}: wpisz napis albo emoji.` };
      if (label.length > 80) return { error: `Przycisk ${n}: napis maks. 80 znaków.` };
      if (emoji && !EMOJI_RE.test(emoji)) return { error: `Przycisk ${n}: nieprawidłowe emoji (użyj zwykłego emoji albo <:nazwa:ID>).` };
      const b = { type, label, emoji };
      const v = value[type];
      if (!v) return { error: `Przycisk ${n}: uzupełnij pole „${{ link: 'Link', role: 'Rola', reply: 'Odpowiedź', embed: 'Embed' }[type]}”.` };
      if (type === 'link') {
        if (!okUrl(v)) return { error: `Przycisk ${n}: link musi zaczynać się od https:// lub http://.` };
        b.url = v;
      } else {
        const style = str(`bt_style_${i}`);
        b.style = STYLES[style] ? style : 'secondary';
        if (type === 'role') b.roleId = v;
        if (type === 'reply') {
          if (v.length > 1500) return { error: `Przycisk ${n}: odpowiedź maks. 1500 znaków.` };
          b.text = (form.get(`bt_text_${i}`) ?? '').trim();
        }
        if (type === 'embed') b.embedId = v;
        let id = str(`bt_id_${i}`);
        if (!/^[a-z0-9]{4,12}$/.test(id) || used.has(id)) id = rid();
        used.add(id);
        b.id = id;
      }
      out.push(b);
    }
    return { buttons: out };
  }

  async function check(form, selfId) {
    const parsed = parseButtons(form);
    if (parsed.error) return parsed;
    const roles = await ctx.listRoles().catch(() => []);
    for (const [k, b] of parsed.buttons.entries()) {
      if (b.type === 'role' && !roles.some((r) => r.id === b.roleId)) return { error: `Przycisk ${k + 1}: nie ma takiej roli.` };
      if (b.type === 'embed' && !store()[b.embedId]) return { error: `Przycisk ${k + 1}: nie ma takiego embeda w bibliotece.` };
    }
    return parsed;
  }

  async function decorate(html, path, url, session) {
    const rec = path === '/embeds/edit' ? store()[url.searchParams.get('id') ?? ''] : null;
    if (path === '/embeds/edit' && !rec) return html;
    const roles = await ctx.listRoles().catch(() => []);
    const lib = Object.values(store()).filter((r) => r.id !== rec?.id).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const have = rec?.buttons ?? [];
    const total = Math.min(MAX_BUTTONS, Math.max(FORM_ROWS, have.length + 3));
    const typeOpts = (sel) => Object.entries(TYPES).map(([k, t]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${t}</option>`).join('');
    const styleOpts = (sel) => Object.entries(STYLES).map(([k, [t]]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${t}</option>`).join('');
    const rows = Array.from({ length: total }, (_, i) => {
      const b = have[i] ?? {};
      return `<div class="ebbtn"><div class="ebnum">${i + 1}</div><div class="ebmain">
        <div class="ebgrid"><div><label>Typ</label><select name="bt_type_${i}">${typeOpts(b.type ?? 'link')}</select></div>
          <div><label>Napis</label><input type="text" name="bt_label_${i}" maxlength="80" value="${esc(b.label ?? '')}" placeholder="np. Dołącz do nas"></div>
          <div><label>Emoji</label><input type="text" name="bt_emoji_${i}" maxlength="60" value="${esc(b.emoji ?? '')}" placeholder="🍪"></div>
          <div><label>Kolor <span class="muted">(nie dla linków)</span></label><select name="bt_style_${i}">${styleOpts(b.style ?? 'secondary')}</select></div></div>
        <div class="ebgrid"><div><label>Link (https://…)</label><input type="text" name="bt_url_${i}" maxlength="512" value="${esc(b.url ?? '')}" placeholder="https://discord.gg/herbatnik"></div>
          <div><label>Rola</label><select name="bt_role_${i}">${options(roles, b.roleId ?? '', '— wybierz —', '@')}</select></div>
          <div><label>Embed z biblioteki</label><select name="bt_embed_${i}"><option value="">— wybierz —</option>${lib.map((r) => `<option value="${esc(r.id)}"${r.id === b.embedId ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>
          <div class="ebwide"><label>Odpowiedź (tekst)</label><input type="text" name="bt_text_${i}" maxlength="1500" value="${esc(b.text ?? '')}" placeholder="Tekst widoczny tylko dla klikającego"></div></div>
        <input type="hidden" name="bt_id_${i}" value="${esc(b.id ?? '')}"></div></div>`;
    }).join('');
    const preview = have.length
      ? `<div class="ebprev">${have.map((b) => `<span class="ebchip ${b.type === 'link' ? 'lnk' : b.style ?? 'secondary'}">${b.emoji ? `${esc(b.emoji)} ` : ''}${esc(b.label ?? '')}${b.type === 'link' ? ' ↗' : ''}</span>`).join('')}</div>`
      : '';
    const section = `<style>
.ebbtn{display:flex;gap:12px;margin:10px 0;padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--bg)}
.ebnum{flex:none;width:26px;height:26px;border-radius:50%;background:var(--accent);color:#fff;display:grid;place-items:center;font-weight:700;font-size:13px;margin-top:4px}
.ebmain{flex:1;min-width:0}.ebgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:0 12px}.ebgrid label{font-size:12.5px;margin:8px 0 4px}
.ebwide{grid-column:1/-1}.ebprev{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 4px}
.ebchip{padding:7px 14px;border-radius:6px;font-size:14px;font-weight:600;color:#fff;background:#4e5058}.ebchip.primary{background:#5865f2}.ebchip.success{background:#248046}.ebchip.danger{background:#da373c}.ebchip.lnk{background:#4e5058}
@media(max-width:640px){.ebbtn{flex-direction:column}}</style>
      <h2 style="margin-top:26px">🔘 Przyciski pod embedem</h2>
      <p class="muted">Do ${MAX_BUTTONS} przycisków. Dla każdego wybierz typ i wypełnij <b>tylko</b> pasujące pole: link, rolę, embed albo tekst odpowiedzi. Puste wiersze są pomijane. Po zapisaniu przyciski pojawią się też na już wysłanych wiadomościach.</p>${preview}${rows}
      <span class="hint">Przyciski z rolą nadają lub zdejmują rolę (rola bota musi być wyżej). Odpowiedź i embed widzi tylko osoba, która kliknęła.</span>`;
    const submit = /<div style="margin-top:20px"><button>(?:Zapisz zmiany|Zapisz embed)<\/button>/;
    if (submit.test(html)) return html.replace(submit, (m) => `${section}\n        ${m}`);
    const i = html.indexOf('action="/embeds/save"');
    const end = i === -1 ? -1 : html.indexOf('</form>', i);
    return end === -1 ? html : `${html.slice(0, end)}${section}${html.slice(end)}`;
  }

  /** Opakowanie akcji panelpro: walidacja przycisków → zapis embeda przez panelpro → zapis przycisków → odświeżenie wiadomości. */
  async function post(path, form, session, run) {
    const isSave = path === '/embeds/save';
    let parsed = null;
    if (isSave) {
      parsed = await check(form);
      if (parsed.error) {
        const id = (form.get('id') ?? '').trim();
        return { to: id ? `/embeds/edit?id=${encodeURIComponent(id)}` : '/embeds/new', ok: false, msg: `${parsed.error} Embed nie został zapisany.` };
      }
    }
    const r = await run(path, form);
    if (!r?.ok || (!isSave && path !== '/embeds/send')) return r;
    const id = (form.get('id') ?? '').trim() || new URL(r.to, 'http://x').searchParams.get('id');
    const rec = id ? store()[id] : null;
    if (!rec) return r;
    if (isSave) {
      rec.buttons = parsed.buttons;
      db.save();
    }
    if (!rec.buttons?.length && !isSave) return r;
    const res = await applyToSent(rec);
    const note = res.fail
      ? ` Przyciski: błąd na ${res.fail} wiad. (${res.lastErr}).`
      : rec.buttons?.length
        ? ` Przyciski: ${rec.buttons.length}${res.ok ? `, zaktualizowano wiadomości: ${res.ok}` : ''}.`
        : res.ok
          ? ` Przyciski usunięte z wiadomości: ${res.ok}.`
          : '';
    return { ...r, ok: r.ok && !res.fail, msg: `${r.msg}${note}`.slice(0, 300) };
  }

  return { decorate, post };
}

module.exports = { start, web, buildRows, toEmbed };
