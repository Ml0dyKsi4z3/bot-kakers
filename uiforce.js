// uiforce.js: awaryjnie wymusza PIONOWĄ listę kategorii w lewym pasku.
// Działa niezależnie od tego, którą wersję menu serwuje panel: nowe .sn/details
// albo stare nav.pp z dropdownami. Doklejane do każdej strony przez web.js (send).
const CSS = `
/* każdy pasek menu: kategorie jedna pod drugą (nigdy poziomo) */
.side nav,.sn,nav.pp{display:flex!important;flex-direction:column!important;align-items:stretch!important;flex-wrap:nowrap!important;gap:2px!important;margin:0!important}
.side nav>a,.sn>a,.sn>details>summary,nav.pp>a,nav.pp .dd>button,nav.pp .dd>a{display:flex!important;align-items:center!important;gap:10px!important;width:100%!important;min-width:0!important;box-sizing:border-box!important;text-align:left!important}
/* stare dropdowny: rozwijane w miejscu (pod kategorią), nie jako pływające okienko */
nav.pp .dd{position:static!important;display:block!important}
nav.pp .dd .ddm{position:static!important;display:none!important;flex-direction:column!important;min-width:0!important;margin:2px 0 6px!important;padding:0 0 0 14px!important;background:none!important;border:0!important;box-shadow:none!important}
nav.pp .dd:hover .ddm,nav.pp .dd:focus-within .ddm{display:flex!important}
nav.pp .dd .ddm a,nav.pp .dd .ddm button.link{width:100%!important;text-align:left!important;white-space:normal!important}
/* długie nazwy nie rozjeżdżają paska */
.side nav a,.side nav summary,nav.pp a,nav.pp button{overflow:hidden!important;text-overflow:ellipsis!important}
`;

function css() {
  return CSS;
}

module.exports = { css };
