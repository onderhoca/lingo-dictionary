
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

function normalize(value) {
  return String(value || "").normalize("NFC").trim().replace(/\s+/g, " ");
}

function extractJSON(text) {
  return JSON.parse(
    String(text || "").trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
  );
}

module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: "Gemini API key is missing." });
  }

  const query = normalize(req.body?.query);
  if (!query || query.length > 80) {
    return res.status(400).json({ error: "Invalid search term." });
  }

  const prompt = `You are LINGO, an accurate English-Turkish dictionary for YDS and YÖKDİL.

Look up "${query}". Detect Turkish or English automatically.
Turkish input: direction "tr-en", word is the English equivalent.
English input: direction "en-tr", word is the English headword.

Return valid JSON only:
{
 "found": true,
 "word": "English headword",
 "direction": "en-tr",
 "partOfSpeech": "Noun",
 "meanings": ["Turkish meaning"],
 "examples": [
  ["English sentence", "(Turkish translation)"],
  ["English sentence", "(Turkish translation)"]
 ],
 "collocations": [
  "English collocation — Turkish meaning",
  "English collocation — Turkish meaning",
  "English collocation — Turkish meaning"
 ]
}

Rules:
- Exactly two natural English examples.
- Accurate Turkish translation for each.
- Examples must be CEFR B2 or below.
- Provide exactly three genuine collocations.
- Never invent words, meanings or expressions.
- If no reliable entry exists, return {"found":false}.
`;

  try {
    const response = await fetch(
      \`https://generativelanguage.googleapis.com/v1beta/models/\${MODEL}:generateContent?key=\${encodeURIComponent(apiKey)}\`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            role: "user",
            parts: [{ text: prompt }]
          }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json"
          }
        })
      }
    );

    const payload = await response.json();

    if (!response.ok) {
      return res.status(502).json({
        error: payload?.error?.message || "Gemini request failed."
      });
    }

    const text = payload?.candidates?.[0]?.content?.parts
      ?.map(p => p.text || "").join("");

    const result = extractJSON(text);

    if (
      result.found !== true ||
      !Array.isArray(result.meanings) ||
      !result.meanings.length
    ) {
      return res.status(200).json({
        found: false,
        generatedByAI: true
      });
    }

    const examples = (Array.isArray(result.examples) ? result.examples : [])
      .filter(x =>
        Array.isArray(x) &&
        typeof x[0] === "string" &&
        typeof x[1] === "string" &&
        x[0].trim() && x[1].trim()
      ).slice(0, 2);

    const collocations = (Array.isArray(result.collocations) ? result.collocations : [])
      .filter(x => typeof x === "string" && x.trim())
      .slice(0, 3);

    return res.status(200).json({
      found: true,
      word: String(result.word || query),
      direction: result.direction === "tr-en" ? "tr-en" : "en-tr",
      partOfSpeech: String(result.partOfSpeech || ""),
      meanings: result.meanings.filter(x =>
        typeof x === "string" && x.trim()
      ),
      examples,
      collocations,
      relatedPhrasals: [],
      generatedByAI: true
    });

  } catch (error) {
    console.error("LINGO Gemini error:", error);
    return res.status(502).json({
      error: "Gemini response could not be processed."
    });
  }
};
