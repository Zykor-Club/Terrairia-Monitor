// TShock REST 客户端：只管「人和服务器」，方块与实体走插件（docs/16-REST与插件分工.md）
// 端点实测见 MapViewer/docs/16：令牌必须放查询串（Bearer 会 401）

// base 支持三种写法：绝对地址（跨域需服务端给 CORS）、同源路径（/rest/，走本地反代）、空（默认 /rest/）
export function createRest({ base, token, timeoutMs = 5000 }) {
  let root = String(base || "").trim();
  if (!root) root = "/rest/";
  if (root.startsWith("/")) {
    root = new URL(root, location.href).href;
  } else if (/^https?:\/\//i.test(root)) {
    root = root.replace(/\/?$/, "/");
  } else {
    throw new Error("REST 地址要写成 /rest/ 或 http://主机:端口/ 这两种形式");
  }

  async function call(path, params = {}) {
    const url = new URL(root + path.replace(/^\//, ""));
    url.hash = "";
    if (token) url.searchParams.set("token", token);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
    }
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    let text = "";
    try {
      const res = await fetch(url.toString(), { signal: ac.signal, cache: "no-store" });
      text = await res.text();
      if (!res.ok) throw new Error("HTTP " + res.status + (text ? " · " + text.slice(0, 120) : ""));
    } finally { clearTimeout(timer); }
    let data;
    try { data = text ? JSON.parse(text) : {}; } catch { return { raw: text }; }
    // TShock 的错误也走 200，用 status 字段表达
    if (data && data.status && String(data.status) !== "200" && data.error) {
      throw new Error(String(data.error));
    }
    return data;
  }

  return {
    base: root,
    status: () => call("/v2/server/status"),
    players: async () => {
      const d = await call("/v2/players/list");
      return Array.isArray(d.players) ? d.players : [];
    },
    kick: (player, reason) => call("/v2/players/kick", { player, reason }),
    ban: (player, reason) => call("/v3/bans/create", { identifier: "name:" + player, reason }),
    mute: (player) => call("/v2/players/mute", { player }),
    unmute: (player) => call("/v2/players/unmute", { player }),
    broadcast: (msg) => call("/v2/server/broadcast", { msg }),
  };
}