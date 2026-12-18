// ogr.js: panel OGR – statystyki serwera Discord i bota w jednym miejscu.
const db=require('../core/db.js');
let client=null;let guildId=null;
function start(opts){client=opts.client;guildId=opts.guildId;}
function web({page,esc,fmtDate,gid}){
  guildId??=gid;
  async function get(path,url,session,flash){
    if(path!=='/ogr')return null;
    const g=client?.guilds?.cache?.get(guildId);
    const s=db.settings(guildId);const st=db.stats(guildId);
    const members=g?g.memberCount:0;
    const channels=g?g.channels.cache.size:0;
    const roles=g?g.roles.cache.size:0;
    const rate=st.attempts?(st.wins/st.attempts*100).toFixed(1):'0.0';
    const pool=db.pool(guildId);
    const rows=`
      <section class="card"><h2>📊 Serwer Discord</h2><div class="stats">
        <div class="stat"><b>${members}</b><span>członków</span></div>
        <div class="stat"><b>${channels}</b><span>kanałów</span></div>
        <div class="stat"><b>${roles}</b><span>ról</span></div>
      </div></section>
      <section class="card"><h2>🤖 Bot – skrzynki</h2><div class="stats">
        <div class="stat"><b>${st.players}</b><span>graczy</span></div>
        <div class="stat"><b>${st.attempts}</b><span>prób</span></div>
        <div class="stat"><b>${st.wins}</b><span>wygranych</span></div>
        <div class="stat"><b>${rate}%</b><span>skuteczność</span></div>
        <div class="stat"><b>${st.crates}</b><span>skrzynek w obieg</span></div>
        <div class="stat"><b>${pool.limited?pool.remaining:'∞'}</b><span>pozostała pula</span></div>
      </div></section>`;
    return page('OGR',rows,{session,flash});
  }
  return {get};
}
module.exports={start,web};
