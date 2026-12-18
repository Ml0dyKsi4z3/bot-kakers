// serverkit.js: logi serwerowe + system leveli + podstawowe funkcje (powitania, autorole, role z przycisków, komendy ogólne).
const logs = require('./serverlogs.js');
const levels = require('../levels/levels.js');
const basics = require('./basics.js');
const cmdreg = require('./cmdreg.js');

/** JSON-y komend slash (index.js dopisuje je do jednej rejestracji, żeby nie przekraczać dziennego limitu tworzenia komend). */
function commands() {
  return [...levels.buildCommands(), ...basics.buildCommands(), ...require('../levels/levelcard.js').buildCommands()];
}

function start(opts) {
  logs.start(opts);
  levels.start(opts);
  basics.start(opts);
  require('../levels/levelpreset.js').start(opts);
  require('../levels/levelcard.js').start(opts);
  cmdreg.register(opts.client, opts.guildId, commands(), '🧰 Serverkit');
  console.log('🧰 Serverkit: logi serwerowe, levele i funkcje podstawowe uruchomione');
}

module.exports = { start, commands };
