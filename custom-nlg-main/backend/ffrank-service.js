
const moment = require("moment-timezone");
const garenaApi = require("./backend/ffrank-api.js");

const TIME_ZONE = "Asia/Ho_Chi_Minh";

// Lấy tên người chơi đầu tiên có dữ liệu
function getFirstPlayerName(accountNames) {
  if (!Array.isArray(accountNames)) {
    return "";
  }

  return (
    accountNames.find(name => String(name || "").trim()) || ""
  ).toString().trim();
}

// Tổng hợp đội theo dữ liệu FFRank
function aggregateTeams(matchDetails) {
  const teamStats = new Map();

  for (let i = 0; i < matchDetails.length; i++) {
    const match = matchDetails[i];

    if (!Array.isArray(match.ranks)) {
      throw new Error(
        `Trận ${i + 1} không có mảng ranks. Cần kiểm tra JSON Garena.`
      );
    }

    const matchKeys = new Map();

    for (const team of match.ranks) {
      const ids = Array.isArray(team.playerAccountIds)
        ? team.playerAccountIds
            .filter(id => id !== null && id !== undefined)
            .map(String)
        : [];

      let key = null;

      // Tìm đội đã xuất hiện ở trận trước
      for (const [existingKey, stats] of teamStats.entries()) {
        const overlap = ids.filter(id =>
          stats.playerIds.has(id)
        ).length;

        if (overlap >= 2) {
          key = existingKey;
          break;
        }
      }

      if (!key) {
        key = ids.slice().sort().join(",");

        if (!key) {
          throw new Error(
            `Trận ${i + 1} có đội không có playerAccountIds.`
          );
        }
      }

      if (!teamStats.has(key)) {
        teamStats.set(key, {
          playerIds: new Set(),
          teamName: "",
          totalScore: 0,
          totalKills: 0,
          totalBooyahs: 0,
          BooyahsGame: [],
          accountNames: []
        });
      }

      const stats = teamStats.get(key);

      ids.forEach(id => stats.playerIds.add(id));

      // Cập nhật tên đội chính thức nếu Garena có trả về
      if (team.teamName && String(team.teamName).trim()) {
        stats.teamName = String(team.teamName).trim();
      }

      // Lưu tên tài khoản người chơi
      if (Array.isArray(team.accountNames)) {
        team.accountNames.forEach(name => {
          const cleanName = String(name || "").trim();

          if (
            cleanName &&
            !stats.accountNames.includes(cleanName)
          ) {
            stats.accountNames.push(cleanName);
          }
        });
      }

      matchKeys.set(team, key);
    }

    // Cộng điểm từng trận
    for (const team of match.ranks) {
      const key = matchKeys.get(team);
      const stats = teamStats.get(key);

      stats.totalScore += Number(team.score) || 0;
      stats.totalKills += Number(team.kill) || 0;
      stats.totalBooyahs += Number(team.booyah) || 0;

      if (Number(team.booyah) > 0) {
        stats.BooyahsGame.push(i + 1);
      }
    }
  }

  // Tạo danh sách đội
  const teams = Array.from(teamStats.entries()).map(
    ([teamKey, stats]) => {
      const firstPlayer = getFirstPlayerName(
        stats.accountNames
      );

      // Ưu tiên tên đội Garena.
      // Nếu không có, dùng tên người chơi đầu tiên làm tên đại diện.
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

  // Xếp hạng theo điểm, Booyah và Kill
  teams.sort((a, b) =>
    b.totalScore - a.totalScore ||
    b.totalBooyahs - a.totalBooyahs ||
    b.totalKills - a.totalKills
  );

  teams.forEach((team, index) => {
    team.Top = index + 1;
  });

  return teams;
}

async function calculateFFRank({
  accountId,
  start,
  end,
  removeMatches = []
}) {
  if (!/^\d{5,20}$/.test(String(accountId || ""))) {
    throw new Error("ID game không hợp lệ.");
  }

  const startTime = moment.tz(
    start,
    "YYYY-MM-DD HH:mm",
    true,
    TIME_ZONE
  );

  const endTime = moment.tz(
    end,
    "YYYY-MM-DD HH:mm",
    true,
    TIME_ZONE
  );

  if (!startTime.isValid() || !endTime.isValid()) {
    throw new Error(
      "Ngày giờ không hợp lệ. Dùng YYYY-MM-DD HH:mm."
    );
  }

  if (!endTime.isAfter(startTime)) {
    throw new Error(
      "Thời gian kết thúc phải sau thời gian bắt đầu."
    );
  }

  const matches = await garenaApi.findMatches(
    String(accountId),
    startTime,
    endTime
  );

  if (!Array.isArray(matches) || !matches.length) {
    throw new Error(
      "Không tìm thấy trận đấu trong khoảng thời gian này."
    );
  }

  let matchDetails = await garenaApi.getMatchDetails(matches);

  if (!Array.isArray(matchDetails)) {
    throw new Error("Dữ liệu chi tiết trận đấu không hợp lệ.");
  }

  // Xóa trận theo số thứ tự, bắt đầu từ 1
  const remove = [...new Set(
    (Array.isArray(removeMatches) ? removeMatches : [])
      .map(Number)
      .filter(n => Number.isInteger(n) && n >= 1)
  )].sort((a, b) => b - a);

  for (const index of remove) {
    if (index <= matchDetails.length) {
      matchDetails.splice(index - 1, 1);
    }
  }

  if (!matchDetails.length) {
    throw new Error("Không còn trận hợp lệ để tính điểm.");
  }

  const teams = aggregateTeams(matchDetails);

  return {
    success: true,
    source: "FFRank",
    accountId: String(accountId),
    start: startTime.format("YYYY-MM-DD HH:mm"),
    end: endTime.format("YYYY-MM-DD HH:mm"),
    matchCount: matchDetails.length,
    teams
  };
}

module.exports = {
  calculateFFRank,
  aggregateTeams
};
