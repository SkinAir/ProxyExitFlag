export const COUNTRY_NAMES_ZH = {
  CN: "中国",
  HK: "中国香港",
  TW: "中国台湾",
  MO: "中国澳门",
  US: "美国",
  JP: "日本",
  KR: "韩国",
  SG: "新加坡",
  GB: "英国",
  DE: "德国",
  FR: "法国",
  NL: "荷兰",
  CA: "加拿大",
  AU: "澳大利亚",
  RU: "俄罗斯",
  IN: "印度",
  BR: "巴西",
  IT: "意大利",
  ES: "西班牙",
  SE: "瑞典",
  CH: "瑞士",
  FI: "芬兰",
  NO: "挪威",
  DK: "丹麦",
  PL: "波兰",
  IE: "爱尔兰",
  LU: "卢森堡",
  BE: "比利时",
  AT: "奥地利",
  CZ: "捷克",
  UA: "乌克兰",
  TR: "土耳其",
  AE: "阿联酋",
  IL: "以色列",
  SA: "沙特阿拉伯",
  MY: "马来西亚",
  TH: "泰国",
  VN: "越南",
  ID: "印度尼西亚",
  PH: "菲律宾",
  NZ: "新西兰",
  PT: "葡萄牙",
  GR: "希腊",
  RO: "罗马尼亚",
  HU: "匈牙利",
  BG: "保加利亚",
  SK: "斯洛伐克",
  HR: "克罗地亚",
  RS: "塞尔维亚",
  EE: "爱沙尼亚",
  LV: "拉脱维亚",
  LT: "立陶宛",
  IS: "冰岛",
  MD: "摩尔多瓦",
  MX: "墨西哥",
  AR: "阿根廷",
  CL: "智利",
  CO: "哥伦比亚",
  PE: "秘鲁",
  ZA: "南非",
  EG: "埃及",
  NG: "尼日利亚",
  KE: "肯尼亚",
  KZ: "哈萨克斯坦",
  PK: "巴基斯坦",
  BD: "孟加拉国",
  KH: "柬埔寨",
  MM: "缅甸",
  LA: "老挝",
  NP: "尼泊尔",
  LK: "斯里兰卡",
  MN: "蒙古",
  QA: "卡塔尔",
  KW: "科威特",
  OM: "阿曼",
  BH: "巴林",
  JO: "约旦",
  CY: "塞浦路斯",
  MT: "马耳他",
  GE: "格鲁吉亚",
  AM: "亚美尼亚",
  AZ: "阿塞拜疆",
  BY: "白俄罗斯",
  SI: "斯洛文尼亚",
  AL: "阿尔巴尼亚",
  BA: "波黑",
  MK: "北马其顿",
  ME: "黑山",
  UY: "乌拉圭",
  EC: "厄瓜多尔",
  PA: "巴拿马",
  CR: "哥斯达黎加",
  MA: "摩洛哥",
  TN: "突尼斯",
  EU: "欧盟",
  LAN: "本地 / 局域网",
  UNKNOWN: "未知地区",
};

export const BUNDLED_FLAGS = new Set([
  "ad","ae","af","ag","ai","al","am","ao","aq","ar","as","at","au","aw","ax","az",
  "ba","bb","bd","be","bf","bg","bh","bi","bj","bl","bm","bn","bo","bq","br","bs",
  "bt","bv","bw","by","bz","ca","cc","cd","cf","cg","ch","ci","ck","cl","cm","cn",
  "co","cp","cr","cu","cv","cw","cx","cy","cz","de","dg","dj","dk","dm","do","dz",
  "ec","ee","eg","eh","er","es","et","eu","fi","fj","fk","fm","fo","fr","ga","gb",
  "gd","ge","gf","gg","gh","gi","gl","gm","gn","gp","gq","gr","gs","gt","gu","gw",
  "gy","hk","hm","hn","hr","ht","hu","ic","id","ie","il","im","in","io","iq","ir",
  "is","it","je","jm","jo","jp","ke","kg","kh","ki","km","kn","kp","kr","kw","ky",
  "kz","la","lb","lc","li","lk","lr","ls","lt","lu","lv","ly","ma","mc","md","me",
  "mf","mg","mh","mk","ml","mm","mn","mo","mp","mq","mr","ms","mt","mu","mv","mw",
  "mx","my","mz","na","nc","ne","nf","ng","ni","nl","no","np","nr","nu","nz","om",
  "pa","pc","pe","pf","pg","ph","pk","pl","pm","pn","pr","ps","pt","pw","py","qa",
  "re","ro","rs","ru","rw","sa","sb","sc","sd","se","sg","sh","si","sj","sk","sl",
  "sm","sn","so","sr","ss","st","sv","sx","sy","sz","tc","td","tf","tg","th","tj",
  "tk","tl","tm","tn","to","tr","tt","tv","tw","tz","ua","ug","um","un","us","uy",
  "uz","va","vc","ve","vg","vi","vn","vu","wf","ws","xk","xx","ye","yt","za","zm",
  "zw"
]);

let zhDisplayNames = null;
try {
  if (typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function") {
    zhDisplayNames = new Intl.DisplayNames(["zh-CN"], { type: "region" });
  }
} catch {
  zhDisplayNames = null;
}

export function getCountryNameZh(code, fallback = "") {
  const upper = String(code || "").trim().toUpperCase();
  if (!upper) return fallback || "未知地区";
  if (COUNTRY_NAMES_ZH[upper]) return COUNTRY_NAMES_ZH[upper];
  if (zhDisplayNames && /^[A-Z]{2}$/.test(upper)) {
    try {
      const resolved = zhDisplayNames.of(upper);
      if (resolved && resolved !== upper) return resolved;
    } catch {
      // ignore unsupported region codes
    }
  }
  return fallback || upper;
}

const NAME_TO_CODE = [
  ["中国香港", "HK"], ["香港", "HK"], ["hong kong", "HK"],
  ["中国台湾", "TW"], ["台湾", "TW"], ["台灣", "TW"], ["taiwan", "TW"],
  ["中国澳门", "MO"], ["澳门", "MO"], ["澳門", "MO"], ["macao", "MO"], ["macau", "MO"],
  ["中国", "CN"], ["中國", "CN"], ["china", "CN"],
  ["日本", "JP"], ["japan", "JP"],
  ["美国", "US"], ["美國", "US"], ["united states", "US"], ["america", "US"],
  ["新加坡", "SG"], ["singapore", "SG"],
  ["韩国", "KR"], ["韓國", "KR"], ["south korea", "KR"], ["korea", "KR"],
  ["英国", "GB"], ["英國", "GB"], ["united kingdom", "GB"], ["britain", "GB"],
  ["德国", "DE"], ["德國", "DE"], ["germany", "DE"],
  ["法国", "FR"], ["法國", "FR"], ["france", "FR"],
  ["荷兰", "NL"], ["荷蘭", "NL"], ["netherlands", "NL"],
  ["加拿大", "CA"], ["canada", "CA"],
  ["澳大利亚", "AU"], ["澳洲", "AU"], ["australia", "AU"],
  ["俄罗斯", "RU"], ["俄羅斯", "RU"], ["russia", "RU"],
  ["印度", "IN"], ["india", "IN"],
  ["瑞士", "CH"], ["switzerland", "CH"],
  ["土耳其", "TR"], ["turkey", "TR"], ["türkiye", "TR"],
  ["马来西亚", "MY"], ["馬來西亞", "MY"], ["malaysia", "MY"],
  ["泰国", "TH"], ["泰國", "TH"], ["thailand", "TH"],
  ["越南", "VN"], ["vietnam", "VN"],
  ["菲律宾", "PH"], ["菲律賓", "PH"], ["philippines", "PH"],
  ["印尼", "ID"], ["印度尼西亚", "ID"], ["indonesia", "ID"],
  ["意大利", "IT"], ["italy", "IT"],
  ["西班牙", "ES"], ["spain", "ES"],
  ["瑞典", "SE"], ["sweden", "SE"],
  ["芬兰", "FI"], ["finland", "FI"],
  ["挪威", "NO"], ["norway", "NO"],
  ["波兰", "PL"], ["poland", "PL"],
  ["爱尔兰", "IE"], ["ireland", "IE"],
  ["阿根廷", "AR"], ["argentina", "AR"],
  ["巴西", "BR"], ["brazil", "BR"],
  ["阿联酋", "AE"], ["uae", "AE"],
  ["以色列", "IL"], ["israel", "IL"],
];

export function normalizeCountryCodeFromName(name) {
  const raw = String(name || "").trim();
  if (!raw) return "";
  if (/^[A-Za-z]{2}$/.test(raw)) {
    const up = raw.toUpperCase();
    return up === "UK" ? "GB" : up;
  }
  const lower = raw.toLowerCase();
  for (const [needle, code] of NAME_TO_CODE) {
    if (lower.includes(needle)) return code;
  }
  return "";
}

const NODE_KEYWORD_PATTERNS = [
  [/香港|hong\s*kong|\bhk\b|\bhkg\b/i, "HK"],
  [/台湾|台灣|taiwan|taipei|\btw\b|\btpe\b/i, "TW"],
  [/澳门|澳門|macao|macau|\bmo\b/i, "MO"],
  [/日本|东京|東京|大阪|埼玉|japan|tokyo|osaka|\bjp\b|\bnrt\b|\bkix\b/i, "JP"],
  [/新加坡|狮城|獅城|singapore|\bsg\b|\bsin\b/i, "SG"],
  [/美国|美國|洛杉矶|硅谷|圣何塞|西雅图|纽约|芝加哥|达拉斯|凤凰城|united\s*states|america|los\s*angeles|san\s*jose|seattle|new\s*york|\bus\b|\busa\b|\blax\b|\bsjc\b/i, "US"],
  [/韩国|韓國|首尔|首爾|korea|seoul|\bkr\b|\bicn\b/i, "KR"],
  [/英国|英國|伦敦|倫敦|united\s*kingdom|london|\buk\b|\bgb\b|\blhr\b/i, "GB"],
  [/德国|德國|法兰克福|法蘭克福|germany|frankfurt|\bde\b|\bfra\b/i, "DE"],
  [/法国|法國|巴黎|france|paris|\bfr\b|\bcdg\b/i, "FR"],
  [/荷兰|荷蘭|阿姆斯特丹|netherlands|amsterdam|\bnl\b|\bams\b/i, "NL"],
  [/加拿大|多伦多|温哥华|canada|toronto|vancouver|\bca\b/i, "CA"],
  [/澳大利亚|澳洲|悉尼|墨尔本|australia|sydney|melbourne|\bau\b/i, "AU"],
  [/瑞士|苏黎世|switzerland|zurich|\bch\b/i, "CH"],
  [/印度|孟买|india|mumbai|\bin\b/i, "IN"],
  [/土耳其|伊斯坦布尔|turkey|istanbul|\btr\b/i, "TR"],
  [/俄罗斯|俄羅斯|莫斯科|russia|moscow|\bru\b/i, "RU"],
  [/马来西亚|馬來西亞|吉隆坡|malaysia|\bmy\b/i, "MY"],
  [/泰国|泰國|曼谷|thailand|bangkok|\bth\b/i, "TH"],
  [/越南|胡志明|vietnam|\bvn\b/i, "VN"],
  [/菲律宾|菲律賓|马尼拉|philippines|\bph\b/i, "PH"],
  [/阿根廷|argentina|\bar\b/i, "AR"],
  [/巴西|圣保罗|brazil|\bbr\b/i, "BR"],
  [/阿联酋|迪拜|dubai|\bae\b/i, "AE"],
  [/中国|大陸|回国|回國|上海|北京|广州|深圳|china|\bcn\b/i, "CN"],
];

/**
 * Infers an ISO 3166-1 alpha-2 country code from a Clash/proxy node name,
 * checking regional indicator flag emojis first, then common city/country keywords.
 */
export function inferCountryFromNodeName(nodeName) {
  const name = String(nodeName || "").trim();
  if (!name) return "";

  // Regional indicator pair (U+1F1E6..U+1F1FF -> 'A'..'Z')
  const emojiMatch = name.match(/[\u{1F1E6}-\u{1F1FF}]{2}/u);
  if (emojiMatch) {
    const cps = Array.from(emojiMatch[0]).map((ch) => ch.codePointAt(0) - 0x1f1e6 + 65);
    const code = String.fromCharCode(cps[0], cps[1]);
    if (/^[A-Z]{2}$/.test(code)) {
      return code === "UK" ? "GB" : code;
    }
  }

  for (const [regex, code] of NODE_KEYWORD_PATTERNS) {
    if (regex.test(name)) return code;
  }
  return "";
}

export function getFlagIconPath(countryCode) {
  const code = String(countryCode || "").trim().toLowerCase();
  if (code === "lan") return "icons/flags/lan.png";
  if (BUNDLED_FLAGS.has(code)) return `icons/flags/${code}.png`;
  return "icons/flags/unknown.png";
}
