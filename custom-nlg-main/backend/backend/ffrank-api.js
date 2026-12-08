
const axios = require("axios");

const BASE_URL = "https://congdong.ff.garena.vn";

const http = axios.create({
  baseURL: BASE_URL,
  timeout: 20000,
  headers: {
    accept: "application/json, text/plain, */*",
    "content-type": "application/json",
    origin: BASE_URL,
    referer: `${BASE_URL}/tinh-diem`,
    "user-agent": "Mozilla/5.0"
  }
});

// Lấy Cookie từ biến môi trường phía máy chủ
function getHeaders() {
  const cookie = process.env.GARENA_COOKIE;

  if (!cookie || !cookie.trim()) {
    throw new Error("Chưa cấu hình GARENA_COOKIE.");
  }

  return {
    accept: "application/json, text/plain, */*",
    "content-type": "application/json",
    origin: BASE_URL,
    referer: `${BASE_URL}/tinh-diem`,
    "user-agent": "Mozilla/5.0",
    cookie: cookie.trim()
  };
}

// Chuẩn hóa lỗi API
function handleError(error, action) {
  const status = error.response?.status;

  if (status === 401 || status === 403) {
    throw new Error(
      `Garena từ chối xác thực khi ${action} (HTTP ${status}). Hãy kiểm tra Cookie và quyền truy cập.`
    );
  }

  if (status === 429) {
    throw new Error("Garena giới hạn số lần yêu cầu (HTTP 429).");
  }

  if (status) {
    throw new Error(
      `Lỗi Garena khi ${action}: HTTP ${status}.`
    );
  }

  throw new Error(
    `Không thể kết nối Garena khi ${action}: ${error.message}`
  );
}

// Tìm danh sách trận đấu
async function findMatches(accountId, start, end) {
  if (!accountId) {
    throw new Error("Thiếu accountId.");
  }

  if (
    typeof start?.unix !== "function" ||
    typeof end?.unix !== "function"
  ) {
    throw new TypeError(
      "start và end phải là đối tượng Moment."
    );
  }

  const startTime = start.unix();
  const endTime = end.unix();

  if (endTime <= startTime) {
    throw new Error("Thời gian kết thúc phải sau thời gian bắt đầu.");
  }

  try {
    const response = await http.post(
      "/league-score-api/player/find-match",
      {
        accountId: String(accountId),
        startTime,
        endTime
      },
      {
        headers: getHeaders()
      }
    );

    const matches =
      response.data?.matches ??
      response.data?.data?.matches;

    if (!Array.isArray(matches)) {
      throw new Error(
        "Phản hồi Garena không có danh sách matches hợp lệ."
      );
    }

    return matches;
  } catch (error) {
    if (error.message?.includes("GARENA_COOKIE")) {
      throw error;
    }

    handleError(error, "tìm trận đấu");
  }
}

// Lấy chi tiết từng trận
async function getMatchDetails(matchObjects) {
  if (!Array.isArray(matchObjects)) {
    throw new TypeError("matchObjects phải là một mảng.");
  }

  const headers = getHeaders();

  const results = await Promise.all(
    matchObjects.map(async (item) => {
      const matchId = item?.id ?? item?.matchId;

      if (!matchId) {
        return null;
      }

      try {
        const response = await http.post(
          "/league-score-api/match",
          { matchId },
          { headers }
        );

        const data = response.data;

        const detail =
          data?.match ??
          data?.matchDetail ??
          data?.data?.match ??
          data?.data?.matchDetail ??
          null;

        return detail;
      } catch (error) {
        const status = error.response?.status;

        if (status === 401 || status === 403) {
          throw new Error(
            `Garena từ chối xác thực khi lấy chi tiết trận ${matchId} (HTTP ${status}).`
          );
        }

        console.error(
          `[FFRank] Lỗi trận ${matchId}:`,
          error.message
        );

        return null;
      }
    })
  );

  return results.filter(Boolean);
}

module.exports = {
  findMatches,
  getMatchDetails
};
