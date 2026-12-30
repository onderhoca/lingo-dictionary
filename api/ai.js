
// LINGO Gemini AI Dictionary Engine
// API key is stored securely in Vercel Environment Variables.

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
    return res.status(503).json({
      error: "Gemini API key is missing."
    });
  }

  const query = normalize(req.body?.query);
  const mode = req.body?.mode === "family" ? "family" : "lookup";

  if (!query || query.length > 80) {
    return res.status(400).json({
      error: "Please enter a valid search term."
    });
  }

  const rules = `
You are LINGO, an English-Turkish educational dictionary.
Return valid JSON only.
Never invent English expressions.
Include only established and natural expressions.
Use accurate Turkish meanings.
Examples must be CEFR B2 or below.
Keep examples clear and natural.
Do not confuse phrasal verbs with ordinary verb-preposition combinations.
`;

  let prompt;

  if (mode === "family") {
    prompt = `${rules}

Find established phrasal verbs and verb-particle constructions
starting with the exact base verb "${query}".

Return:
{
 "relatedPhrasals": [
  {
   "word": "see off",
   "meanings": ["uğurlamak"],
   "partOfSpeech": "Phrasal Verb"
  }
 ]
}

Return up to 25 reliable expressions.
Turkish meanings are required.
Do not include duplicates or unrelated expressions.
`;
  } else {
    prompt = `${rules}

Create a bilingual dictionary entry for "${query}".

Detect English-to-Turkish or Turkish-to-English automatically.

Return:
{
 "found": true,
 "word": "English word or expression",
 "direction": "en-tr",
 "partOfSpeech": "Phrasal Verb",
 "meanings": ["Turkish meaning"],
 "examples": [
  ["English example", "(Turkish translation)"],
  ["English example", "(Turkish translation)"],
  ["English example", "(Turkish translation)"],
  ["English example", "(Turkish translation)"]
 ],
 "collocations": ["English phrase — Turkish meaning"],
 "relatedPhrasals": []
}

If the query is an exact phrasal verb, explain its meanings and usage.
If no reliable entry exists, return found:false.
`;
  }

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [{ text: prompt }]
            }
          ],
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

    const text =
      payload?.candidates?.[0]?.content?.parts?.[0]?.text;

    const result = extractJSON(text);

    if (mode === "family") {
      const seen = new Set();

      const relatedPhrasals =
        (Array.isArray(result.relatedPhrasals)
          ? result.relatedPhrasals
          : [])
        .filter(item =>
          item &&
          typeof item.word === "string" &&
          item.word.toLowerCase().startsWith(query.toLowerCase() + " ")
        )
        .filter(item => {
          const key = item.word.toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .slice(0, 25);

      return res.status(200).json({
        relatedPhrasals,
        generatedByAI: true
      });
    }

    if (result.found !== true || !Array.isArray(result.meanings)) {
      return res.status(200).json({
        found: false,
        relatedPhrasals: [],
        generatedByAI: true
      });
    }

    return res.status(200).json({
      found: true,
      word: String(result.word || query),
      direction: result.direction === "tr-en" ? "tr-en" : "en-tr",
      partOfSpeech: result.partOfSpeech || "",
      meanings: result.meanings.filter(x => typeof x === "string"),
      examples: (result.examples || []).slice(0, 4),
      collocations: (result.collocations || []).slice(0, 8),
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

