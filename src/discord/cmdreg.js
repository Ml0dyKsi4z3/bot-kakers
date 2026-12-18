// cmdreg.js: awaryjna rejestracja komend slash (tylko brakujące/zmienione). Główna rejestracja idzie przez index.js.
function register(client, gid, jsons, label) {
  const run = async () => {
    const g = client.guilds.cache.get(gid);
    if (!g) return;
    try {
      const existing = await g.commands.fetch();
      let created = 0;
      let edited = 0;
      for (const json of jsons) {
        const found = existing.find((c) => c.name === json.name);
        if (!found) {
          await g.commands.create(json);
          created++;
        } else if (!found.equals(json, true)) {
          await g.commands.edit(found.id, json);
          edited++;
        }
      }
      if (created || edited) console.log(`${label}: komendy zaktualizowane (nowe: ${created}, zmienione: ${edited})`);
    } catch (err) {
      console.warn(`${label}: nie udało się zarejestrować komend:`, String(err?.message ?? err).slice(0, 120));
    }
  };
  setTimeout(run, 20_000).unref?.();
  setTimeout(run, 90_000).unref?.();
}

module.exports = { register };
