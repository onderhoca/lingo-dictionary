// LINGO dictionary search API
// Uses the open dictionary data stored at the repository root.
const dictionary = require("../lingo_dictionary_core.json");

function normalize(value) {
  return String(value || "")
    .normalize("NFC")
    .trim()
    .toLocaleLowerCase("tr-TR");
}

function cleanMeanings(entry) {
  const out = [];
  for (const sense of (entry.senses || [])) {
    for (const meaning of (sense.meanings || [])) {
      if (meaning && !out.includes(meaning)) out.push(meaning);
    }
  }
  return out;
}

function collectExamples(entry) {
  // Source examples are intentionally withheld here: the source does not label
  // CEFR level. LINGO will show only separately reviewed B2-or-below examples.
  return [];
}

function formatEnglish(word) {
  const entry = dictionary.english_entries[word];
  if (!entry) return null;
  return {
    word: entry.word || word,
    direction: "en-tr",
    partOfSpeech: entry.part_of_speech || "",
    meanings: cleanMeanings(entry),
    examples: collectExamples(entry),
    synonyms: (entry.synonyms || []).map(x => x.word).filter(Boolean).slice(0, 12)
  };
}

function formatTurkish(word, matches) {
  return {
    word,
    direction: "tr-en",
    partOfSpeech: "",
    meanings: matches.slice(0, 30),
    examples: [],
    synonyms: []
  };
}

module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const rawQuery = typeof req.query.q === "string" ? req.query.q : "";
  const query = normalize(rawQuery);
  if (!query) return res.status(400).json({ error: "q parameter is required" });
  if (query.length > 80) return res.status(400).json({ error: "Search term is too long" });

  // English exact match has priority when it exists.
  const english = formatEnglish(rawQuery.trim().toLowerCase());
  if (english) return res.status(200).json({ found: true, ...english });

  // Turkish-to-English index uses Turkish meanings as keys.
  const index = dictionary.turkish_to_english_index || {};
  let matches = index[query] || index[query.replace(/[.!?,;:]+$/g, "")];

  // Case-insensitive fallback for Turkish keys.
  if (!matches) {
    const key = Object.keys(index).find(k => normalize(k) === query);
    if (key) matches = index[key];
  }

  if (matches && matches.length) {
    return res.status(200).json({
      found: true,
      ...formatTurkish(rawQuery.trim(), matches)
    });
  }

  return res.status(200).json({
    found: false,
    query: rawQuery.trim(),
    message: "Bu kelime sözlük veri tabanında bulunamadı."
  });
};
