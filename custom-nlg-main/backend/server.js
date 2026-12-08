require("dotenv").config();

const express = require("express");
const cors = require("cors");
const path = require("path");
const ffrankService = require("./ffrank-service");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "20mb" }));
app.use(express.static(path.join(__dirname, ".."), { index: false }));

app.get("/api/health", (req, res) => {
  res.json({ success: true, message: "CUSTOM NLG API đang hoạt động" });
});

// Lấy dữ liệu trận từ FFRank, tổng hợp BXH và trả về cho tinhdiem.html.
// Cookie Garena chỉ được đọc ở máy chủ từ biến môi trường GARENA_COOKIE.
app.post("/api/ffrank/leaderboard", async (req, res) => {
  try {
    const { accountId, date, timeSlot, removeMatches = 0 } = req.body || {};

    if (!/^[0-9]{5,20}$/.test(String(accountId || ""))) {
      return res.status(400).json({ success: false, message: "ID Garena phải gồm 5–20 chữ số." });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || "")) || !/^\d{2}:\d{2}$/.test(String(timeSlot || ""))) {
      return res.status(400).json({ success: false, message: "Ngày thi đấu hoặc khung giờ không hợp lệ." });
    }

    const removeCount = Number(removeMatches);
    if (!Number.isInteger(removeCount) || removeCount < 0 || removeCount > 100) {
      return res.status(400).json({ success: false, message: "Số trận bỏ qua không hợp lệ." });
    }

    const result = await ffrankService.calculateFFRank({
      accountId: String(accountId),
      start: `${date} ${timeSlot}`,
      end: `${date} 23:59`,
      removeMatches: Array.from({ length: removeCount }, (_, index) => index + 1)
    });

    return res.json(result);
  } catch (error) {
    console.error("[FFRank]", error.message);
    return res.status(502).json({
      success: false,
      message: error.message || "Không thể lấy dữ liệu FFRank."
    });
  }
});

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`CUSTOM NLG API đang chạy tại cổng ${PORT}`);
});
