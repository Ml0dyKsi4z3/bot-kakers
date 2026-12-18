// serverkit.js: logi serwerowe + system leveli + podstawowe funkcje (powitania, autorole, role z przycisków, komendy ogólne).
const logs = require('./serverlogs');
const levels = require('./levels');
const basics = require('./basics');
const cmdreg = require('./cmdreg');

/** JSON-y komend slash (index.js dopisuje je do jednej rejestracji, żeby nie przekraczać dziennego limitu tworzenia komend). */
function commands() {
  return [...levels.buildCommands(), ...basics.buildCommands(), ...require('./levelcard').buildCommands()];
}

function start(opts) {
  logs.start(opts);
  levels.start(opts);
  basics.start(opts);
  require('./levelpreset').start(opts);
  require('./levelcard').start(opts);
  cmdreg.register(opts.client, opts.guildId, commands(), '🧰 Serverkit');
  console.log('🧰 Serverkit: logi serwerowe, levele i funkcje podstawowe uruchomione');
}

module.exports = { start, commands };
