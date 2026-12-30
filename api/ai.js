
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

function normalize(value) {
  return String(value || "").normalize("NFC").trim().replace(/\s+/g, " ");
}

function extractJSON(text) {
  return JSON.parse(
    String(text || "")
      .trim()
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

  const prompt = `
You are LINGO, a professional English-Turkish dictionary
for YDS and YÖKDİL students.

Create a reliable dictionary entry for "${query}".

Detect the input language automatically.
For Turkish input, return its English equivalent.
For English input, return accurate Turkish meanings.

Return valid JSON only, with this structure:

{
  "found": true,
  "word": "English word",
  "direction": "en-tr",
  "partOfSpeech": "Noun",
  "meanings": ["Turkish meaning"],
  "examples": [
    ["English example sentence", "(Turkish translation)"],
    ["English example sentence", "(Turkish translation)"]
  ],
  "collocations": [
    "English phrase — Turkish meaning",
    "English phrase — Turkish meaning",
    "English phrase — Turkish meaning",
    "English phrase — Turkish meaning"
  ],
  "relatedPhrasals": []
}

Rules:
- Exactly two natural English example sentences.
- Each sentence must have an accurate Turkish translation.
- Examples must be CEFR B2 or below.
- At least four genuine collocations.
- Never invent words or expressions.
- Use accurate Turkish meanings.
- For Turkish input, direction must be "tr-en".
- For English input, direction must be "en-tr".
- If no reliable entry exists, return found:false.
`;

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            role: "user",
            parts: [{ text: prompt }]
          }],
          generationConfig: {
            temperature: 0.2,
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
      ?.map(part => part.text || "")
      .join("");

    const result = extractJSON(text);

    if (
      result.found !== true ||
      !Array.isArray(result.meanings) ||
      !result.meanings.length
    ) {
      return res.status(200).json({ found: false });
    }

    const examples = (Array.isArray(result.examples)
      ? result.examples
      : []).filter(item =>
        Array.isArray(item) &&
        typeof item[0] === "string" &&
        typeof item[1] === "string" &&
        item[0].trim() &&
        item[1].trim()
      ).slice(0, 2);

    const collocations = (Array.isArray(result.collocations)
      ? result.collocations
      : []).filter(item =>
        typeof item === "string" && item.trim()
      ).slice(0, 8);

    return res.status(200).json({
      found: true,
      word: String(result.word || query),
      direction: result.direction === "tr-en" ? "tr-en" : "en-tr",
      partOfSpeech: result.partOfSpeech || "",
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
