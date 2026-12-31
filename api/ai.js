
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
    : `You are LINGO, a concise, high-quality English-Turkish dictionary for YDS and YÖKDİL students.

Search term: "${query}"

Detect the input language automatically.

CORE GOAL:
Give a useful learner's dictionary entry, not an exhaustive thesaurus or a long list of tiny variations. Prefer a concise set of genuinely distinct, common and exam-relevant meanings.

PHRASAL VERB RULES (IMPORTANT):
- If the search term is a phrasal verb or multi-word verb expression (for example "take off", "put off", "see off", "come across", "get over"), treat the COMPLETE expression as the headword.
- Do not replace it with, or explain it as, the base verb alone.
- Give the established Turkish meanings of that exact expression.
- Keep genuinely different senses separate, but group close Turkish synonyms within one meaning item.
- Every example sentence must use the searched phrasal verb itself, or a grammatically correct inflected form of it. Do not give examples that use only the base verb.
- Match each example to the corresponding meaning exactly.
- For "take off" meaning "havalanmak", use an aircraft or flight context.
- For "take off" meaning "çıkarmak", use clothing or an item being removed.
- For "take off" meaning "hızla gelişmek/başarı kazanmak", use a business, career or trend context.
- Do not confuse similar expressions such as "see off", "see through" and "see to".
- Provide up to 6 natural collocations containing the complete expression or a natural grammatical form of it.
- Never show a phrasal-family list such as "take apart / take away / take back" as a substitute for examples.
- Return meanings, examples and collocations for the exact searched expression.

IF THE INPUT IS ENGLISH:
- List the important, distinct Turkish senses of the word.
- Do not create a separate meaning item for every near-synonym or slightly different wording.
- Combine close Turkish synonyms that express the same sense in ONE item, separated by commas.
- Separate items only when the word has a genuinely different meaning or use.
- For a common word with many dictionary senses (for example "run"), select the most useful and established meanings for learners. Normally provide 4–7 meaning groups, and never more than 8 unless the word truly requires it.
- Do not list rare, obsolete, highly technical or marginal meanings unless they are important for YDS/YÖKDİL.
- Avoid repeating the same meaning with different Turkish words.
- Include important literal and figurative senses where relevant, but do not split them unless the meaning actually changes.
- Each item should be short and clear.

IF THE INPUT IS TURKISH:
- Provide multiple accurate English equivalents when they genuinely exist.
- Group alternatives by distinct use; do not pad the list with weak or contextually unsuitable synonyms.
- Explain the key usage difference briefly.
- For example, "tüketmek" may include "consume", "use up", "exhaust" and "deplete" when appropriate. "Run out of" should be included only when the Turkish context is "tükenmek / kalmamak", not as a direct equivalent of every use of "tüketmek".

MEANING GROUP RULES:
- Each array item represents ONE distinct sense or translation group.
- Close synonyms belonging to the same sense must be grouped in one item, separated by commas.
- Never split close synonyms into separate numbered items just to increase the count.
- Never repeat a sense using slightly different Turkish wording.
- Do not merge genuinely unrelated senses.
- For English input, meanings are Turkish.
- For Turkish input, meanings are English equivalents followed by a short Turkish usage note.
- Keep meanings concise: normally one short line per item.

EXAMPLE RULE:
- Provide exactly one English example sentence for EACH meaning item.
- The number of examples MUST equal the number of meaning items.
- Keep the same order: example 1 illustrates meaning 1, example 2 illustrates meaning 2, etc.
- Each example must clearly demonstrate its corresponding meaning.
- Give an accurate Turkish translation for every example.
- Use natural English at CEFR B2 level or below.
- Do not use an example that demonstrates a different sense from its paired meaning.
- For phrasal verbs, the exact phrasal expression must appear naturally in every corresponding English example.

COLLOCATIONS:
- Return up to 6 useful, natural collocations.
- Do not repeat the same collocation with minor wording changes.
- For phrasal verbs, collocations must be relevant to the searched phrasal expression, not merely to its base verb.

Return valid JSON only, using this structure:
{
  "found": true,
  "word": "English headword or main equivalent",
  "direction": "en-tr",
  "partOfSpeech": "Verb or Phrasal Verb",
  "meanings": [
    "Koşmak, hızlı hareket etmek",
    "İşletmek, çalıştırmak (bir makineyi veya sistemi)",
    "Yönetmek, idare etmek (bir işletmeyi veya kurumu)",
    "Sürmek, devam etmek (bir süreç veya etkinlik)"
  ],
  "examples": [
    ["The children ran across the field.", "(Çocuklar tarlanın karşısına doğru koştu.)"],
    ["This software runs on most computers.", "(Bu yazılım çoğu bilgisayarda çalışır.)"],
    ["She runs a small family business.", "(Küçük bir aile işletmesini yönetiyor.)"],
    ["The meeting ran for nearly two hours.", "(Toplantı yaklaşık iki saat sürdü.)"]
  ],
  "collocations": [
    "run a business — işletme yönetmek",
    "run a program — program çalıştırmak",
    "run a risk — risk almak"
  ]
}

For Turkish input, use "direction":"tr-en" and put English equivalents in "meanings", each with a short Turkish usage note.

Additional rules:
- Return 1 to 8 meaning groups. Use fewer when fewer genuinely distinct meanings exist.
- Return exactly the same number of examples as meanings.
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
      .map(item => item.trim())
      .slice(0, 8);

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
      .map(item => item.trim())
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
