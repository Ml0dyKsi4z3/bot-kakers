// dclogin.js: logowanie przez Discord (OAuth2). Działa bez nowych zależności (Node 18+ ma fetch).
// Ustaw w .env: DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, PANEL_PUBLIC_URL
// Redirect URI w Discord Developer Portal: {PANEL_PUBLIC_URL}/auth/discord/callback
const CLIENT_ID=process.env.DISCORD_CLIENT_ID??'';
const CLIENT_SECRET=process.env.DISCORD_CLIENT_SECRET??'';
const PUBLIC_URL=(process.env.PANEL_PUBLIC_URL??'').replace(/\/$/,'');
const REDIRECT=`${PUBLIC_URL}/auth/discord/callback`;
const SCOPES='identify email';
const enabled=()=>!!(CLIENT_ID&&CLIENT_SECRET&&PUBLIC_URL);
const authUrl=(state)=>`https://discord.com/oauth2/authorize?client_id=${CLIENT_ID}&redirect_uri=${encodeURIComponent(REDIRECT)}&response_type=code&scope=${SCOPES}&state=${state}`;
const callback=()=>REDIRECT;
async function exchange(code){
  if(!enabled())return null;
  const body=new URLSearchParams({client_id:CLIENT_ID,client_secret:CLIENT_SECRET,grant_type:'authorization_code',code,redirect_uri:REDIRECT});
  const t=await fetch('https://discord.com/api/oauth2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body}).then(r=>r.json());
  if(!t.access_token)return null;
  const u=await fetch('https://discord.com/api/users/@me',{headers:{Authorization:`Bearer ${t.access_token}`}}).then(r=>r.json());
  return {id:u.id,username:u.username,avatar:u.avatar?`https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png`:null,email:u.email??null};
}
module.exports={enabled,authUrl,callback,exchange};
