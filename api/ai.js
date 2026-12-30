
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

function normalize(value) {
  return String(value || "").normalize("NFC").trim().replace(/\s+/g, " ");
}

function extractJSON(text) {
  const cleaned = String(text || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

  return JSON.parse(cleaned);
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
    console.error("LINGO: GEMINI_API_KEY is missing.");
    return res.status(503).json({
      error: "Gemini API key is missing."
    });
  }

  const query = normalize(req.body?.query);
  const mode = normalize(req.body?.mode || "lookup").toLowerCase();

  if (!query || query.length > 80) {
    return res.status(400).json({
      error: "Invalid search term."
    });
  }

  const isSuggestionMode = mode === "suggest";

  const prompt = isSuggestionMode
    ? `You are the spelling correction assistant for LINGO, an English-Turkish dictionary.

The user searched for: "${query}"

The dictionary could not find this term. Determine whether it is likely to be a misspelling of a real English word or Turkish word.

Rules:
- Suggest only real, commonly accepted words.
- Prefer the closest spelling correction.
- Consider common typing mistakes, transposed letters, missing letters and extra letters.
- Do not suggest words merely because they have a vaguely similar meaning.
- Do not change a correctly spelled word into a different word.
- If the input is already a valid word, or no reliable correction exists, return found:false.
- Return no more than three suggestions.
- Suggestions must be single words, not explanations.
- Do not invent words.

Return valid JSON only in this exact format:
{
  "found": true,
  "suggestions": ["correctword"]
}

If there is no reliable correction, return:
{
  "found": false,
  "suggestions": []
}`
    : `You are LINGO, an accurate English-Turkish dictionary for YDS and YÖKDİL.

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
    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [{ text: prompt }]
        }],
        generationConfig: {
          temperature: isSuggestionMode ? 0.05 : 0.1,
          responseMimeType: "application/json"
        }
      })
    });

    const payload = await response.json();

    if (!response.ok) {
      console.error("LINGO Gemini API error:", response.status, payload);

      return res.status(502).json({
        error: payload?.error?.message || "Gemini request failed."
      });
    }

    const text = payload?.candidates?.[0]?.content?.parts
      ?.map(part => part.text || "")
      .join("");

    if (!text) {
      console.error("LINGO: Gemini returned empty response.", payload);

      return res.status(502).json({
        error: "Gemini returned an empty response."
      });
    }

    const result = extractJSON(text);

    // Yalnızca yazım önerisi istendiğinde bu bölüm çalışır.
    if (isSuggestionMode) {
      const suggestions = (
        Array.isArray(result.suggestions) ? result.suggestions : []
      )
        .filter(item =>
          typeof item === "string" &&
          item.trim() &&
          item.trim().toLowerCase() !== query.toLowerCase()
        )
        .map(item => item.trim())
        .slice(0, 3);

      return res.status(200).json({
        found: result.found === true && suggestions.length > 0,
        suggestions,
        generatedByAI: true
      });
    }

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

    const examples = (
      Array.isArray(result.examples) ? result.examples : []
    )
      .filter(item =>
        Array.isArray(item) &&
        typeof item[0] === "string" &&
        typeof item[1] === "string" &&
        item[0].trim() &&
        item[1].trim()
      )
      .slice(0, 2);

    const collocations = (
      Array.isArray(result.collocations) ? result.collocations : []
    )
      .filter(item =>
        typeof item === "string" && item.trim()
      )
      .slice(0, 3);

    return res.status(200).json({
      found: true,
      word: String(result.word || query),
      direction: result.direction === "tr-en" ? "tr-en" : "en-tr",
      partOfSpeech: String(result.partOfSpeech || ""),
      meanings: result.meanings.filter(item =>
        typeof item === "string" && item.trim()
      ),
      examples,
      collocations,
      relatedPhrasals: [],
      generatedByAI: true
    });

  } catch (error) {
    console.error("LINGO Gemini processing error:", error);

    return res.status(502).json({
      error: error.message || "Gemini response could not be processed."
    });
  }
};
