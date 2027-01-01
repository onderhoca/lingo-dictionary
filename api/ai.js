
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
    : `You are LINGO, a comprehensive, accurate English-Turkish dictionary for YDS and YÖKDİL students.

Search term: "${query}"

Detect the input language automatically.

CORE GOAL:
Provide a complete and reliable dictionary entry. Do not behave like a narrow vocabulary list. Include common everyday vocabulary as well as academic and exam-relevant meanings.

IMPORTANT COVERAGE RULE:
- Common English words must not be rejected merely because they are absent from a local dictionary.
- Words such as "death", "crude", "harbor", "shelter", "rough", "benefit", "although", "aware", "decline" and "maintain" are valid dictionary entries.
- For a recognized English or Turkish word, provide ALL common, established meanings across its relevant parts of speech.
- For polysemous words, actively check noun, verb, adjective and adverb uses where applicable.
- Do not stop after finding the most frequent Turkish equivalent. Include common literal, figurative, grammatical and academic senses.
- Do not return found:false just because the word is unfamiliar or absent from a local database.
- Use your language knowledge to provide an accurate dictionary entry.

PHRASAL VERB RULES (IMPORTANT):
- If the search term is a phrasal verb or multi-word verb expression (for example "take off", "put off", "see off", "come across", "get over"), treat the COMPLETE expression as the headword.
- Do not replace it with, or explain it as, the base verb alone.
- Give the established Turkish meanings of that exact expression.
- Keep genuinely different senses separate, but group close Turkish synonyms in one meaning item.
- Every example sentence must use the searched phrasal verb itself, or a grammatically correct inflected form of it.
- Match each example to the corresponding meaning exactly.
- For "take off" meaning "havalanmak", use an aircraft or flight context.
- For "take off" meaning "çıkarmak", use clothing or an item being removed.
- For "take off" meaning "hızla gelişmek/başarı kazanmak", use a business, career or trend context.
- Do not confuse similar expressions such as "see off", "see through" and "see to".
- Provide up to 6 natural collocations containing the complete expression or a natural grammatical form of it.
- Never show a phrasal-family list as a substitute for examples.
- Return meanings, examples and collocations for the exact searched expression.

IF THE INPUT IS ENGLISH:
- List the important, distinct Turkish meanings.
- Combine close Turkish synonyms belonging to the same sense.
- Separate genuinely different meanings.
- Include common literal and figurative meanings.
- Include established everyday and academic meanings where relevant.
- Normally provide 2–10 meaning groups for a word with multiple established senses; use fewer only when justified.
- Include up to 12 meaning groups when the word genuinely has that many useful, established senses.
- Do not omit a basic or frequent meaning of a common word.
- Avoid rare, obsolete or highly technical meanings unless important for YDS/YÖKDİL.

IF THE INPUT IS TURKISH:
- Provide accurate English equivalents.
- Group alternatives by distinct use.
- Add a short Turkish usage note where it helps distinguish alternatives.
- Do not pad the list with unsuitable synonyms.

MEANING GROUP RULES:
- Each array item represents one distinct sense or translation group.
- Close synonyms must be grouped in one item, separated by commas.
- Do not repeat the same meaning using slightly different Turkish wording.
- For English input, meanings are Turkish.
- For Turkish input, meanings are English equivalents with short Turkish usage notes.
- Keep meanings concise and clear.

EXAMPLE RULE:
- Aim to provide exactly one English example sentence for each meaning item.
- Keep the same order: example 1 illustrates meaning 1, example 2 illustrates meaning 2, etc.
- Every example must clearly demonstrate its corresponding meaning.
- Give an accurate Turkish translation for every example.
- Use natural English at CEFR B2 level or below.
- For phrasal verbs, the exact phrasal expression must appear naturally.
- IMPORTANT: Never omit valid meanings just because you cannot produce the full number of examples.
- If you can provide only some examples, return the available examples and preserve all valid meanings.

COLLOCATIONS:
- Return 4–6 useful, natural collocations whenever possible.
- Include English collocation and Turkish meaning.
- Use common combinations that learners can apply in sentences.
- For "death", examples include "cause of death", "death penalty", "death rate", "sudden death" and "fear of death".
- For "crude", examples include "crude oil", "crude estimate", "crude method" and "crude language".
- For "harbor", examples include "safe harbor", "natural harbor" and "harbor a suspicion".
- Do not invent unnatural collocations.
- For phrasal verbs, collocations must relate to the complete expression.

SYNONYMS:
- Return 2–8 established English synonyms when they genuinely exist for the searched sense.
- Do not list antonyms, related concepts, or words with a different meaning.
- For Turkish input, return synonyms of the best English equivalent where appropriate.
- If no reliable synonym exists, return an empty array.

Return valid JSON only, using this structure:
{
  "found": true,
  "word": "English headword or main equivalent",
  "direction": "en-tr",
  "partOfSpeech": "Noun, Verb, Adjective or Phrasal Verb",
  "meanings": [
    "Birinci Türkçe anlam",
    "İkinci Türkçe anlam"
  ],
  "examples": [
    ["An English example sentence.", "(Türkçe çevirisi.)"],
    ["Another English example sentence.", "(Türkçe çevirisi.)"]
  ],
  "collocations": [
    "English collocation — Türkçe karşılığı",
    "Another collocation — Türkçe karşılığı"
  ],
  "synonyms": ["accurate synonym", "another accurate synonym"]
}

For Turkish input, use "direction":"tr-en" and put English equivalents in "meanings", each with a short Turkish usage note.

Additional rules:
- Return 1 to 12 meaning groups.
- Do not invent words, meanings or expressions.
- Do not include an English equivalent that is not a valid translation in the given context.
- Do not return found:false for a recognized common word.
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
      .map(item => [item[0].trim(), item[1].trim()])
      .slice(0, Math.min(12, meanings.length));

    const collocations = (
      Array.isArray(result.collocations) ? result.collocations : []
    )
      .filter(item =>
        typeof item === "string" && item.trim()
      )
      .map(item => item.trim())
      .slice(0, 6);

    const synonyms = (
      Array.isArray(result.synonyms) ? result.synonyms : []
    )
      .map(item => typeof item === "string" ? item : item?.word)
      .filter(item => typeof item === "string" && item.trim())
      .map(item => item.trim())
      .slice(0, 8);

    // Örnek sayısı eksik olsa bile anlamları ve collocations alanını koru.
    if (examples.length !== meanings.length) {
      console.warn("LINGO: Meaning/example count mismatch; returning available data.", {
        meanings: meanings.length,
        examples: examples.length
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
      synonyms,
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
