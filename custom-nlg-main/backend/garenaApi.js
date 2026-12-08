const axios = require("axios");

const BASE_URL = "https://congdong.ff.garena.vn";

async function findMatches(accountId, startTime, endTime) {
  const response = await axios.post(
      `${BASE_URL}/league-score-api/player/find-match`,
          {
                accountId,
                      startTime,
                            endTime
                                },
                                    {
                                          headers: {
                                                  "Content-Type": "application/json"
                                                        },
                                                              timeout: 15000
                                                                  }
                                                                    );

                                                                      return response.data?.matches ?? [];
                                                                      }

                                                                      async function getMatchDetails(matchId) {
                                                                        const response = await axios.post(
                                                                            `${BASE_URL}/league-score-api/match`,
                                                                                { matchId },
                                                                                    {
                                                                                          headers: {
                                                                                                  "Content-Type": "application/json"
                                                                                                        },
                                                                                                              timeout: 15000
                                                                                                                  }
                                                                                                                    );

                                                                                                                      return response.data?.match
                                                                                                                          ?? response.data?.matchDetail
                                                                                                                              ?? response.data?.data?.match
                                                                                                                                  ?? null;
                                                                                                                                  }

                                                                                                                                  module.exports = { findMatches, getMatchDetails };