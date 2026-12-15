// teams-api.js — lưu đăng ký đội trên máy chủ (file JSON), dùng chung cho mọi thiết bị.
const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const router = express.Router();
router.use(express.json({ limit: "1mb" }));

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, "data"));
const FILE = path.join(DATA_DIR, "teams.json");
const SLOTS = ["13:00", "15:00", "18:00", "20:00", "22:50", "23:50"];
const CAPACITY = 20;
const MAX_LOGO_CHARS = 700_000; // ~500KB dạng data URL

fs.mkdirSync(DATA_DIR, { recursive: true });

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

const norm = (s) => String(s ?? "").trim().toLowerCase();
// Chuẩn hóa ID: bỏ khoảng trắng và đuôi "**" mà Garena có thể che
const normId = (x) => String(x ?? "").trim().replace(/\*+$/, "");
const active = (t) => t.status !== "Từ chối";
const logoUrl = (t) => (t.logo ? `/api/teams/logo/${t.pid}` : "");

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
router.post("/teams", (req, res) => {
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

  const teams = load();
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
  teams.unshift({
    id: code,
    code,
    pid: crypto.randomBytes(8).toString("hex"), // mã công khai dùng cho ảnh logo
    teamName, captainName, captainUid, contact, slot, logo,
    status: "Chờ duyệt",
    createdAt: new Date().toISOString(),
  });
  save(teams);
  res.json({ success: true, code });
});

// Danh sách công khai (KHÔNG có SĐT/Zalo, UID, tên đội trưởng)
router.get("/teams/public", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({
    teams: load().filter(active).map((t) => ({
      teamName: t.teamName, slot: t.slot, status: t.status,
      logo: logoUrl(t), createdAt: t.createdAt,
    })),
  });
});

// Ảnh logo
router.get("/teams/logo/:pid", (req, res) => {
  const t = load().find((x) => x.pid === req.params.pid && x.logo);
  if (!t) return res.sendStatus(404);
  const m = /^data:(image\/[a-z]+);base64,(.+)$/.exec(t.logo);
  if (!m) return res.sendStatus(404);
  res.set("Content-Type", m[1]);
  res.set("Cache-Control", "public, max-age=86400");
  res.send(Buffer.from(m[2], "base64"));
});

// Ghép đội từ kết quả FFRank với đội đã đăng ký.
// Thứ tự ưu tiên: UID đội trưởng (bỏ đuôi "**"), nếu trùng nhiều đội thì ưu tiên đúng khung giờ
// (body.slot, tùy chọn) rồi lấy đội đăng ký mới nhất; không có UID khớp thì ghép theo tên đội.
router.post("/teams/match", (req, res) => {
  const input = Array.isArray(req.body?.teams) ? req.body.teams.slice(0, 200) : [];
  const slot = String(req.body?.slot ?? "").trim();
  const teams = load().filter(active);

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

    const t = found[0]; // danh sách được lưu mới nhất ở đầu
    return t ? { teamName: t.teamName, logo: logoUrl(t), slot: t.slot } : null;
  });

  res.json({ matches });
});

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

router.get("/admin/teams", adminOnly, (req, res) => {
  res.json({ teams: load().map((t) => ({ ...t, logo: logoUrl(t) })) });
});

router.patch("/admin/teams/:id", adminOnly, (req, res) => {
  const status = String(req.body?.status ?? "");
  if (!["Chờ duyệt", "Đã duyệt", "Từ chối"].includes(status)) return res.status(400).json({ message: "Trạng thái không hợp lệ." });
  const teams = load();
  const t = teams.find((x) => x.id === req.params.id);
  if (!t) return res.sendStatus(404);
  t.status = status;
  save(teams);
  res.json({ success: true });
});

router.delete("/admin/teams/:id", adminOnly, (req, res) => {
  const teams = load();
  const next = teams.filter((x) => x.id !== req.params.id);
  if (next.length === teams.length) return res.sendStatus(404);
  save(next);
  res.json({ success: true });
});

module.exports = router;
