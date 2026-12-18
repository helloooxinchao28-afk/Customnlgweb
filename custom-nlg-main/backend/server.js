
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const path = require("path");

const ffrankService = require("./ffrank-service");
const teamsApi = require("./teams-api");

const app = express();
const PORT = process.env.PORT || 3000;

// Trên Vercel, trang HTML trong public/ do Vercel tự phục vụ.
const ON_VERCEL = Boolean(process.env.VERCEL);
const PUBLIC_DIR = path.join(__dirname, "..", "public");
const TIME_ZONE = "Asia/Ho_Chi_Minh";

// =====================================
// MIDDLEWARE
// =====================================

app.use(cors());
app.use(express.json({ limit: "20mb" }));

// API đăng ký và quản lý đội
app.use("/api", teamsApi);

// =====================================
// BẢO VỆ MÃ NGUỒN VÀ DỮ LIỆU NỘI BỘ
// =====================================

app.use((req, res, next) => {
  let p;

  try {
    p = decodeURIComponent(req.path);
  } catch {
    return res.sendStatus(400);
  }

  if (
    /^\/(backend|data|node_modules)(\/|$)/i.test(p) ||
    /\.(bak|backup|swp|env)(\.|$)/i.test(p) ||
    /(^|\/)(server|ffrank-service|ffrank-api|garenaApi|teams-api)\.js/i.test(p)
  ) {
    return res.sendStatus(404);
  }

  next();
});

// =====================================
// PHỤC VỤ WEBSITE
// =====================================

if (!ON_VERCEL) {
  app.use(express.static(PUBLIC_DIR, { index: false }));
}

// =====================================
// KIỂM TRA SERVER
// =====================================

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "CUSTOM NLG API đang hoạt động",
    timeZone: TIME_ZONE
  });
});

// =====================================
// KIỂM TRA NGÀY GIỜ
// =====================================

function isValidDateTime(value) {
  if (typeof value !== "string") {
    return false;
  }

  const match = value.match(
    /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/
  );

  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);

  if (
    month < 1 ||
    month > 12 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return false;
  }

  const date = new Date(
    Date.UTC(year, month - 1, day)
  );

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

// =====================================
// API TÍNH ĐIỂM FFRANK
// =====================================

app.post("/api/ffrank/leaderboard", async (req, res) => {
  try {
    const {
      accountId,
      start,
      end,
      removeMatches = 0,
      cpr = null,
      allowEarly = true,
      sameRoomOnly = false
    } = req.body || {};

    // Kiểm tra ID Garena
    const id = String(accountId || "").trim();

    if (!/^[0-9]{5,20}$/.test(id)) {
      return res.status(400).json({
        success: false,
        message: "ID Garena phải gồm 5–20 chữ số."
      });
    }

    // Kiểm tra thời gian bắt đầu
    if (!isValidDateTime(start)) {
      return res.status(400).json({
        success: false,
        message: "Thời gian bắt đầu không hợp lệ. Dùng YYYY-MM-DD HH:mm."
      });
    }

    // Kiểm tra thời gian kết thúc
    if (!isValidDateTime(end)) {
      return res.status(400).json({
        success: false,
        message: "Thời gian kết thúc không hợp lệ. Dùng YYYY-MM-DD HH:mm."
      });
    }

    // Kiểm tra khoảng thời gian
    const moment = require("moment-timezone");

    const startMoment = moment.tz(
      start,
      "YYYY-MM-DD HH:mm",
      true,
      TIME_ZONE
    );

    const endMoment = moment.tz(
      end,
      "YYYY-MM-DD HH:mm",
      true,
      TIME_ZONE
    );

    if (!endMoment.isAfter(startMoment)) {
      return res.status(400).json({
        success: false,
        message: "Thời gian kết thúc phải sau thời gian bắt đầu."
      });
    }

    // Kiểm tra số trận bỏ qua
    const removeCount = Number(removeMatches);

    if (
      !Number.isInteger(removeCount) ||
      removeCount < 0 ||
      removeCount > 100
    ) {
      return res.status(400).json({
        success: false,
        message: "Số trận bỏ qua không hợp lệ."
      });
    }

    // Kiểm tra CPR
    if (
      cpr !== null &&
      cpr !== undefined &&
      cpr !== "" &&
      (!Number.isFinite(Number(cpr)) || Number(cpr) < 0)
    ) {
      return res.status(400).json({
        success: false,
        message: "Mốc CPR không hợp lệ."
      });
    }

    console.log("[FFRank] Bắt đầu tính điểm:", {
      accountId: id,
      start,
      end,
      removeCount,
      cpr,
      allowEarly,
      sameRoomOnly
    });

    // =====================================
    // LẤY DỮ LIỆU VÀ TÍNH ĐIỂM
    // =====================================

    const result = await ffrankService.calculateFFRank({
      accountId: id,
      start,
      end,

      removeMatches: Array.from(
        { length: removeCount },
        (_, index) => index + 1
      ),

      cpr,
      allowEarly: allowEarly !== false,
      sameRoomOnly: sameRoomOnly === true
    });

    if (!result || result.success !== true) {
      throw new Error("Không nhận được kết quả tính điểm hợp lệ.");
    }

    if (!Array.isArray(result.teams)) {
      throw new Error("Dữ liệu bảng xếp hạng không hợp lệ.");
    }

    console.log("[FFRank] Hoàn tất:", {
      accountId: id,
      foundMatchCount: result.foundMatchCount,
      matchCount: result.matchCount,
      teamCount: result.teamCount
    });

    return res.json({
      ...result,

      requestedWindow: {
        start,
        end
      }
    });

  } catch (error) {
    console.error("[FFRank] Lỗi:", error);

    return res.status(502).json({
      success: false,
      message:
        error.message ||
        "Không thể lấy dữ liệu FFRank."
    });
  }
});

// =====================================
// TRANG CHỦ
// =====================================

if (!ON_VERCEL) {
  app.get("/", (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, "index.html"));
  });
}

// =====================================
// XỬ LÝ API KHÔNG TỒN TẠI
// =====================================

app.use("/api", (req, res) => {
  res.status(404).json({
    success: false,
    message: "API không tồn tại."
  });
});

// =====================================
// KHỞI ĐỘNG SERVER
// =====================================

if (require.main === module) {
  app.listen(PORT, "0.0.0.0", () => {
    console.log("-----------------------------------");
    console.log("CUSTOM NLG API đang hoạt động");
    console.log(`Port: ${PORT}`);
    console.log(`Time zone: ${TIME_ZONE}`);
    console.log("-----------------------------------");
  });
}

module.exports = app;
