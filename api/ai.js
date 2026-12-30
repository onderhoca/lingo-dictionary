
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

function cleanExamples(items) {
  if (!Array.isArray(items)) return [];

  return items
    .filter(item =>
      Array.isArray(item) &&
      typeof item[0] === "string" &&
      typeof item[1] === "string" &&
      item[0].trim() &&
      item[1].trim()
    )
    .map(item => [item[0].trim(), item[1].trim()])
    .slice(0, 4);
}

function cleanCollocations(items) {
  if (!Array.isArray(items)) return [];

  return [...new Set(
    items
      .filter(item => typeof item === "string" && item.trim())
      .map(item => item.trim())
  )].slice(0, 8);
}

async function askGemini(apiKey, prompt) {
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
    throw new Error(payload?.error?.message || "Gemini request failed.");
  }

  const text = payload?.candidates?.[0]?.content?.parts
    ?.map(part => part.text || "")
    .join("");

  if (!text) throw new Error("Gemini returned an empty response.");

  return extractJSON(text);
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
You are LINGO, a professional English-Turkish educational dictionary
for YDS and YÖKDİL students.

Return valid JSON only. Do not use Markdown.
Use accurate, established English expressions.
Never invent words, phrasal verbs, collocations or meanings.
Use natural and accurate Turkish translations.
All English example sentences must be CEFR B2 or below.
Examples should be clear, natural and educational.
Avoid unnecessarily long or complicated sentences.
Do not confuse phrasal verbs with ordinary verb-preposition combinations.
`;

  try {
    if (mode === "family") {
      const prompt = `${rules}

Find established phrasal verbs and verb-particle constructions
starting with the exact base verb "${query}".

Return this JSON structure:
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
Every expression must start with "${query}".
Turkish meanings are required.
Do not include duplicates or unrelated expressions.
`;

      const result = await askGemini(apiKey, prompt);
      const seen = new Set();

      const relatedPhrasals = (
        Array.isArray(result.relatedPhrasals)
          ? result.relatedPhrasals
          : []
      )
        .filter(item =>
          item &&
          typeof item.word === "string" &&
          item.word.toLowerCase().startsWith(query.toLowerCase() + " ") &&
          Array.isArray(item.meanings) &&
          item.meanings.length > 0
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

    const prompt = `${rules}

Create a complete bilingual dictionary entry for:
"${query}"

First identify whether the query is English or Turkish.
If Turkish, find its most appropriate English equivalent.
If English, provide accurate Turkish meanings.

You MUST provide:
- Accurate word or expression
- Part of speech
- At least one Turkish meaning
- EXACTLY FOUR English example sentences
- A Turkish translation for EACH example sentence
- AT LEAST FOUR natural and established collocations

All four examples must be at CEFR B2 level or below.
Examples must demonstrate the actual meaning of the searched word.
The searched English word or expression should appear naturally in the examples.
Collocations must be genuine English word combinations.

Return this JSON structure:
{
  "found": true,
  "word": "English word or expression",
  "direction": "en-tr",
  "partOfSpeech": "Noun",
  "meanings": ["Turkish meaning"],
  "examples": [
    ["English example sentence 1", "(Turkish translation 1)"],
    ["English example sentence 2", "(Turkish translation 2)"],
    ["English example sentence 3", "(Turkish translation 3)"],
    ["English example sentence 4", "(Turkish translation 4)"]
  ],
  "collocations": [
    "English collocation — Turkish meaning",
    "English collocation — Turkish meaning",
    "English collocation — Turkish meaning",
    "English collocation — Turkish meaning"
  ],
  "relatedPhrasals": []
}

If the query is an exact phrasal verb, explain its meanings and usage.
If no reliable dictionary entry exists, return found:false.
`;

    let result = await askGemini(apiKey, prompt);

    let examples = cleanExamples(result.examples);
    let collocations = cleanCollocations(result.collocations);

    // Retry once when the response is incomplete.
    if (
      result.found === true &&
      (examples.length < 4 || collocations.length < 4)
    ) {
      const retryPrompt = `${rules}

Your previous dictionary response for "${query}" was incomplete.

Return a corrected complete JSON dictionary entry.
You MUST include exactly four valid English example sentences,
each with its Turkish translation, and at least four genuine
English collocations with Turkish meanings.

Do not omit any field. Do not invent expressions.
Use this structure:
{
  "found": true,
  "word": "English word",
  "direction": "en-tr",
  "partOfSpeech": "Noun",
  "meanings": ["Turkish meaning"],
  "examples": [
    ["English sentence 1", "(Turkish translation 1)"],
    ["English sentence 2", "(Turkish translation 2)"],
    ["English sentence 3", "(Turkish translation 3)"],
    ["English sentence 4", "(Turkish translation 4)"]
  ],
  "collocations": [
    "English phrase — Turkish meaning",
    "English phrase — Turkish meaning",
    "English phrase — Turkish meaning",
    "English phrase — Turkish meaning"
  ],
  "relatedPhrasals": []
}`;

      result = await askGemini(apiKey, retryPrompt);
      examples = cleanExamples(result.examples);
      collocations = cleanCollocations(result.collocations);
    }

    if (
      result.found !== true ||
      !Array.isArray(result.meanings) ||
      !result.meanings.some(x => typeof x === "string" && x.trim())
    ) {
      return res.status(200).json({
        found: false,
        generatedByAI: true
      });
    }

    if (examples.length < 4 || collocations.length < 4) {
      return res.status(502).json({
        error: "Gemini could not provide a complete dictionary entry. Please try again.",
        generatedByAI: true,
        incomplete: true
      });
    }

    return res.status(200).json({
      found: true,
      word: String(result.word || query),
      direction: result.direction === "tr-en" ? "tr-en" : "en-tr",
      partOfSpeech: result.partOfSpeech || "",
      meanings: result.meanings
        .filter(x => typeof x === "string" && x.trim()),
      examples,
      collocations,
      relatedPhrasals: [],
      generatedByAI: true
    });

  } catch (error) {
    console.error("LINGO Gemini error:", error);

    return res.status(502).json({
      error: "Gemini response could not be processed.",
      generatedByAI: true
    });
  }
};
