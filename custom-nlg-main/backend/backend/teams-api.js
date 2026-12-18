// teams-api.js — lưu đăng ký đội trên máy chủ, dùng chung cho mọi thiết bị.
// - Có biến môi trường MONGODB_URI  -> lưu vào MongoDB (phù hợp hosting miễn phí, dữ liệu không mất khi khởi động lại)
// - Không có MONGODB_URI            -> lưu vào file data/teams.json như cũ
const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const router = express.Router();
router.use(express.json({ limit: "1mb" }));

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, "data"));
const FILE = path.join(DATA_DIR, "teams.json");
const SLOTS = ["13:00", "15:00", "18:00", "20:00", "22:00", "23:50"];
const CAPACITY = 20;
const MAX_LOGO_CHARS = 700_000; // ~500KB dạng data URL
const USE_MONGO = !!process.env.MONGODB_URI;

// ---------- Lưu trữ ----------

// 1) File JSON
function load() {
  try {
    const v = JSON.parse(fs.readFileSync(FILE, "utf8"));
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function save(teams) {
  const tmp = FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(teams));
  fs.renameSync(tmp, FILE); // ghi nguyên tử, tránh hỏng file
}

const fileStore = {
  async list() { return load(); },
  async add(team) { const t = load(); t.unshift(team); save(t); },
  async logoByPid(pid) { const t = load().find((x) => x.pid === pid && x.logo); return t ? t.logo : null; },
  async setStatus(id, status) {
    const teams = load();
    const t = teams.find((x) => x.id === id);
    if (!t) return false;
    t.status = status;
    save(teams);
    return true;
  },
  async remove(id) {
    const teams = load();
    const next = teams.filter((x) => x.id !== id);
    if (next.length === teams.length) return false;
    save(next);
    return true;
  },
};

// 2) MongoDB
let colPromise = null;
function getCol() {
  if (!colPromise) {
    colPromise = (async () => {
      const { MongoClient } = require("mongodb");
      const client = new MongoClient(process.env.MONGODB_URI);
      await client.connect();
      const c = client.db(process.env.MONGODB_DB || "customnlg").collection("teams");
      await c.createIndex({ id: 1 }, { unique: true });
      await c.createIndex({ pid: 1 });
      return c;
    })();
    colPromise.catch(() => { colPromise = null; }); // lỗi kết nối thì lần sau thử lại
  }
  return colPromise;
}

const mongoStore = {
  // Danh sách KHÔNG kèm dữ liệu logo (nặng); dùng cờ hasLogo
  async list() {
    const c = await getCol();
    return c.find({}, { projection: { _id: 0, logo: 0 } }).sort({ createdAt: -1 }).toArray();
  },
  async add(team) { const c = await getCol(); await c.insertOne({ ...team }); },
  async logoByPid(pid) {
    const c = await getCol();
    const t = await c.findOne({ pid, logo: { $ne: "" } }, { projection: { logo: 1 } });
    return t ? t.logo : null;
  },
  async setStatus(id, status) {
    const c = await getCol();
    const r = await c.updateOne({ id }, { $set: { status } });
    return r.matchedCount > 0;
  },
  async remove(id) {
    const c = await getCol();
    const r = await c.deleteOne({ id });
    return r.deletedCount > 0;
  },
};

if (!USE_MONGO) {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) { console.error("[teams-api] Không tạo được thư mục dữ liệu:", e.message); }
}
const store = USE_MONGO ? mongoStore : fileStore;
console.log("[teams-api] Nơi lưu đội:", USE_MONGO ? "MongoDB" : "file " + FILE);

// ---------- Tiện ích ----------

const norm = (s) => String(s ?? "").trim().toLowerCase();
// Chuẩn hóa ID: bỏ khoảng trắng và đuôi "**" mà Garena có thể che
const normId = (x) => String(x ?? "").trim().replace(/\*+$/, "");
const active = (t) => t.status !== "Từ chối";
const hasLogo = (t) => (typeof t.hasLogo === "boolean" ? t.hasLogo : !!t.logo);
const logoUrl = (t) => (hasLogo(t) ? `/api/teams/logo/${t.pid}` : "");

// Bọc route async: lỗi bất ngờ trả về JSON 500 thay vì làm treo yêu cầu
const wrap = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch((err) => {
    console.error("[teams-api] Lỗi:", err);
    if (!res.headersSent) res.status(500).json({ success: false, message: "Lỗi máy chủ, vui lòng thử lại." });
  });

// Giới hạn đăng ký: 10 lượt / giờ / IP
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((x) => now - x < 3600_000);
  list.push(now);
  hits.set(ip, list);
  return list.length > 10;
}

// ---------- Công khai ----------

// Đăng ký đội
router.post("/teams", wrap(async (req, res) => {
  if (rateLimited(req.ip)) {
    return res.status(429).json({ success: false, message: "Bạn gửi quá nhiều lần, vui lòng thử lại sau." });
  }
  const b = req.body || {};
  const teamName = String(b.teamName ?? "").trim();
  const captainName = String(b.captainName ?? "").trim();
  const captainUid = String(b.captainUid ?? "").trim();
  const contact = String(b.contact ?? "").trim();
  const slot = String(b.slot ?? "").trim();
  const logo = String(b.logo ?? "");

  if (!teamName || teamName.length > 50) return res.status(400).json({ success: false, message: "Tên đội không hợp lệ (1–50 ký tự)." });
  if (!captainName || captainName.length > 40) return res.status(400).json({ success: false, message: "Tên đội trưởng không hợp lệ." });
  if (!/^[0-9]{5,20}$/.test(captainUid)) return res.status(400).json({ success: false, message: "UID đội trưởng phải gồm 5–20 chữ số." });
  if (!contact || contact.length > 70) return res.status(400).json({ success: false, message: "Thông tin liên hệ không hợp lệ." });
  if (!SLOTS.includes(slot)) return res.status(400).json({ success: false, message: "Khung giờ không hợp lệ." });
  if (logo && (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo) || logo.length > MAX_LOGO_CHARS)) {
    return res.status(400).json({ success: false, message: "Logo không hợp lệ hoặc quá lớn." });
  }

  const teams = await store.list();
  if (teams.filter((t) => t.slot === slot && active(t)).length >= CAPACITY) {
    return res.status(409).json({ success: false, message: "Khung giờ này đã đủ 20 đội. Vui lòng chọn giờ khác." });
  }
  if (teams.some((t) => active(t) && norm(t.teamName) === norm(teamName))) {
    return res.status(409).json({ success: false, message: "Tên đội này đã đăng ký. Hãy kiểm tra lại với ban tổ chức." });
  }
  if (teams.some((t) => active(t) && t.slot === slot && t.captainUid === captainUid)) {
    return res.status(409).json({ success: false, message: "UID đội trưởng này đã đăng ký trong khung giờ này." });
  }

  const code = "NLG-" + Date.now().toString(36).toUpperCase().slice(-6) + "-" + crypto.randomBytes(2).toString("hex").toUpperCase().slice(0, 3);
  await store.add({
    id: code,
    code,
    pid: crypto.randomBytes(8).toString("hex"), // mã công khai dùng cho ảnh logo
    teamName, captainName, captainUid, contact, slot, logo,
    hasLogo: !!logo,
    status: "Chờ duyệt",
    createdAt: new Date().toISOString(),
  });
  res.json({ success: true, code });
}));

// Danh sách công khai (KHÔNG có SĐT/Zalo, UID, tên đội trưởng)
router.get("/teams/public", wrap(async (req, res) => {
  res.set("Cache-Control", "no-store");
  const teams = await store.list();
  res.json({
    teams: teams.filter(active).map((t) => ({
      teamName: t.teamName, slot: t.slot, status: t.status,
      logo: logoUrl(t), createdAt: t.createdAt,
    })),
  });
}));

// Ảnh logo
router.get("/teams/logo/:pid", wrap(async (req, res) => {
  const logo = await store.logoByPid(req.params.pid);
  if (!logo) return res.sendStatus(404);
  const m = /^data:(image\/[a-z]+);base64,(.+)$/.exec(logo);
  if (!m) return res.sendStatus(404);
  res.set("Content-Type", m[1]);
  res.set("Cache-Control", "public, max-age=86400");
  res.send(Buffer.from(m[2], "base64"));
}));

// Ghép đội từ kết quả FFRank với đội đã đăng ký.
// Thứ tự ưu tiên: UID đội trưởng (bỏ đuôi "**"), nếu trùng nhiều đội thì ưu tiên đúng khung giờ
// (body.slot, tùy chọn) rồi lấy đội đăng ký mới nhất; không có UID khớp thì ghép theo tên đội.
router.post("/teams/match", wrap(async (req, res) => {
  const input = Array.isArray(req.body?.teams) ? req.body.teams.slice(0, 200) : [];
  const slot = String(req.body?.slot ?? "").trim();
  const teams = (await store.list()).filter(active);

  const matches = input.map((row) => {
    const ids = new Set(
      (Array.isArray(row.playerIds) ? row.playerIds : []).map(normId).filter(Boolean)
    );

    let found = ids.size ? teams.filter((t) => ids.has(normId(t.captainUid))) : [];

    // Cùng một UID đăng ký ở nhiều đội: ưu tiên đúng khung giờ
    if (found.length > 1 && slot) {
      const bySlot = found.filter((t) => t.slot === slot);
      if (bySlot.length) found = bySlot;
    }

    // Không khớp UID: thử ghép theo tên đội
    if (!found.length) {
      const names = [row.displayName, row.teamName].map(norm).filter(Boolean);
      found = names.length ? teams.filter((t) => names.includes(norm(t.teamName))) : [];
    }

    const t = found[0]; // danh sách được sắp xếp mới nhất ở đầu
    return t ? { teamName: t.teamName, logo: logoUrl(t), slot: t.slot } : null;
  });

  res.json({ matches });
}));

// ---------- Quản trị (cần header x-admin-user = ADMIN_USER và x-admin-key = ADMIN_KEY trong .env) ----------
const dec = (v) => { try { return decodeURIComponent(String(v || "")); } catch { return String(v || ""); } };
const safeEq = (a, b) => {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};
function adminOnly(req, res, next) {
  const key = process.env.ADMIN_KEY;
  const user = process.env.ADMIN_USER;
  if (!key || !user) return res.status(503).json({ message: "Chưa cấu hình ADMIN_USER và ADMIN_KEY trên máy chủ." });
  const okUser = safeEq(dec(req.get("x-admin-user")), user);
  const okKey = safeEq(dec(req.get("x-admin-key")), key);
  if (!(okUser && okKey)) return res.status(401).json({ message: "Sai tên đăng nhập hoặc mã quản trị." });
  next();
}

router.get("/admin/teams", adminOnly, wrap(async (req, res) => {
  const teams = await store.list();
  res.json({ teams: teams.map((t) => ({ ...t, logo: logoUrl(t) })) });
}));

router.patch("/admin/teams/:id", adminOnly, wrap(async (req, res) => {
  const status = String(req.body?.status ?? "");
  if (!["Chờ duyệt", "Đã duyệt", "Từ chối"].includes(status)) return res.status(400).json({ message: "Trạng thái không hợp lệ." });
  const ok = await store.setStatus(req.params.id, status);
  if (!ok) return res.sendStatus(404);
  res.json({ success: true });
}));

router.delete("/admin/teams/:id", adminOnly, wrap(async (req, res) => {
  const ok = await store.remove(req.params.id);
  if (!ok) return res.sendStatus(404);
  res.json({ success: true });
}));

module.exports = router;
