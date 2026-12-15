require("dotenv").config();

const express = require("express");
const cors = require("cors");
const path = require("path");

const ffrankService = require("./ffrank-service");
const teamsApi = require("./teams-api");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "20mb" }));

// API đăng ký và quản lý đội
app.use("/api", teamsApi);

// Bảo vệ file nội bộ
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

// Hiển thị website
app.use(
  express.static(path.join(__dirname, ".."), {
    index: false
  })
);

// Sáu khung giờ CUSTOM NLG
const SLOT_WINDOWS = {
  "13:00": ["13:00", "15:00", 0],
  "15:00": ["15:00", "17:00", 0],
  "18:00": ["18:00", "20:00", 0],
  "20:00": ["20:00", "21:30", 0],
  "22:00": ["22:00", "23:00", 0],
  "23:30": ["23:30", "01:20", 1]
};

function addDays(dateString, days) {
  const [year, month, day] = dateString.split("-").map(Number);

  const date = new Date(
    Date.UTC(year, month - 1, day + days)
  );

  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0")
  ].join("-");
}

function isValidDate(dateString) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateString || ""))) {
    return false;
  }

  const [year, month, day] = dateString.split("-").map(Number);

  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function normalizeRemoveMatches(value) {
  if (value === undefined || value === null || value === "") {
    return [];
  }

  // Tương thích kiểu cũ: removeMatches = 2
  // nghĩa là bỏ trận số 1 và trận số 2.
  if (typeof value === "number" || typeof value === "string") {
    const count = Number(value);

    if (
      !Number.isInteger(count) ||
      count < 0 ||
      count > 100
    ) {
      throw new Error("Số trận bỏ qua không hợp lệ.");
    }

    return Array.from(
      { length: count },
      (_, index) => index + 1
    );
  }

  // Kiểu mới: removeMatches = [2, 4]
  if (Array.isArray(value)) {
    if (value.length > 100) {
      throw new Error("Danh sách trận bỏ qua quá dài.");
    }

    const numbers = value.map(Number);

    if (
      numbers.some(
        number =>
          !Number.isInteger(number) ||
          number < 1 ||
          number > 100
      )
    ) {
      throw new Error("Danh sách trận bỏ qua không hợp lệ.");
    }

    return [...new Set(numbers)];
  }

  throw new Error("Dữ liệu removeMatches không hợp lệ.");
}

// Kiểm tra server
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "CUSTOM NLG API đang hoạt động"
  });
});

// Lấy dữ liệu trận và tạo BXH
app.post("/api/ffrank/leaderboard", async (req, res) => {
  try {
    const {
      accountId,
      date,
      timeSlot,
      start,
      end
    } = req.body || {};

    if (!/^[0-9]{5,20}$/.test(String(accountId || ""))) {
      return res.status(400).json({
        success: false,
        message: "ID Garena phải gồm 5–20 chữ số."
      });
    }

    let startTime;
    let endTime;
    let requestedWindow;

    // Kiểu 1: nhận ngày và khung giờ
    if (date !== undefined || timeSlot !== undefined) {
      if (!isValidDate(date)) {
        return res.status(400).json({
          success: false,
          message: "Ngày thi đấu không hợp lệ."
        });
      }

      const slot = SLOT_WINDOWS[timeSlot];

      if (!slot) {
        return res.status(400).json({
          success: false,
          message: "Khung giờ thi đấu không hợp lệ."
        });
      }

      const [slotStart, slotEnd, nextDay] = slot;
      const endDate = addDays(date, nextDay);

      startTime = `${date} ${slotStart}`;
      endTime = `${endDate} ${slotEnd}`;

      requestedWindow = {
        date,
        timeSlot,
        start: startTime,
        end: endTime
      };
    } else {
      // Kiểu 2: nhận khoảng thời gian trực tiếp từ frontend
      const timePattern = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

      if (
        !timePattern.test(String(start || "")) ||
        !timePattern.test(String(end || ""))
      ) {
        return res.status(400).json({
          success: false,
          message: "Thời gian không hợp lệ. Dùng YYYY-MM-DD HH:mm."
        });
      }

      const startDate = start.slice(0, 10);
      const endDate = end.slice(0, 10);

      if (!isValidDate(startDate) || !isValidDate(endDate)) {
        return res.status(400).json({
          success: false,
          message: "Ngày bắt đầu hoặc kết thúc không hợp lệ."
        });
      }

      startTime = start;
      endTime = end;

      requestedWindow = {
        start: startTime,
        end: endTime
      };
    }

    const removeMatches = normalizeRemoveMatches(
      req.body?.removeMatches
    );

    console.log("[FFRank] Bắt đầu lấy dữ liệu:", {
      accountId: String(accountId),
      start: startTime,
      end: endTime,
      removeMatches
    });

    const result = await ffrankService.calculateFFRank({
      accountId: String(accountId),
      start: startTime,
      end: endTime,
      removeMatches,

      // Không tự động loại trận chỉ vì khác danh sách người chơi.
      sameRoomOnly: false
    });

    console.log("[FFRank] Hoàn tất:", {
      success: result?.success,
      matchCount: result?.matchCount,
      teamCount: result?.teamCount
    });

    return res.json({
      ...result,
      requestedWindow
    });

  } catch (error) {
    console.error("[FFRank ERROR]", error);

    return res.status(502).json({
      success: false,
      message: error.message || "Không thể lấy dữ liệu FFRank."
    });
  }
});

// Trang chủ
app.get("/", (req, res) => {
  res.sendFile(
    path.join(__dirname, "..", "index.html")
  );
});

// Khởi động server
app.listen(PORT, "0.0.0.0", () => {
  console.log(`CUSTOM NLG API đang chạy tại cổng ${PORT}`);
});