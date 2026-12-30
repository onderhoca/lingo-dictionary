
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

function normalize(value) {
  return String(value || "").normalize("NFC").trim().replace(/\s+/g, " ");
}

function extractJSON(text) {
  const cleaned = String(text || "").trim()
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

  const query = normalize(req.body?.query);
  const mode = normalize(req.body?.mode || "lookup").toLowerCase();

  if (!query || query.length > 80) {
    return res.status(400).json({ error: "Invalid search term." });
  }

  const knownCorrections = {
    padestrian: ["pedestrian"],
    pedestrain: ["pedestrian"],
    padestrians: ["pedestrians"],
    pedestrains: ["pedestrians"]
  };

  if (mode === "suggest") {
    const known = knownCorrections[query.toLowerCase()];
    if (known) {
      return res.status(200).json({
        found: true,
        suggestions: known,
        generatedByAI: false
      });
    }
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: "Gemini API key is missing." });
  }

  const isSuggestionMode = mode === "suggest";

  const prompt = isSuggestionMode
    ? `Correct the spelling of "${query}" for an English-Turkish dictionary.
Return valid JSON only:
{"found":true,"suggestions":["correctword"]}
Return up to three real words. Do not return the original word.
If uncertain, return {"found":false,"suggestions":[]}.`
    : `You are LINGO, an accurate English-Turkish dictionary for YDS and YÖKDİL.

Look up "${query}". Detect Turkish or English automatically.
Turkish input: direction "tr-en", word is the English equivalent.
English input: direction "en-tr", word is the English headword.

CRITICAL MEANING-GROUP RULE:
The meanings array must contain one item for each genuinely different sense.
Within one item, put close synonyms or near-equivalent Turkish translations together, separated by commas.
Never put synonyms in separate array items.
Never return a long flat list separated by dots or semicolons.
Do not merge genuinely different senses into one item.

For example, for "run", use a structure similar to:
"meanings": [
  "Koşmak, yarışmak",
  "Kaçmak",
  "Akmak, dökülmek",
  "İşletmek, yönetmek",
  "Çalışmak (makine veya bilgisayar programı)",
  "Sürmek, devam etmek",
  "Aday olmak"
]
Include only meanings that are accurate and relevant.

For "consume", a single group may be:
"meanings": ["Tüketmek, bitirmek"]

Return valid JSON only:
{
  "found": true,
  "word": "English headword",
  "direction": "en-tr",
  "partOfSpeech": "Verb",
  "meanings": [
    "First distinct meaning, synonyms separated by commas",
    "Second distinct meaning, synonyms separated by commas"
  ],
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
- Return 1 to 8 meaning groups, depending on the word.
- Each array item represents exactly one distinct meaning group.
- Separate synonyms within a group with commas.
- Never use a middle dot to join meanings.
- Exactly two natural English examples with accurate Turkish translations.
- Examples must be CEFR B2 or below.
- Provide exactly three genuine collocations.
- Never invent words, meanings or expressions.
- If no reliable entry exists, return {"found":false}.`;

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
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
      ?.map(part => part.text || "").join("");

    if (!text) {
      return res.status(502).json({
        error: "Gemini returned an empty response."
      });
    }

    const result = extractJSON(text);

    if (isSuggestionMode) {
      const suggestions = (Array.isArray(result.suggestions) ? result.suggestions : [])
        .filter(item => typeof item === "string" && item.trim())
        .map(item => item.trim())
        .filter(item => item.toLowerCase() !== query.toLowerCase())
        .slice(0, 3);

      return res.status(200).json({
        found: result.found === true && suggestions.length > 0,
        suggestions,
        generatedByAI: true
      });
    }

    if (result.found !== true || !Array.isArray(result.meanings) || !result.meanings.length) {
      return res.status(200).json({ found: false, generatedByAI: true });
    }

    const examples = (Array.isArray(result.examples) ? result.examples : [])
      .filter(item => Array.isArray(item) &&
        typeof item[0] === "string" &&
        typeof item[1] === "string" &&
        item[0].trim() && item[1].trim())
      .slice(0, 2);

    const collocations = (Array.isArray(result.collocations) ? result.collocations : [])
      .filter(item => typeof item === "string" && item.trim())
      .slice(0, 3);

    return res.status(200).json({
      found: true,
      word: String(result.word || query),
      direction: result.direction === "tr-en" ? "tr-en" : "en-tr",
      partOfSpeech: String(result.partOfSpeech || ""),
      meanings: result.meanings
        .filter(item => typeof item === "string" && item.trim()),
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
