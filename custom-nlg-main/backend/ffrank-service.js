const moment = require("moment-timezone");
const garenaApi = require("./ffrank-api.js");

const TIME_ZONE = "Asia/Ho_Chi_Minh";

// =====================================
// HỖ TRỢ DỮ LIỆU ĐỘI
// =====================================

function getFirstPlayerName(accountNames) {
  if (!Array.isArray(accountNames)) return "";

  return String(
    accountNames.find(name => String(name || "").trim()) || ""
  ).trim();
}

function getTeamPlayerIds(team) {
  if (!Array.isArray(team?.playerAccountIds)) return [];

  return [
    ...new Set(
      team.playerAccountIds
        .filter(id => id !== null && id !== undefined)
        .map(id => String(id).trim())
        .filter(Boolean)
    )
  ];
}

function createTeamKey(ids, teamStats, usedKeysThisMatch) {
  const baseKey = ids.slice().sort().join(",");

  if (!baseKey) {
    throw new Error("Không thể tạo mã đội vì thiếu playerAccountIds.");
  }

  let key = baseKey;
  let suffix = 1;

  while (teamStats.has(key) || usedKeysThisMatch.has(key)) {
    key = `${baseKey}#${suffix++}`;
  }

  return key;
}

function findExistingTeam(ids, teamStats, usedKeysThisMatch) {
  let bestKey = null;
  let bestOverlap = 1;

  for (const [existingKey, stats] of teamStats.entries()) {
    if (usedKeysThisMatch.has(existingKey)) continue;

    const overlap = ids.filter(id => stats.playerIds.has(id)).length;

    if (overlap >= 2 && overlap > bestOverlap) {
      bestOverlap = overlap;
      bestKey = existingKey;
    }
  }

  return bestKey;
}

// =====================================
// TỔNG HỢP ĐIỂM
// GIỮ NGUYÊN CÔNG THỨC DỮ LIỆU GAR​ENA
// =====================================

function aggregateTeamsFull(
  matchDetails,
  mode = "normal",
  cprThreshold = null
) {
  if (!Array.isArray(matchDetails) || matchDetails.length === 0) {
    throw new Error("Không có dữ liệu trận đấu để tổng hợp.");
  }

  const teamStats = new Map();
  const threshold = Number(cprThreshold) || 41;

  let champion = null;
  let finalMatchCount = matchDetails.length;

  for (let i = 0; i < matchDetails.length; i++) {
    const match = matchDetails[i];
    const matchNumber = i + 1;

    if (!Array.isArray(match?.ranks)) {
      throw new Error(`Trận ${matchNumber} không có mảng ranks.`);
    }

    const matchKeys = new Map();
    const usedKeysThisMatch = new Set();

    // Xác định danh tính đội.
    for (const team of match.ranks) {
      const ids = getTeamPlayerIds(team);

      if (!ids.length) {
        throw new Error(
          `Trận ${matchNumber} có đội thiếu playerAccountIds.`
        );
      }

      let key = findExistingTeam(
        ids,
        teamStats,
        usedKeysThisMatch
      );

      if (!key) {
        key = createTeamKey(
          ids,
          teamStats,
          usedKeysThisMatch
        );
      }

      usedKeysThisMatch.add(key);

      if (!teamStats.has(key)) {
        teamStats.set(key, {
          playerIds: new Set(),
          teamName: "",
          totalScore: 0,
          totalKills: 0,
          totalBooyahs: 0,
          BooyahsGame: [],
          accountNames: [],
          isEligible: false
        });
      }

      const stats = teamStats.get(key);

      ids.forEach(id => stats.playerIds.add(id));

      if (team.teamName && String(team.teamName).trim()) {
        stats.teamName = String(team.teamName).trim();
      }

      if (Array.isArray(team.accountNames)) {
        for (const name of team.accountNames) {
          const cleanName = String(name || "").trim();

          if (cleanName && !stats.accountNames.includes(cleanName)) {
            stats.accountNames.push(cleanName);
          }
        }
      }

      matchKeys.set(team, key);
    }

    // Kiểm tra CPR trước khi cộng điểm trận hiện tại.
    if (mode === "cpr") {
      const booyahTeam = match.ranks.find(
        team => Number(team.booyah) > 0
      );

      if (booyahTeam) {
        const booyahKey = matchKeys.get(booyahTeam);
        const booyahStats = teamStats.get(booyahKey);

        if (booyahStats && booyahStats.isEligible) {
          champion = {
            teamKey: booyahKey,
            matchWon: matchNumber
          };

          finalMatchCount = matchNumber;
        }
      }
    }

    // Cộng điểm trận.
    for (const team of match.ranks) {
      const key = matchKeys.get(team);
      const stats = teamStats.get(key);

      if (!stats) continue;

      stats.totalScore += Number(team.score) || 0;
      stats.totalKills += Number(team.kill) || 0;
      stats.totalBooyahs += Number(team.booyah) || 0;

      if (Number(team.booyah) > 0) {
        stats.BooyahsGame.push(matchNumber);
      }

      if (
        mode === "cpr" &&
        !stats.isEligible &&
        stats.totalScore >= threshold
      ) {
        stats.isEligible = true;
      }
    }

    if (champion) break;
  }

  // Chuyển thành danh sách BXH.
  const teams = Array.from(teamStats.entries()).map(
    ([teamKey, stats]) => {
      const firstPlayer = getFirstPlayerName(stats.accountNames);

      const displayName =
        stats.teamName ||
        (firstPlayer
          ? `ĐỘI - ${firstPlayer}`
          : "ĐỘI CHƯA CÓ TÊN");

      return {
        teamKey,
        displayName,
        teamName: stats.teamName || "",
        accountNames: stats.accountNames,
        playerIds: Array.from(stats.playerIds),
        totalScore: stats.totalScore,
        totalKills: stats.totalKills,
        totalBooyahs: stats.totalBooyahs,
        BooyahsGame: stats.BooyahsGame
      };
    }
  );

  // Xếp hạng.
  teams.sort((a, b) => {
    if (mode === "cpr" && champion) {
      if (a.teamKey === champion.teamKey) return -1;
      if (b.teamKey === champion.teamKey) return 1;
    }

    return (
      b.totalScore - a.totalScore ||
      b.totalBooyahs - a.totalBooyahs ||
      b.totalKills - a.totalKills
    );
  });

  teams.forEach((team, index) => {
    team.Top = index + 1;
  });

  return {
    teams,
    champion,
    finalMatchCount
  };
}

// =====================================
// HÀM TỔNG HỢP ĐỘI
// =====================================

function aggregateTeams(matchDetails, mode = "normal", cprThreshold = null) {
  return aggregateTeamsFull(
    matchDetails,
    mode,
    cprThreshold
  ).teams;
}

// =====================================
// THỐNG KÊ NGƯỜI CHƠI
// =====================================

function getPlayerSet(detail) {
  const set = new Set();

  for (const team of detail?.ranks || []) {
    for (const id of getTeamPlayerIds(team)) {
      set.add(id);
    }
  }

  return set;
}

// =====================================
// LỌC CÙNG PHÒNG - TÙY CHỌN
// =====================================

function overlapRatio(a, b) {
  if (!a.size || !b.size) return 0;

  let common = 0;

  for (const id of a) {
    if (b.has(id)) common++;
  }

  return common / Math.min(a.size, b.size);
}

function keepSameRoom(details, minRatio = 0.5) {
  if (!Array.isArray(details) || !details.length) {
    return {
      kept: [],
      droppedNumbers: []
    };
  }

  const sets = details.map(getPlayerSet);
  const parent = details.map((_, index) => index);

  function find(index) {
    if (parent[index] !== index) {
      parent[index] = find(parent[index]);
    }

    return parent[index];
  }

  function union(a, b) {
    const rootA = find(a);
    const rootB = find(b);

    if (rootA !== rootB) {
      parent[rootA] = rootB;
    }
  }

  for (let i = 0; i < details.length; i++) {
    for (let j = i + 1; j < details.length; j++) {
      if (overlapRatio(sets[i], sets[j]) >= minRatio) {
        union(i, j);
      }
    }
  }

  const groups = new Map();

  details.forEach((_, index) => {
    const root = find(index);

    if (!groups.has(root)) {
      groups.set(root, []);
    }

    groups.get(root).push(index);
  });

  let best = null;

  for (const indexes of groups.values()) {
    const last = Math.max(...indexes);

    if (
      !best ||
      indexes.length > best.indexes.length ||
      (
        indexes.length === best.indexes.length &&
        last > best.last
      )
    ) {
      best = { indexes, last };
    }
  }

  const keepSet = new Set(best.indexes);

  return {
    kept: details.filter((_, index) => keepSet.has(index)),

    droppedNumbers: details
      .map((_, index) => index + 1)
      .filter(number => !keepSet.has(number - 1))
  };
}

// =====================================
// XÁC ĐỊNH KHOẢNG THỜI GIAN
// =====================================

function parseTime(value, fieldName) {
  const result = moment.tz(
    value,
    "YYYY-MM-DD HH:mm",
    true,
    TIME_ZONE
  );

  if (!result.isValid()) {
    throw new Error(
      `${fieldName} không hợp lệ. Dùng YYYY-MM-DD HH:mm.`
    );
  }

  return result;
}

// =====================================
// CHUẨN HÓA DANH SÁCH BỎ QUA TRẬN
// =====================================

function normalizeRemoveMatches(value) {
  if (value === undefined || value === null || value === "") {
    return [];
  }

  let numbers;

  if (Array.isArray(value)) {
    numbers = value.map(Number);
  } else {
    const count = Number(value);

    if (!Number.isInteger(count) || count < 0 || count > 100) {
      throw new Error("Số trận bỏ qua không hợp lệ.");
    }

    numbers = Array.from(
      { length: count },
      (_, index) => index + 1
    );
  }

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

// =====================================
// HÀM CHÍNH
// =====================================

async function calculateFFRank({
  accountId,
  slot = null,
  date = null,
  start,
  end,
  removeMatches = [],
  cpr = null,
  allowEarly = true,
  sameRoomOnly = false
}) {
  const id = String(accountId || "").trim();

  if (!/^[0-9]{5,20}$/.test(id)) {
    throw new Error("ID game không hợp lệ.");
  }

  if (!start || !end) {
    throw new Error("Thiếu thời gian bắt đầu hoặc kết thúc.");
  }

  const startTime = parseTime(start, "Thời gian bắt đầu");
  const endTime = parseTime(end, "Thời gian kết thúc");

  if (!endTime.isAfter(startTime)) {
    throw new Error(
      "Thời gian kết thúc phải sau thời gian bắt đầu."
    );
  }

  if (
    !allowEarly &&
    moment.tz(TIME_ZONE).isBefore(endTime)
  ) {
    throw new Error(
      `Khung giờ chưa kết thúc (đến ${endTime.format("HH:mm DD/MM")}).`
    );
  }

  const startUnix = Math.floor(startTime.valueOf() / 1000);
  const endUnix = Math.floor(endTime.valueOf() / 1000);

  console.log("[FFRank] Bắt đầu tính điểm:", {
    accountId: id,
    date,
    slot,
    startVN: startTime.format("YYYY-MM-DD HH:mm:ss"),
    endVN: endTime.format("YYYY-MM-DD HH:mm:ss"),
    startUnix,
    endUnix,
    sameRoomOnly: sameRoomOnly === true
  });

  // =====================================
  // TÌM TRẬN
  // =====================================

  let matches = await garenaApi.findMatches(
    id,
    startTime,
    endTime
  );

  if (!Array.isArray(matches) || matches.length === 0) {
    throw new Error(
      "Không tìm thấy trận đấu trong khoảng thời gian này."
    );
  }

  // Sắp xếp theo thời gian bắt đầu.
  matches = matches.slice().sort((a, b) => {
    const timeA = garenaApi.getMatchUnix(a);
    const timeB = garenaApi.getMatchUnix(b);

    if (timeA === null && timeB === null) return 0;
    if (timeA === null) return 1;
    if (timeB === null) return -1;

    return timeA - timeB;
  });

  const foundMatchCount = matches.length;

  console.log("[FFRank] Số trận tìm được:", foundMatchCount);

  console.log(
    "[FFRank] ID trận tìm được:",
    matches.map(garenaApi.getMatchId)
  );

  // =====================================
  // BỎ QUA TRẬN ĐƯỢC CHỌN
  // =====================================

  const removeList = normalizeRemoveMatches(removeMatches);
  const removeSet = new Set(removeList);

  if (removeSet.size > 0) {
    console.log("[FFRank] Bỏ qua các trận:", removeList);

    matches = matches.filter(
      (_, index) => !removeSet.has(index + 1)
    );
  }

  if (matches.length === 0) {
    throw new Error("Không còn trận hợp lệ để tính điểm.");
  }

  console.log(
    "[FFRank] Số trận sau khi bỏ qua:",
    matches.length
  );

  // =====================================
  // LẤY CHI TIẾT TRẬN
  // =====================================

  let matchDetails;

  try {
    matchDetails = await garenaApi.getMatchDetails(matches);
  } catch (error) {
    console.error("[FFRank] Lỗi lấy chi tiết trận:", error.message);

    if (error.failedMatches) {
      console.error(
        "[FFRank] Danh sách trận lỗi:",
        error.failedMatches
      );
    }

    throw error;
  }

  if (
    !Array.isArray(matchDetails) ||
    matchDetails.length !== matches.length
  ) {
    throw new Error(
      `Số trận chi tiết không khớp: ` +
      `${matchDetails?.length || 0}/${matches.length}.`
    );
  }

  // Kiểm tra dữ liệu trận.
  matchDetails.forEach((detail, index) => {
    if (!Array.isArray(detail?.ranks)) {
      throw new Error(
        `Trận ${index + 1} không có dữ liệu đội hợp lệ.`
      );
    }

    console.log(
      `[FFRank] Kiểm tra trận ${index + 1}:`,
      {
        matchId: garenaApi.getMatchId(matches[index]),
        teamCount: detail.ranks.length,
        playerCount: getPlayerSet(detail).size
      }
    );
  });

  // =====================================
  // TÓM TẮT TRẬN
  // =====================================

  const matchSummaries = matchDetails.map((detail, index) => {
    const timestamp = garenaApi.getMatchUnix(matches[index]);

    return {
      no: index + 1,
      matchId: garenaApi.getMatchId(matches[index]),
      matchTime: timestamp
        ? moment.unix(timestamp).tz(TIME_ZONE).format("YYYY-MM-DD HH:mm:ss")
        : null,
      teams: detail.ranks.length,
      players: getPlayerSet(detail).size
    };
  });

  // =====================================
  // GIỮ TẤT CẢ TRẬN MẶC ĐỊNH
  // =====================================

  let usedDetails = matchDetails;
  let droppedMatches = [];

  if (sameRoomOnly === true && matchDetails.length > 1) {
    const room = keepSameRoom(matchDetails);

    usedDetails = room.kept;
    droppedMatches = room.droppedNumbers;

    console.log("[FFRank] Kết quả lọc cùng phòng:", {
      before: matchDetails.length,
      after: usedDetails.length,
      droppedMatches
    });
  }

  if (usedDetails.length === 0) {
    throw new Error("Không còn trận hợp lệ để tổng hợp.");
  }

  // =====================================
  // TÍNH ĐIỂM
  // =====================================

  const cprThreshold = Number(cpr) > 0
    ? Number(cpr)
    : null;

  const mode = cprThreshold ? "cpr" : "normal";

  const {
    teams,
    champion,
    finalMatchCount
  } = aggregateTeamsFull(
    usedDetails,
    mode,
    cprThreshold
  );

  const championTeam = champion
    ? teams.find(team => team.teamKey === champion.teamKey) || null
    : null;

  // =====================================
  // KẾT QUẢ
  // =====================================

  const result = {
    success: true,
    source: "FFRank",

    accountId: id,

    slot,
    date,

    start: startTime.format("YYYY-MM-DD HH:mm"),
    end: endTime.format("YYYY-MM-DD HH:mm"),

    mode,
    cprThreshold,

    // Số trận Garena trả về sau bước lọc thời gian.
    foundMatchCount,

    // Số trận thực tế dùng để tính điểm.
    matchCount: finalMatchCount,

    // Số trận đã lấy chi tiết trước khi lọc cùng phòng.
    detailMatchCount: matchDetails.length,

    teamCount: teams.length,

    droppedMatches,
    matchSummaries,

    champion: championTeam
      ? {
          teamKey: championTeam.teamKey,
          displayName: championTeam.displayName,
          matchWon: champion.matchWon
        }
      : null,

    teams
  };

  console.log("[FFRank] Hoàn tất:", {
    foundMatchCount: result.foundMatchCount,
    detailMatchCount: result.detailMatchCount,
    matchCount: result.matchCount,
    teamCount: result.teamCount
  });

  return result;
}

// =====================================
// EXPORT MODULE
// =====================================

module.exports = {
  calculateFFRank,
  aggregateTeams,
  aggregateTeamsFull,
  getPlayerSet,
  keepSameRoom
};