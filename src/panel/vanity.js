// vanity.js: strona panelu „Link vanity” – kto wszedł przez discord.gg/<twój-link> (dane z Invite Trackera).
const db = require('../core/db.js');

function web({ page, esc, fmtDate, gid }) {
  const dur = (ms) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${(ms / 3_600_000).toFixed(1)} h`);

  function get(session, flash) {
    const inv = db.guild(gid).invites ?? {};
    const v = inv.vanity ?? null;
    const members = Object.entries(inv.members ?? {})
      .map(([id, m]) => ({ id, ...m }))
      .filter((m) => m.vanity)
      .sort((a, b) => (b.joinedAt ?? 0) - (a.joinedAt ?? 0));
    const stay = members.filter((m) => !m.left).length;
    const link = v?.code ? `discord.gg/${esc(v.code)}` : '—';
    const rows = members.length
      ? members
          .slice(0, 300)
          .map((m) => {
            const status = !m.left ? '✅ na serwerze' : m.fake ? `🚩 puste (wyszedł po ${dur((m.leftAt ?? 0) - (m.joinedAt ?? 0))})` : `🚪 wyszedł ${esc(fmtDate(m.leftAt))}`;
            return `<tr><td><b>${esc(m.username ?? 'nieznany')}</b><div><code>${esc(m.id)}</code></div></td><td>${esc(fmtDate(m.joinedAt))}</td><td>${status}</td></tr>`;
          })
          .join('')
      : '<tr><td colspan="3" class="muted">Nikt jeszcze nie wszedł przez ten link (od momentu włączenia śledzenia).</td></tr>';
    return page(
      'Link vanity',
      `<section class="card"><h2>Wejścia przez ${link}</h2>
        <div class="stats">
          <div class="stat"><b>${v ? v.joins - v.left : 0}</b><span>liczonych wejść</span></div>
          <div class="stat"><b>${v?.joins ?? 0}</b><span>dołączyło</span></div>
          <div class="stat"><b>${v?.left ?? 0}</b><span>wyszło</span></div>
          <div class="stat"><b>${v?.fake ?? 0}</b><span>puste (nie liczone)</span></div>
          <div class="stat"><b>${stay}</b><span>nadal na serwerze</span></div>
        </div>
        ${v ? '' : '<p class="muted">Bot nie widzi linku vanity. Serwer musi go mieć, a bot uprawnienie „Zarządzanie serwerem”. Sprawdź logi po restarcie.</p>'}
        <p class="muted">Wejścia liczone są od momentu wgrania aktualizacji – wcześniejszych nie da się odtworzyć.</p></section>
      <section class="card"><h2>Ostatnie wejścia</h2>
        <div class="scroll"><table><thead><tr><th>Użytkownik</th><th>Dołączył</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div></section>`,
      { session, flash },
    );
  }

  return { get };
}

module.exports = { web };
