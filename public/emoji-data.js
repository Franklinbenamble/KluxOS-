// Categorized emoji + ISO-3166 country list for the flag picker.
// Loaded as a regular script so both chat.js and app.js (launcher) can use it.

const KLUX_EMOJI = {
  'Smileys': '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 ☺️ 😚 😙 🥲 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 🤥 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🤧 🥵 🥶 🥴 😵 🤯 🤠 🥳 🥸 😎 🤓 🧐 😕 😟 🙁 ☹️ 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 👿 💀 ☠️ 💩 🤡 👹 👺 👻 👽 👾 🤖'.split(' '),
  'People':   '👋 🤚 🖐 ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 🖕 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 ✍️ 💅 🤳 💪 🦾 🦿 🦵 🦶 👂 🦻 👃 🧠 🦷 🦴 👀 👁 👅 👄 💋 🩸 👶 🧒 👦 👧 🧑 👱 👨 🧔 👨‍🦰 👨‍🦱 👨‍🦳 👨‍🦲 👩 👩‍🦰 👩‍🦱 👩‍🦳 👩‍🦲 🧓 👴 👵 🙍 🙎 🙅 🙆 💁 🙋 🧏 🙇 🤦 🤷 👮 🕵 💂 👷 🤴 👸 👳 👲 🧕 🤵 👰 🤰 🤱 👼 🎅 🤶 🦸 🦹 🧙 🧚 🧛 🧜 🧝 🧞 🧟 💆 💇 🚶 🧍 🧎 🏃 💃 🕺 🕴 👯 🧖 🧗 🤺 🏇 ⛷ 🏂 🏌 🏄 🚣 🏊 ⛹ 🏋 🚴 🚵 🤸 🤼 🤽 🤾 🤹 🧘 🛀 🛌'.split(' '),
  'Animals':  '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🙈 🙉 🙊 🐒 🐔 🐧 🐦 🐤 🦆 🦅 🦉 🦇 🐺 🐗 🐴 🦄 🐝 🐛 🦋 🐌 🐞 🐜 🪲 🪳 🦟 🦗 🕷 🕸 🦂 🐢 🐍 🦎 🦖 🦕 🐙 🦑 🦐 🦞 🦀 🐡 🐠 🐟 🐬 🐳 🐋 🦈 🐊 🐅 🐆 🦓 🦍 🦧 🐘 🦛 🦏 🐪 🐫 🦒 🦘 🐃 🐂 🐄 🐎 🐖 🐏 🐑 🦙 🐐 🦌 🐕 🐩 🦮 🐈 🐓 🦃 🦤 🦚 🦜 🦢 🦩 🕊 🐇 🦝 🦨 🦡 🦦 🦥 🐁 🐀 🐿 🦔 🌵 🎄 🌲 🌳 🌴 🌱 🌿 ☘️ 🍀 🎍 🎋 🍃 🍂 🍁 🍄 🌾 💐 🌷 🌹 🥀 🌺 🌸 🌼 🌻 🌞 🌝 🌛 🌜 🌚 🌕 🌖 🌗 🌘 🌑 🌒 🌓 🌔 🌙 🌎 🌍 🌏 🪐 💫 ⭐ 🌟 ✨ ⚡ ☄️ 💥 🔥 🌪 🌈 ☀️ 🌤 ⛅ 🌥 ☁️ 🌦 🌧 ⛈ 🌩 🌨 ❄️ ☃️ ⛄ 💨 💧 💦 ☔ ☂️ 🌊 🌫'.split(' '),
  'Food':     '🍎 🍏 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍈 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🍆 🥑 🥦 🥬 🥒 🌶 🫑 🌽 🥕 🫒 🧄 🧅 🥔 🍠 🥐 🥯 🍞 🥖 🥨 🧀 🥚 🍳 🧈 🥞 🧇 🥓 🥩 🍗 🍖 🦴 🌭 🍔 🍟 🍕 🥪 🥙 🧆 🌮 🌯 🫔 🥗 🥘 🫕 🥫 🍝 🍜 🍲 🍛 🍣 🍱 🥟 🦪 🍤 🍙 🍚 🍘 🍥 🥠 🥮 🍢 🍡 🍧 🍨 🍦 🥧 🧁 🍰 🎂 🍮 🍭 🍬 🍫 🍿 🍩 🍪 🌰 🥜 🍯 🥛 🍼 ☕ 🍵 🍶 🍾 🍷 🍸 🍹 🍺 🍻 🥂 🥃 🥤 🧋 🧃 🧉 🧊 🥢 🍽 🍴 🥄 🔪 🏺'.split(' '),
  'Travel':   '🚗 🚕 🚙 🚌 🚎 🏎 🚓 🚑 🚒 🚐 🛻 🚚 🚛 🚜 🦯 🦽 🦼 🛴 🚲 🛵 🏍 🛺 🚨 🚔 🚍 🚘 🚖 🚡 🚠 🚟 🚃 🚋 🚞 🚝 🚄 🚅 🚈 🚂 🚆 🚇 🚊 🚉 ✈️ 🛫 🛬 🛩 💺 🛰 🚀 🛸 🚁 🛶 ⛵ 🚤 🛥 🛳 ⛴ 🚢 ⚓ ⛽ 🚧 🚦 🚥 🚏 🗺 🗿 🗽 🗼 🏰 🏯 🏟 🎡 🎢 🎠 ⛲ ⛱ 🏖 🏝 🏜 🌋 ⛰ 🏔 🗻 🏕 ⛺ 🏠 🏡 🏘 🏚 🏗 🏭 🏢 🏬 🏣 🏤 🏥 🏦 🏨 🏪 🏫 🏩 💒 🏛 ⛪ 🕌 🕍 🛕 🕋 ⛩ 🛤 🛣 🗾 🎑 🏞 🌅 🌄 🌠 🎇 🎆 🌇 🌆 🏙 🌃 🌌 🌉 🌁'.split(' '),
  'Sports':   '⚽ 🏀 🏈 ⚾ 🥎 🎾 🏐 🏉 🥏 🎱 🪀 🏓 🏸 🏒 🏑 🥍 🏏 🪃 🥅 ⛳ 🪁 🏹 🎣 🤿 🥊 🥋 🎽 🛹 🛼 🛷 ⛸ 🥌 🎿 ⛷ 🏂 🪂 🏋 🤼 🤸 ⛹ 🤺 🤾 🏌 🏇 🧘 🏄 🏊 🤽 🚣 🧗 🚵 🚴 🏆 🥇 🥈 🥉 🏅 🎖 🏵 🎗 🎫 🎟 🎪 🤹 🎭 🩰 🎨 🎬 🎤 🎧 🎼 🎹 🥁 🪘 🎷 🎺 🎸 🪕 🎻 🎲 ♟ 🎯 🎳 🎮 🎰 🧩'.split(' '),
  'Objects':  '👓 🕶 🥽 🥼 🦺 👔 👕 👖 🧣 🧤 🧥 🧦 👗 👘 🥻 🩱 🩲 🩳 👙 👚 👛 👜 👝 🛍 🎒 🩴 👞 👟 🥾 🥿 👠 👡 🩰 👢 👑 👒 🎩 🎓 🧢 🪖 ⛑ 📿 💄 💍 💎 📱 📲 💻 ⌨ 🖥 🖨 🖱 🖲 🕹 🗜 💽 💾 💿 📀 📼 📷 📸 📹 🎥 📽 🎞 📞 ☎️ 📟 📠 📺 📻 🎙 🎚 🎛 🧭 ⏱ ⏲ ⏰ 🕰 ⌛ ⏳ 📡 🔋 🔌 💡 🔦 🕯 🪔 🧯 🛢 💸 💵 💴 💶 💷 💰 💳 ⚖ 🪜 🧰 🪛 🔧 🔨 ⚒ 🛠 ⛏ 🪚 🔩 ⚙ 🪤 🧱 ⛓ 🧲 🔫 💣 🧨 🪓 🔪 🗡 ⚔ 🛡 🚬 ⚰ 🪦 ⚱ 🔮 📿 🧿 💈 ⚗ 🔭 🔬 🕳 🩹 🩺 💊 💉 🩸 🧬 🦠 🧫 🧪 🌡 🧹 🪠 🧺 🧻 🚽 🚰 🚿 🛁 🛀 🧼 🪥 🪒 🧽 🧴 🛎 🔑 🗝 🚪 🪑 🛋 🛏 🛌 🧸 🪆 🖼 🪞 🪟 🛒 🎁 🎈 🎏 🎀 🪄 🪅 🎊 🎉 🎎 🏮 🎐 🧧 ✉ 📩 📨 📧 💌 📥 📤 📦 🏷 📪 📫 📬 📭 📮 📯 📜 📃 📄 📑 🧾 📊 📈 📉 🗒 🗓 📆 📅 🗑 📇 🗃 🗳 🗄 📋 📁 📂 🗂 🗞 📰 📓 📔 📒 📕 📗 📘 📙 📚 📖 🔖 🧷 🔗 📎 🖇 📐 📏 🧮 📌 📍 ✂ 🖊 🖋 ✒ 🖌 🖍 📝 ✏ 🔍 🔎 🔏 🔐 🔒 🔓'.split(' '),
  'Symbols':  '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣ 💕 💞 💓 💗 💖 💘 💝 💟 ☮ ✝ ☪ 🕉 ☸ ✡ 🔯 🕎 ☯ ☦ 🛐 ⛎ ♈ ♉ ♊ ♋ ♌ ♍ ♎ ♏ ♐ ♑ ♒ ♓ 🆔 ⚛ ☢ ☣ 📴 📳 🈶 🈚 🈸 🈺 🈷 ✴ 🆚 💮 🉐 ㊙ ㊗ 🈴 🈵 🈹 🈲 🅰 🅱 🆎 🆑 🅾 🆘 ❌ ⭕ 🛑 ⛔ 📛 🚫 💯 💢 ♨ 🚷 🚯 🚳 🚱 🔞 📵 🚭 ❗ ❕ ❓ ❔ ‼ ⁉ 🔅 🔆 〽 ⚠ 🚸 🔱 ⚜ 🔰 ♻ ✅ 🈯 💹 ❇ ✳ ❎ 🌐 💠 Ⓜ 🌀 💤 🏧 🚾 ♿ 🅿 🈳 🈂 🛂 🛃 🛄 🛅 🚹 🚺 🚼 ⚧ 🚻 🚮 🎦 📶 🈁 🔣 ℹ 🔤 🔡 🔠 🆖 🆗 🆙 🆒 🆕 🆓 0️⃣ 1️⃣ 2️⃣ 3️⃣ 4️⃣ 5️⃣ 6️⃣ 7️⃣ 8️⃣ 9️⃣ 🔟 🔢 #️⃣ *️⃣ ⏏ ▶ ⏸ ⏯ ⏹ ⏺ ⏭ ⏮ ⏩ ⏪ ⏫ ⏬ ◀ 🔼 🔽 ➡ ⬅ ⬆ ⬇ ↗ ↘ ↙ ↖ ↕ ↔ ↪ ↩ ⤴ ⤵ 🔀 🔁 🔂 🔄 🔃 🎵 🎶 ➕ ➖ ➗ ✖ 🟰 ♾ 💲 💱 ™ © ® 〰 ➰ ➿ 🔚 🔙 🔛 🔝 🔜 ✔ ☑ 🔘 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🟤 🔺 🔻 🔸 🔹 🔶 🔷 🔳 🔲 ▪ ▫ ◾ ◽ ◼ ◻ 🟥 🟧 🟨 🟩 🟦 🟪 ⬛ ⬜ 🟫 🔈 🔇 🔉 🔊 🔔 🔕 📣 📢 💬 💭 🗯 ♠ ♣ ♥ ♦ 🃏 🎴 🀄'.split(' '),
};

// ISO 3166-1 alpha-2 codes + display name.
// AQ first so the default search lands on Antarctica.
const KLUX_COUNTRIES = [
  ['AQ','Antarctica (default)'],
  ['AF','Afghanistan'],['AL','Albania'],['DZ','Algeria'],['AS','American Samoa'],
  ['AD','Andorra'],['AO','Angola'],['AI','Anguilla'],['AG','Antigua and Barbuda'],
  ['AR','Argentina'],['AM','Armenia'],['AW','Aruba'],['AU','Australia'],
  ['AT','Austria'],['AZ','Azerbaijan'],['BS','Bahamas'],['BH','Bahrain'],
  ['BD','Bangladesh'],['BB','Barbados'],['BY','Belarus'],['BE','Belgium'],
  ['BZ','Belize'],['BJ','Benin'],['BM','Bermuda'],['BT','Bhutan'],
  ['BO','Bolivia'],['BA','Bosnia and Herzegovina'],['BW','Botswana'],['BR','Brazil'],
  ['IO','British Indian Ocean Territory'],['VG','British Virgin Islands'],
  ['BN','Brunei'],['BG','Bulgaria'],['BF','Burkina Faso'],['BI','Burundi'],
  ['KH','Cambodia'],['CM','Cameroon'],['CA','Canada'],['CV','Cape Verde'],
  ['KY','Cayman Islands'],['CF','Central African Republic'],['TD','Chad'],
  ['CL','Chile'],['CN','China'],['CX','Christmas Island'],['CC','Cocos Islands'],
  ['CO','Colombia'],['KM','Comoros'],['CK','Cook Islands'],['CR','Costa Rica'],
  ['HR','Croatia'],['CU','Cuba'],['CW','Curacao'],['CY','Cyprus'],
  ['CZ','Czech Republic'],['CD','D.R. Congo'],['DK','Denmark'],['DJ','Djibouti'],
  ['DM','Dominica'],['DO','Dominican Republic'],['EC','Ecuador'],['EG','Egypt'],
  ['SV','El Salvador'],['GQ','Equatorial Guinea'],['ER','Eritrea'],['EE','Estonia'],
  ['SZ','Eswatini'],['ET','Ethiopia'],['FK','Falkland Islands'],['FO','Faroe Islands'],
  ['FJ','Fiji'],['FI','Finland'],['FR','France'],['GF','French Guiana'],
  ['PF','French Polynesia'],['GA','Gabon'],['GM','Gambia'],['GE','Georgia'],
  ['DE','Germany'],['GH','Ghana'],['GI','Gibraltar'],['GR','Greece'],
  ['GL','Greenland'],['GD','Grenada'],['GP','Guadeloupe'],['GU','Guam'],
  ['GT','Guatemala'],['GG','Guernsey'],['GN','Guinea'],['GW','Guinea-Bissau'],
  ['GY','Guyana'],['HT','Haiti'],['HN','Honduras'],['HK','Hong Kong'],
  ['HU','Hungary'],['IS','Iceland'],['IN','India'],['ID','Indonesia'],
  ['IR','Iran'],['IQ','Iraq'],['IE','Ireland'],['IM','Isle of Man'],
  ['IL','Israel'],['IT','Italy'],['CI','Ivory Coast'],['JM','Jamaica'],
  ['JP','Japan'],['JE','Jersey'],['JO','Jordan'],['KZ','Kazakhstan'],
  ['KE','Kenya'],['KI','Kiribati'],['XK','Kosovo'],['KW','Kuwait'],
  ['KG','Kyrgyzstan'],['LA','Laos'],['LV','Latvia'],['LB','Lebanon'],
  ['LS','Lesotho'],['LR','Liberia'],['LY','Libya'],['LI','Liechtenstein'],
  ['LT','Lithuania'],['LU','Luxembourg'],['MO','Macau'],['MG','Madagascar'],
  ['MW','Malawi'],['MY','Malaysia'],['MV','Maldives'],['ML','Mali'],
  ['MT','Malta'],['MH','Marshall Islands'],['MQ','Martinique'],['MR','Mauritania'],
  ['MU','Mauritius'],['YT','Mayotte'],['MX','Mexico'],['FM','Micronesia'],
  ['MD','Moldova'],['MC','Monaco'],['MN','Mongolia'],['ME','Montenegro'],
  ['MS','Montserrat'],['MA','Morocco'],['MZ','Mozambique'],['MM','Myanmar'],
  ['NA','Namibia'],['NR','Nauru'],['NP','Nepal'],['NL','Netherlands'],
  ['NC','New Caledonia'],['NZ','New Zealand'],['NI','Nicaragua'],['NE','Niger'],
  ['NG','Nigeria'],['NU','Niue'],['NF','Norfolk Island'],['KP','North Korea'],
  ['MK','North Macedonia'],['MP','Northern Mariana Islands'],['NO','Norway'],
  ['OM','Oman'],['PK','Pakistan'],['PW','Palau'],['PS','Palestine'],
  ['PA','Panama'],['PG','Papua New Guinea'],['PY','Paraguay'],['PE','Peru'],
  ['PH','Philippines'],['PN','Pitcairn Islands'],['PL','Poland'],['PT','Portugal'],
  ['PR','Puerto Rico'],['QA','Qatar'],['CG','Republic of the Congo'],['RE','Reunion'],
  ['RO','Romania'],['RU','Russia'],['RW','Rwanda'],['BL','Saint Barthelemy'],
  ['SH','Saint Helena'],['KN','Saint Kitts and Nevis'],['LC','Saint Lucia'],
  ['MF','Saint Martin'],['PM','Saint Pierre and Miquelon'],['VC','Saint Vincent'],
  ['WS','Samoa'],['SM','San Marino'],['ST','Sao Tome and Principe'],['SA','Saudi Arabia'],
  ['SN','Senegal'],['RS','Serbia'],['SC','Seychelles'],['SL','Sierra Leone'],
  ['SG','Singapore'],['SX','Sint Maarten'],['SK','Slovakia'],['SI','Slovenia'],
  ['SB','Solomon Islands'],['SO','Somalia'],['ZA','South Africa'],['KR','South Korea'],
  ['SS','South Sudan'],['ES','Spain'],['LK','Sri Lanka'],['SD','Sudan'],
  ['SR','Suriname'],['SE','Sweden'],['CH','Switzerland'],['SY','Syria'],
  ['TW','Taiwan'],['TJ','Tajikistan'],['TZ','Tanzania'],['TH','Thailand'],
  ['TL','Timor-Leste'],['TG','Togo'],['TK','Tokelau'],['TO','Tonga'],
  ['TT','Trinidad and Tobago'],['TN','Tunisia'],['TR','Turkey'],['TM','Turkmenistan'],
  ['TC','Turks and Caicos'],['TV','Tuvalu'],['UG','Uganda'],['UA','Ukraine'],
  ['AE','United Arab Emirates'],['GB','United Kingdom'],['US','United States'],
  ['UY','Uruguay'],['VI','US Virgin Islands'],['UZ','Uzbekistan'],['VU','Vanuatu'],
  ['VA','Vatican City'],['VE','Venezuela'],['VN','Vietnam'],['WF','Wallis and Futuna'],
  ['EH','Western Sahara'],['YE','Yemen'],['ZM','Zambia'],['ZW','Zimbabwe'],
];

// === Flag rendering with capability detection =========================
// Windows' Segoe UI Emoji renders regional-indicator pairs as flat country
// codes (or in some font fallbacks, plain letters that look like garbage).
// We probe once at boot to see whether the OS actually paints a colored flag
// glyph, and if not we render a CSS-only badge instead.
let _kluxFlagSupported = null;
function _detectFlagEmojiSupport() {
  if (_kluxFlagSupported !== null) return _kluxFlagSupported;
  // Manual override (set via dev console or localStorage):
  //   localStorage.kluxForceFlag = 'emoji'   → always use real emoji
  //   localStorage.kluxForceFlag = 'badge'   → always use the [AQ] badge
  try {
    const f = localStorage.getItem('kluxForceFlag');
    if (f === 'emoji') return (_kluxFlagSupported = true);
    if (f === 'badge') return (_kluxFlagSupported = false);
  } catch (e) {}
  try {
    const c = document.createElement('canvas');
    c.width = 40; c.height = 24;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#000000';
    ctx.font = '20px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji","Twemoji Mozilla",sans-serif';
    // 🇺🇸 — if the OS can render flag emoji, this paints a colored bitmap.
    // If it falls back to plain regional-indicator letters, it paints black glyphs only.
    ctx.fillText(String.fromCodePoint(0x1F1FA) + String.fromCodePoint(0x1F1F8), 2, 20);
    const d = ctx.getImageData(0, 0, 40, 24).data;
    // Count any non-grayscale pixels — that's the cheap "did the OS paint a colored emoji?" check.
    let colored = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
      if (a < 40) continue;
      if (Math.abs(r - g) > 22 || Math.abs(g - b) > 22 || Math.abs(r - b) > 22) {
        colored++;
        if (colored > 6) { _kluxFlagSupported = true; return true; }
      }
    }
    _kluxFlagSupported = false;
    return false;
  } catch (e) {
    _kluxFlagSupported = false;
    return false;
  }
}

// Render a country flag.
//
// Why this is the way it is: on Windows, Segoe UI Emoji ships
// regional-indicator letters without the colored flag glyph, so the OS-level
// canvas-detect kept falling back to plain text. The real fix is to render
// the flag as a small image from Twemoji (Twitter's CC-BY 4.0 set, mirrored
// on jsdelivr — same CDN that serves npm modules). If the image fails to
// load (offline, CDN down) the onerror swap drops to the simple [XX] badge.
function kluxFlagHtml(code) {
  let c = String(code || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (c.length !== 2) c = 'AQ';
  const cp1 = (0x1F1E6 + c.charCodeAt(0) - 65).toString(16);
  const cp2 = (0x1F1E6 + c.charCodeAt(1) - 65).toString(16);
  const src = `https://cdn.jsdelivr.net/gh/twitter/twemoji@latest/assets/svg/${cp1}-${cp2}.svg`;
  return `<img class="klux-flag-img" alt="${c}" title="${c}" src="${src}" `
       + `data-flag-code="${c}" onerror="kluxFlagFallback(this)">`;
}
// Called by the &lt;img onerror&gt; when the CDN can't deliver: replace the img
// with the simple monochrome badge so the user still sees a flag-ish thing.
function kluxFlagFallback(imgEl) {
  if (!imgEl || imgEl._kluxFallback) return;
  imgEl._kluxFallback = true;
  const c = (imgEl.dataset && imgEl.dataset.flagCode) || 'AQ';
  const span = document.createElement('span');
  span.className = 'flag-badge';
  span.title = c;
  span.textContent = c;
  if (imgEl.parentNode) imgEl.parentNode.replaceChild(span, imgEl);
}
// Backwards-compatible name (still used elsewhere). Returns HTML now.
function kluxFlagFromCode(code) { return kluxFlagHtml(code); }
