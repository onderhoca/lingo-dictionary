// LINGO Gemini AI helper. API key stays on the server in Vercel Environment Variables.
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

function normalize(value) {
  return String(value || "").normalize("NFC").trim().replace(/\s+/g, " ");
}

function extractJson(text) {
  const cleaned = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("Gemini geçerli JSON döndürmedi.");
  return JSON.parse(cleaned.slice(start, end + 1));
}

module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "GEMINI_API_KEY Vercel ortam değişkeninde tanımlı değil." });

  const query = normalize(req.body && req.body.query);
  const mode = req.body && req.body.mode === "family" ? "family" : "lookup";
  if (!query || query.length > 80) return res.status(400).json({ error: "Geçerli bir arama kelimesi gerekli." });

  const commonRules = `You are the English-Turkish dictionary assistant for LINGO, an educational dictionary for Turkish learners. Return ONLY valid JSON, no markdown. Never invent a phrasal verb. Include only established, natural English expressions. Keep example sentences at CEFR B2 or below, preferably 8-18 words. Provide accurate natural Turkish translations. Do not claim that a phrase is a phrasal verb if it is merely a verb plus a prepositional phrase. If uncertain, omit it.`;
  const prompt = mode === "family"
    ? `${commonRules}\nThe user searched for the single base verb: ${JSON.stringify(query)}. Find established phrasal verbs and common verb-particle/prepositional constructions built from this exact base verb. Return JSON: {"relatedPhrasals":[{"word":"...","meanings":["..."],"partOfSpeech":"Phrasal Verb"}]}. Include up to 25 strong, distinct entries. Do not include unrelated phrases or duplicates. Meanings must be in Turkish.`
    : `${commonRules}\nCreate a dictionary entry for this exact search: ${JSON.stringify(query)}. Detect whether it is English-to-Turkish or Turkish-to-English. For an English phrasal verb, explain its established meanings and grammar accurately. Return JSON with this exact shape: {"found":true,"word":"English headword or phrase","direction":"en-tr or tr-en","partOfSpeech":"...","meanings":["Turkish meaning 1","Turkish meaning 2"],"examples":[["English example sentence","(Turkish translation)"],["...","(...)"],["...","(...)"],["...","(...)"]],"collocations":["English collocation — Turkish meaning"],"relatedPhrasals":[]}. Give four B2-or-lower example sentences for an English headword or phrase. For Turkish queries, word must be the best English equivalent and pronunciation target. If the query is ambiguous, include the most common meanings only. If no reliable dictionary entry exists, return {"found":false,"relatedPhrasals":[]}.`;

  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, responseMimeType: "application/json" }
      })
    });
    const payload = await response.json();
    if (!response.ok) {
      const detail = payload && payload.error && payload.error.message;
      return res.status(502).json({ error: detail || "Gemini API isteği başarısız oldu." });
    }
    const text = payload && payload.candidates && payload.candidates[0] && payload.candidates[0].content && payload.candidates[0].content.parts && payload.candidates[0].content.parts[0] && payload.candidates[0].content.parts[0].text;
    const result = extractJson(text);

    if (mode === "family") {
      const seen = new Set();
      const relatedPhrasals = (Array.isArray(result.relatedPhrasals) ? result.relatedPhrasals : [])
        .filter(item => item && typeof item.word === "string" && item.word.toLowerCase().startsWith(query.toLowerCase() + " "))
        .filter(item => { const key = item.word.toLowerCase(); if (seen.has(key)) return false; seen.add(key); return true; })
        .slice(0, 25)
        .map(item => ({ word: item.word, meanings: Array.isArray(item.meanings) ? item.meanings.slice(0, 5) : [] }));
      return res.status(200).json({ relatedPhrasals, generatedByAI: true });
    }

    if (!result || result.found !== true || !Array.isArray(result.meanings) || !result.meanings.length) {
      return res.status(200).json({ found: false, relatedPhrasals: [], generatedByAI: true });
    }
    return res.status(200).json({
      found: true,
      word: String(result.word || query).slice(0, 100),
      direction: result.direction === "tr-en" ? "tr-en" : "en-tr",
      partOfSpeech: String(result.partOfSpeech || "").slice(0, 80),
      meanings: result.meanings.filter(x => typeof x === "string").slice(0, 8),
      examples: (Array.isArray(result.examples) ? result.examples : []).filter(x => Array.isArray(x) && typeof x[0] === "string" && typeof x[1] === "string").slice(0, 4),
      collocations: (Array.isArray(result.collocations) ? result.collocations : []).filter(x => typeof x === "string").slice(0, 8),
      relatedPhrasals: [],
      generatedByAI: true
    });
  } catch (error) {
    console.error("LINGO Gemini error:", error);
    return res.status(502).json({ error: "Gemini yanıtı işlenemedi. Lütfen tekrar deneyin." });
  }
};
