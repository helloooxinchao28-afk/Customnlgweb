const axios = require("axios");

const BASE_URL = "https://congdong.ff.garena.vn";
const ENDPOINT_FIND = "/league-score-api/player/find-match";
const ENDPOINT_DETAIL = "/league-score-api/match";
const TIME_ZONE = "Asia/Ho_Chi_Minh";

const http = axios.create({
  baseURL: BASE_URL,
  timeout: 25000,
  headers: {
    Accept: "application/json, text/plain, */*",
    "Content-Type": "application/json",
    Origin: BASE_URL,
    Referer: `${BASE_URL}/tinh-diem`,
    "X-Requested-With": "XMLHttpRequest",
    "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
  }
});

// =====================================
// HEADER GAR​ENA
// =====================================

function getHeaders() {
  const cookie = process.env.GARENA_COOKIE;

  if (!cookie || !String(cookie).trim()) {
    throw new Error("Thiếu GARENA_COOKIE trong file .env.");
  }

  return {
    Cookie: String(cookie).trim()
  };
}

// =====================================
// HỖ TRỢ THỜI GIAN
// =====================================

function toUnixSeconds(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  if (typeof value === "number" || /^\d+$/.test(String(value))) {
    const number = Number(value);

    if (!Number.isFinite(number)) return null;

    return Math.floor(
      number > 100000000000 ? number / 1000 : number
    );
  }

  const parsed = new Date(value).getTime();

  return Number.isFinite(parsed)
    ? Math.floor(parsed / 1000)
    : null;
}

function formatVietnamTime(unixSeconds) {
  if (!Number.isFinite(unixSeconds)) return null;

  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(new Date(unixSeconds * 1000));
}

// =====================================
// LẤY ID TRẬN
// =====================================

function getMatchId(match) {
  if (match === null || match === undefined) return null;

  if (typeof match === "string" || typeof match === "number") {
    return String(match);
  }

  const id =
    match.id ??
    match.matchId ??
    match.match_id ??
    match.gameId ??
    match.game_id;

  return id === null || id === undefined
    ? null
    : String(id);
}

// =====================================
// LẤY THỜI GIAN TRẬN
// =====================================

function getMatchUnix(match) {
  if (!match || typeof match !== "object") return null;

  const fields = [
    "startTime",
    "start_time",
    "matchStartTime",
    "match_start_time",
    "gameStartTime",
    "game_start_time"
  ];

  for (const field of fields) {
    const value = match[field];

    if (value === null || value === undefined) continue;

    const timestamp = toUnixSeconds(value);

    if (timestamp !== null) return timestamp;
  }

  return null;
}

// =====================================
// ĐỌC DANH SÁCH TRẬN TỪ RESPONSE
// =====================================

function extractMatches(responseData) {
  const candidates = [
    responseData?.matches,
    responseData?.data?.matches,
    responseData?.data?.data?.matches,
    responseData?.result?.matches,
    responseData?.data,
    responseData?.result
  ];

  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate;
    }
  }

  return null;
}

// =====================================
// LỌC TRẬN TRÙNG VÀ NGOÀI KHUNG GIỜ
// Khoảng thời gian: start <= trận < end
// =====================================

function filterMatches(matches, startUnix, endUnix) {
  if (!Array.isArray(matches)) return [];

  const seen = new Set();
  const result = [];

  for (const match of matches) {
    const id = getMatchId(match);

    if (!id) {
      console.warn("[FFRank] Bỏ qua trận không có ID.");
      continue;
    }

    if (seen.has(id)) {
      console.warn("[FFRank] ID trận trùng:", id);
      continue;
    }

    seen.add(id);

    const timestamp = getMatchUnix(match);

    // Không có timestamp thì giữ lại để tránh loại nhầm.
    if (timestamp === null) {
      console.warn(
        "[FFRank] Không đọc được thời gian trận, tạm giữ:",
        id
      );

      result.push(match);
      continue;
    }

    if (timestamp >= startUnix && timestamp < endUnix) {
      result.push(match);
    } else {
      console.log("[FFRank] Trận ngoài khung giờ:", {
        id,
        matchTimeVN: formatVietnamTime(timestamp)
      });
    }
  }

  return result;
}

// =====================================
// TÌM TRẬN
// =====================================

async function findMatches(accountId, startTime, endTime) {
  const id = String(accountId || "").trim();

  if (!/^[0-9]{5,20}$/.test(id)) {
    throw new Error("Account ID không hợp lệ.");
  }

  if (
    !startTime ||
    !endTime ||
    typeof startTime.valueOf !== "function" ||
    typeof endTime.valueOf !== "function"
  ) {
    throw new Error("Thời gian tìm trận không hợp lệ.");
  }

  const startMilliseconds = Number(startTime.valueOf());
  const endMilliseconds = Number(endTime.valueOf());

  if (
    !Number.isFinite(startMilliseconds) ||
    !Number.isFinite(endMilliseconds)
  ) {
    throw new Error("Không chuyển đổi được thời gian tìm trận.");
  }

  const startUnix = Math.floor(startMilliseconds / 1000);
  const endUnix = Math.floor(endMilliseconds / 1000);

  if (endUnix <= startUnix) {
    throw new Error("Thời gian kết thúc phải sau thời gian bắt đầu.");
  }

  const payload = {
    accountId: id,
    startTime: startUnix,
    endTime: endUnix
  };

  console.log("[FFRank] REQUEST tìm trận:", {
    endpoint: ENDPOINT_FIND,
    accountId: id,
    startUnix,
    endUnix,
    startUTC: new Date(startUnix * 1000).toISOString(),
    endUTC: new Date(endUnix * 1000).toISOString(),
    startVN: formatVietnamTime(startUnix),
    endVN: formatVietnamTime(endUnix)
  });

  let response;

  try {
    response = await http.post(
      ENDPOINT_FIND,
      payload,
      {
        headers: getHeaders()
      }
    );
  } catch (error) {
    const status = error.response?.status;

    console.error("[FFRank] Lỗi request tìm trận:", {
      status: status || null,
      message: error.message,
      response: error.response?.data || null
    });

    if (status === 401 || status === 403) {
      throw new Error("Cookie Garena hết hạn hoặc không hợp lệ.");
    }

    if (status === 422) {
      throw new Error(
        "Garena HTTP 422: dữ liệu gửi lên không được chấp nhận."
      );
    }

    throw new Error(
      `Lỗi Garena khi tìm trận: HTTP ${status || "không xác định"}.`
    );
  }

  const matches = extractMatches(response.data);

  if (!matches) {
    console.error("[FFRank] Không đọc được danh sách trận:", {
      responseKeys:
        response.data && typeof response.data === "object"
          ? Object.keys(response.data)
          : [],
      response: process.env.FFRANK_DEBUG === "1"
        ? response.data
        : undefined
    });

    throw new Error("Không đọc được danh sách trận từ Garena.");
  }

  // Đây là số trận API trả về, trước khi lọc.
  console.log(
    "[FFRank] Garena trả về:",
    matches.length,
    "trận"
  );

  if (process.env.FFRANK_DEBUG === "1") {
    console.log(
      "[FFRank] Dữ liệu thô từ Garena:",
      JSON.stringify(matches, null, 2)
    );
  } else {
    console.log(
      "[FFRank] Danh sách ID thô:",
      matches.map(getMatchId)
    );
  }

  const filtered = filterMatches(
    matches,
    startUnix,
    endUnix
  );

  console.log("[FFRank] Sau khi lọc:", filtered.length, "trận");

  console.log(
    "[FFRank] ID trận sau lọc:",
    filtered.map(getMatchId)
  );

  return filtered;
}

// =====================================
// LẤY CHI TIẾT MỘT TRẬN
// =====================================

async function getOneMatchDetail(matchId) {
  const id = String(matchId || "").trim();

  if (!id) {
    throw new Error("Thiếu matchId.");
  }

  let response;

  try {
    response = await http.post(
      ENDPOINT_DETAIL,
      { matchId: id },
      { headers: getHeaders() }
    );
  } catch (error) {
    const status = error.response?.status;

    console.error("[FFRank] Lỗi lấy chi tiết trận:", {
      matchId: id,
      status: status || null,
      message: error.message
    });

    if (status === 401 || status === 403) {
      throw new Error("Cookie Garena hết hạn hoặc không hợp lệ.");
    }

    throw new Error(
      `Không lấy được chi tiết trận ${id}: HTTP ${status || "không xác định"}.`
    );
  }

  const data = response.data;

  const detail =
    data?.match ??
    data?.matchDetail ??
    data?.data?.match ??
    data?.data?.matchDetail ??
    data?.data ??
    data;

  if (!detail || !Array.isArray(detail.ranks)) {
    throw new Error(
      `Trận ${id} không có dữ liệu ranks hợp lệ.`
    );
  }

  return detail;
}

// =====================================
// LẤY CHI TIẾT TẤT CẢ TRẬN
// =====================================

async function getMatchDetails(matchObjects) {
  if (!Array.isArray(matchObjects) || matchObjects.length === 0) {
    throw new Error("Danh sách trận cần lấy chi tiết đang trống.");
  }

  const results = [];
  const failures = [];

  for (let index = 0; index < matchObjects.length; index++) {
    const match = matchObjects[index];
    const matchId = getMatchId(match);

    if (!matchId) {
      failures.push({
        matchNumber: index + 1,
        matchId: null,
        message: "Không tìm thấy ID trận."
      });

      continue;
    }

    try {
      const detail = await getOneMatchDetail(matchId);

      results.push({
        originalIndex: index,
        matchId,
        detail
      });

      console.log(
        `[FFRank] Chi tiết trận ${index + 1}/${matchObjects.length}: ${matchId}`
      );
    } catch (error) {
      failures.push({
        matchNumber: index + 1,
        matchId,
        message: error.message
      });

      console.error("[FFRank] Lỗi chi tiết trận:", {
        matchId,
        message: error.message
      });
    }
  }

  console.log("[FFRank] Tổng trận cần lấy:", matchObjects.length);
  console.log("[FFRank] Lấy chi tiết thành công:", results.length);
  console.log("[FFRank] Lấy chi tiết thất bại:", failures.length);

  if (failures.length > 0) {
    const error = new Error(
      `Không lấy được chi tiết ${failures.length}/${matchObjects.length} trận.`
    );

    error.failedMatches = failures;
    error.successfulMatches = results.length;

    throw error;
  }

  results.sort((a, b) => a.originalIndex - b.originalIndex);

  return results.map(item => item.detail);
}

// =====================================
// EXPORT
// =====================================

module.exports = {
  findMatches,
  getMatchDetails,
  getMatchId,
  getMatchUnix,
  filterMatches
};