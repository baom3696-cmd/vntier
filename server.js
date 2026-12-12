// VNTIER server - không cần cài thêm thư viện nào (chỉ cần Node 18+)
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "doi-mat-khau-nay";
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, "data.json");
const TIERS = ["HT1","HT2","HT3","HT4","HT5","MT1","MT2","MT3","MT4","MT5","LT1","LT2","LT3","LT4","LT5"];
const MODES = ["sword","axe","crystal","uhc","smp","mace","potnether","potdiamond"];
const tokens = new Set();
const fails = new Map();

function readData() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); } catch { return []; }
}
function writeData(d) { fs.writeFileSync(DATA_FILE, JSON.stringify(d, null, 1)); }
function send(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}
function body(req) {
  return new Promise((ok) => {
    let b = "";
    req.on("data", (c) => { b += c; if (b.length > 1e5) req.destroy(); });
    req.on("end", () => { try { ok(JSON.parse(b || "{}")); } catch { ok({}); } });
  });
}
function authed(req) {
  const t = (req.headers.authorization || "").replace("Bearer ", "");
  return tokens.has(t);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");

  if (url.pathname === "/api/players" && req.method === "GET") return send(res, 200, readData());

  if (url.pathname === "/api/login" && req.method === "POST") {
    const ip = req.socket.remoteAddress;
    const f = fails.get(ip) || { n: 0, t: 0 };
    if (f.n >= 5 && Date.now() - f.t < 600000) return send(res, 429, { error: "Sai quá nhiều lần, thử lại sau 10 phút" });
    const { password } = await body(req);
    if (password !== ADMIN_PASSWORD) { fails.set(ip, { n: f.n + 1, t: Date.now() }); return send(res, 401, { error: "Sai mật khẩu" }); }
    fails.delete(ip);
    const token = crypto.randomBytes(24).toString("hex");
    tokens.add(token);
    return send(res, 200, { token });
  }

  if (url.pathname === "/api/players" && req.method === "POST") {
    if (!authed(req)) return send(res, 401, { error: "Cần đăng nhập" });
    const { n, d, mode, tier } = await body(req);
    const name = String(n || "").trim().slice(0, 32);
    if (!name || !MODES.includes(mode) || !TIERS.includes(tier)) return send(res, 400, { error: "Dữ liệu không hợp lệ" });
    const data = readData();
    let p = data.find((x) => x.n.toLowerCase() === name.toLowerCase());
    if (!p) { p = { n: name, d: "", t: {} }; data.push(p); }
    if (d) p.d = String(d).slice(0, 40);
    p.t[mode] = tier;
    writeData(data);
    return send(res, 200, { ok: true });
  }

  if (url.pathname === "/api/players" && req.method === "DELETE") {
    if (!authed(req)) return send(res, 401, { error: "Cần đăng nhập" });
    const n = (url.searchParams.get("n") || "").toLowerCase();
    writeData(readData().filter((x) => x.n.toLowerCase() !== n));
    return send(res, 200, { ok: true });
  }

  // file tĩnh
  let f = url.pathname === "/" ? "/index.html" : url.pathname;
  const full = path.join(__dirname, "public", path.normalize(f));
  if (!full.startsWith(path.join(__dirname, "public")) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404); return res.end("Not found");
  }
  const types = { ".html": "text/html; charset=utf-8", ".png": "image/png", ".webp": "image/webp", ".css": "text/css", ".js": "text/javascript" };
  res.writeHead(200, { "Content-Type": types[path.extname(full)] || "application/octet-stream" });
  fs.createReadStream(full).pipe(res);
});

server.listen(PORT, () => console.log("VNTIER chạy tại cổng " + PORT));
