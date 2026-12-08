
const moment = require("moment-timezone");
const ffrankApi = require("./backend/ffrank-api");

const TIME_ZONE = "Asia/Ho_Chi_Minh";

function aggregateTeams(matchDetails, removeMatches = []) {
  const removed = new Set(
    removeMatches.map(Number).filter(n => Number.isInteger(n) && n > 0)
  );

  const matches = matchDetails.filter((_, index) => !removed.has(index + 1));
  const teamStats = new Map();

  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    if (!Array.isArray(match?.ranks)) continue;

    const matchTeams = new Map();

    for (const item of match.ranks) {
      const ids = (item.playerAccountIds || []).map(String);
      let key = null;

      for (const [teamKey, stats] of teamStats) {
        const overlap = ids.filter(id => stats.playerIds.has(id)).length;
        if (overlap >= 2) {
          key = teamKey;
          break;
        }
      }

      if (!key) key = ids.slice().sort().join(",") || `team_${i}_${teamStats.size}`;

      if (!teamStats.has(key)) {
        teamStats.set(key, {
          playerIds: new Set(),
          displayName: item.accountNames?.[0] || "Không tên",
          totalScore: 0,
          totalKills: 0,
          totalBooyahs: 0,
          BooyahsGame: []
        });
      }

      const stats = teamStats.get(key);
      ids.forEach(id => stats.playerIds.add(id));
      matchTeams.set(item, key);
    }

    for (const item of match.ranks) {
      const stats = teamStats.get(matchTeams.get(item));
      if (!stats) continue;

      stats.totalScore += Number(item.score) || 0;
      stats.totalKills += Number(item.kill) || 0;
      stats.totalBooyahs += Number(item.booyah) || 0;

      if (Number(item.booyah) > 0) {
        stats.BooyahsGame.push(i + 1);
      }
    }
  }

  const teams = [...teamStats.entries()].map(([teamKey, stats]) => ({
    teamKey,
    displayName: stats.displayName,
    playerIds: [...stats.playerIds],
    totalScore: stats.totalScore,
    totalKills: stats.totalKills,
    totalBooyahs: stats.totalBooyahs,
    BooyahsGame: stats.BooyahsGame
  }));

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

async function getLeaderboard({ accountId, start, end, removeMatches = [] }) {
  if (!/^\d{5,20}$/.test(String(accountId || ""))) {
    throw new Error("UID không hợp lệ.");
  }

  const startTime = moment.tz(start, "YYYY-MM-DD HH:mm", true, TIME_ZONE);
  const endTime = moment.tz(end, "YYYY-MM-DD HH:mm", true, TIME_ZONE);

  if (!startTime.isValid() || !endTime.isValid()) {
    throw new Error("Ngày giờ không hợp lệ.");
  }

  if (!startTime.isBefore(endTime)) {
    throw new Error("Giờ bắt đầu phải nhỏ hơn giờ kết thúc.");
  }

  const matches = await ffrankApi.findMatches(
    String(accountId),
    startTime.valueOf(),
    endTime.valueOf()
  );

  if (!Array.isArray(matches) || matches.length === 0) {
    return {
      success: true,
      totalMatches: 0,
      teams: []
    };
  }

  const details = await ffrankApi.getMatchDetails(matches);

  if (!Array.isArray(details)) {
    throw new Error("API không trả về danh sách chi tiết trận.");
  }

  const teams = aggregateTeams(details, removeMatches);

  return {
    success: true,
    accountId: String(accountId),
    start: startTime.format("YYYY-MM-DD HH:mm"),
    end: endTime.format("YYYY-MM-DD HH:mm"),
    totalMatches: details.length,
    teams
  };
}

module.exports = { getLeaderboard, aggregateTeams };
