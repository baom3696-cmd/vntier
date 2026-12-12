
// VNTIER server - lưu dữ liệu player bằng PostgreSQL (Neon)
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Pool } = require("pg");

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "doi-mat-khau-nay";
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, "data.json");
const DATABASE_URL = process.env.DATABASE_URL;

if (!DATABASE_URL) {
  console.error("Thiếu DATABASE_URL. Hãy thêm Neon connection string trong Render > Environment.");
  process.exit(1);
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const TIERS = ["HT1","HT2","HT3","HT4","HT5","MT1","MT2","MT3","MT4","MT5","LT1","LT2","LT3","LT4","LT5"];
const MODES = ["sword","axe","crystal","uhc","smp","mace","potnether","potdiamond"];
const tokens = new Set();
const fails = new Map();

function send(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

function body(req) {
  return new Promise((resolve, reject) => {
    let b = "";
    req.on("data", (chunk) => {
      b += chunk;
      if (b.length > 1e5) {
        reject(new Error("Dữ liệu gửi lên quá lớn"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try { resolve(JSON.parse(b || "{}")); }
      catch { reject(new Error("JSON không hợp lệ")); }
    });
    req.on("error", reject);
  });
}

function authed(req) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  return tokens.has(token);
}

async function initDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS players (
      name_key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      discord TEXT NOT NULL DEFAULT '',
      tiers JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // Nhập dữ liệu cũ từ data.json nếu player đó chưa có trong Neon.
  if (fs.existsSync(DATA_FILE)) {
    let oldPlayers = [];
    try {
      oldPlayers = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    } catch (err) {
      console.error("Không đọc được data.json:", err.message);
    }

    if (Array.isArray(oldPlayers)) {
      for (const player of oldPlayers) {
        const name = String(player?.n || "").trim().slice(0, 32);
        if (!name) continue;
        const discord = String(player?.d || "").slice(0, 40);
        const tiers = player?.t && typeof player.t === "object" && !Array.isArray(player.t)
          ? player.t : {};
        await pool.query(
          `INSERT INTO players (name_key, name, discord, tiers)
           VALUES (LOWER($1), $1, $2, $3::jsonb)
           ON CONFLICT (name_key) DO NOTHING`,
          [name, discord, JSON.stringify(tiers)]
        );
      }
      console.log(`Đã kiểm tra/chuyển ${oldPlayers.length} player từ data.json (nếu chưa có trong Neon).`);
    }
  }

  console.log("Đã kết nối PostgreSQL và khởi tạo bảng players.");
}

async function getPlayers() {
  const result = await pool.query(
    "SELECT name AS n, discord AS d, tiers AS t FROM players ORDER BY LOWER(name)"
  );
  return result.rows;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");

    if (url.pathname === "/api/players" && req.method === "GET") {
      return send(res, 200, await getPlayers());
    }

    if (url.pathname === "/api/login" && req.method === "POST") {
      const ip = req.socket.remoteAddress || "unknown";
      const fail = fails.get(ip) || { n: 0, t: 0 };
      if (fail.n >= 5 && Date.now() - fail.t < 600000) {
        return send(res, 429, { error: "Sai quá nhiều lần, thử lại sau 10 phút" });
      }

      const { password } = await body(req);
      if (password !== ADMIN_PASSWORD) {
        fails.set(ip, { n: fail.n + 1, t: Date.now() });
        return send(res, 401, { error: "Sai mật khẩu" });
      }

      fails.delete(ip);
      const token = crypto.randomBytes(24).toString("hex");
      tokens.add(token);
      return send(res, 200, { token });
    }

    if (url.pathname === "/api/players" && req.method === "POST") {
      if (!authed(req)) return send(res, 401, { error: "Cần đăng nhập" });

      const { n, d, mode, tier } = await body(req);
      const name = String(n || "").trim().slice(0, 32);
      if (!name || !MODES.includes(mode) || !TIERS.includes(tier)) {
        return send(res, 400, { error: "Dữ liệu không hợp lệ" });
      }

      const discord = String(d || "").slice(0, 40);
      await pool.query(
        `INSERT INTO players (name_key, name, discord, tiers)
         VALUES (LOWER($1), $1, $2, jsonb_build_object($3::text, $4::text))
         ON CONFLICT (name_key) DO UPDATE SET
           name = EXCLUDED.name,
           discord = CASE WHEN EXCLUDED.discord <> '' THEN EXCLUDED.discord ELSE players.discord END,
           tiers = players.tiers || EXCLUDED.tiers,
           updated_at = NOW()`,
        [name, discord, mode, tier]
      );

      return send(res, 200, { ok: true });
    }

    if (url.pathname === "/api/players" && req.method === "DELETE") {
      if (!authed(req)) return send(res, 401, { error: "Cần đăng nhập" });
      const name = (url.searchParams.get("n") || "").trim().toLowerCase();
      if (!name) return send(res, 400, { error: "Thiếu tên player" });

      // Chỉ xóa khi admin chủ động gọi API DELETE.
      await pool.query("DELETE FROM players WHERE name_key = $1", [name]);
      return send(res, 200, { ok: true });
    }

    // Phục vụ file tĩnh từ thư mục public
    const requested = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const publicDir = path.resolve(__dirname, "public");
    const full = path.resolve(publicDir, requested);

    if (!full.startsWith(publicDir + path.sep) && full !== path.join(publicDir, "index.html")) {
      res.writeHead(403);
      return res.end("Forbidden");
    }
    if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.writeHead(404);
      return res.end("Not found");
    }

    const types = {
      ".html": "text/html; charset=utf-8",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".svg": "image/svg+xml",
      ".ico": "image/x-icon",
      ".css": "text/css; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8"
    };
    res.writeHead(200, { "Content-Type": types[path.extname(full).toLowerCase()] || "application/octet-stream" });
    fs.createReadStream(full).pipe(res);
  } catch (err) {
    console.error("Lỗi xử lý request:", err);
    if (!res.headersSent) send(res, 500, { error: "Lỗi máy chủ" });
    else res.end();
  }
});

initDatabase()
  .then(() => server.listen(PORT, () => console.log("VNTIER chạy tại cổng " + PORT)))
  .catch((err) => {
    console.error("Không khởi tạo được database:", err);
    process.exit(1);
  });

process.on("SIGTERM", async () => {
  server.close();
  await pool.end();
  process.exit(0);
});
