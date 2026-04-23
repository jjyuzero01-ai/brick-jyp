// Google Sheets Integration Utility
// The user should deploy a Google Apps Script as a web app and provide the URL.

export const saveScoreToGS = async (gasUrl: string, data: { name: string, department: string, studentId: string, time: string }) => {
  try {
    const response = await fetch('/api/scores', {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    return response;
  } catch (error) {
    console.error("Error saving score:", error);
    return null;
  }
};

export const getTopScoresFromGS = async (gasUrl: string) => {
  try {
    const response = await fetch('/api/scores?action=getTopScores');
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? data : [];
  } catch (error) {
    console.warn("Failed to fetch top scores:", error);
    return [];
  }
};
