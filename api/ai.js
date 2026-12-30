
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
    return res.status(503).json({
      error: "Gemini API key is missing."
    });
  }

  const isSuggestionMode = mode === "suggest";

  const prompt = isSuggestionMode
    ? `You are the spelling correction assistant for an English-Turkish dictionary.

Correct the spelling of "${query}".

Rules:
- Suggest real English or Turkish words only.
- Prefer the closest spelling correction.
- Consider missing, extra, substituted or transposed letters.
- Return at most three suggestions.
- Do not return the original query.
- If no reliable correction exists, return found:false.

Return valid JSON only:
{
  "found": true,
  "suggestions": ["correctly spelled word"]
}`
    : `You are LINGO, a comprehensive English-Turkish dictionary for YDS and YÖKDİL students.

Search term: "${query}"

Detect the input language automatically.

IMPORTANT:
If the input is Turkish, provide multiple accurate English equivalents whenever they genuinely exist. Do not give only one translation.
For example, for "tüketmek", consider:
- consume: genel anlamda tüketmek
- use up: bir şeyi tamamen kullanıp bitirmek
- exhaust: kaynakları veya imkânları tüketmek
- deplete: miktarı azaltarak tüketmek
- run out of: bir şeyin tükenmesi / kalmaması (phrasal expression)
Include only relevant and genuine equivalents. Explain differences in usage.

If the input is English, list its distinct Turkish meanings.

MEANING GROUP RULES:
- Each genuinely different meaning must be a separate array item.
- Close Turkish synonyms belonging to the same sense must be together, separated by commas.
- Do not split synonyms into separate numbered items.
- Do not merge unrelated senses.
- For Turkish input, each English equivalent should be a separate item when its usage or meaning differs.
- Include a short Turkish usage explanation for each English equivalent.

EXAMPLE RULE:
- Provide exactly one English example sentence for EACH meaning item.
- The number of examples MUST equal the number of meaning items.
- Keep the same order: example 1 illustrates meaning 1, example 2 illustrates meaning 2, etc.
- Never return only two examples if there are more than two meanings.
- Each example must clearly demonstrate its corresponding meaning.
- Give an accurate Turkish translation for every example.
- Use natural English at CEFR B2 level or below.

Return valid JSON only, using this structure:
{
  "found": true,
  "word": "English headword or main equivalent",
  "direction": "tr-en",
  "partOfSpeech": "Verb",
  "meanings": [
    "consume — genel anlamda tüketmek",
    "use up — tamamen kullanıp bitirmek",
    "exhaust — kaynakları tüketmek",
    "deplete — miktarı azaltarak tüketmek"
  ],
  "examples": [
    ["People consume large amounts of energy.","(İnsanlar büyük miktarda enerji tüketir.)"],
    ["We used up all the available water.","(Mevcut suyun tamamını tüketip bitirdik.)"],
    ["The long drought exhausted the water reserves.","(Uzun süren kuraklık su rezervlerini tüketti.)"],
    ["Excessive farming can deplete the soil.","(Aşırı tarım toprağın verimliliğini azaltabilir.)"]
  ],
  "collocations": [
    "consume energy — enerji tüketmek",
    "use up resources — kaynakları tüketmek",
    "deplete reserves — rezervleri azaltmak"
  ]
}

For English input, use the same structure but list distinct Turkish meanings in "meanings".

Additional rules:
- Return 1 to 12 meaning groups when appropriate.
- Return the same number of examples as meanings.
- Collocations must be genuine and relevant.
- Do not invent words, meanings or expressions.
- Do not include an English equivalent that is not a valid translation in the given context.
- If no reliable entry exists, return {"found":false}.`;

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

    if (isSuggestionMode) {
      const suggestions = (
        Array.isArray(result.suggestions) ? result.suggestions : []
      )
        .filter(item =>
          typeof item === "string" && item.trim()
        )
        .map(item => item.trim())
        .filter(item => item.toLowerCase() !== query.toLowerCase())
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

    const meanings = result.meanings
      .filter(item =>
        typeof item === "string" && item.trim()
      )
      .slice(0, 12);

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
      .slice(0, meanings.length);

    const collocations = (
      Array.isArray(result.collocations) ? result.collocations : []
    )
      .filter(item =>
        typeof item === "string" && item.trim()
      )
      .slice(0, 6);

    // Anlam ve örnek sayısı eşleşmiyorsa eksik içerik sunma.
    if (examples.length !== meanings.length) {
      console.error("LINGO: Meaning/example count mismatch.", {
        meanings: meanings.length,
        examples: examples.length
      });

      return res.status(502).json({
        error: "Meaning and example counts do not match. Please retry."
      });
    }

    return res.status(200).json({
      found: true,
      word: String(result.word || query),
      direction: result.direction === "tr-en" ? "tr-en" : "en-tr",
      partOfSpeech: String(result.partOfSpeech || ""),
      meanings,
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
