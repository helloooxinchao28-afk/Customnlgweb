
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const ffrank = require("./ffrank-api");

const app = express();

app.use(cors());
app.use(express.json());

app.get("/api/ffrank/status", (req, res) => {
  res.json({
    success: true,
    message: "FFRank API server đang hoạt động"
  });
});

app.post("/api/ffrank/matches", async (req, res) => {
  try {
    const { accountId, start, end } = req.body;

    if (!accountId || !Number.isFinite(start) ||
        !Number.isFinite(end) || start >= end) {
      return res.status(400).json({
        success: false,
        message: "accountId, start hoặc end không hợp lệ"
      });
    }

    const matches = await ffrank.findMatches(
      accountId,
      start,
      end
    );

    const details = await ffrank.getMatchDetails(matches);

    return res.json({
      success: true,
      totalMatches: matches.length,
      matches: details
    });

  } catch (error) {
    console.error("FFRank API:", error.message);

    return res.status(500).json({
      success: false,
      message: "Không lấy được dữ liệu trận đấu",
      error: error.response?.status || error.message
    });
  }
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, "0.0.0.0", () => {
  console.log(`FFRank API đang chạy tại cổng ${PORT}`);
});
