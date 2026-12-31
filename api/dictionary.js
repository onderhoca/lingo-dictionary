// LINGO dictionary API: English/Turkish lookup + phrasal-verb discovery.
const dictionary = require("../lingo_dictionary_core.json");
const phrasalVerbs = require("../phrasal_verbs.json");

function normalize(value) {
  return String(value || "").normalize("NFC").trim().toLocaleLowerCase("tr-TR").replace(/\s+/g, " ");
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
function relatedPhrasals(query) {
  const q = normalize(query);
  // A single base verb returns all stored phrasal verbs beginning with that verb.
  if (!q || q.includes(" ")) return [];
  return Object.values(phrasalVerbs)
    .filter(item => item.word.startsWith(q + " "))
    .sort((a, b) => a.word.localeCompare(b.word))
    .map(item => ({ word: item.word, meanings: item.meanings }));
}
function formatPhrasal(item) {
  return {
    word: item.word,
    direction: "en-tr",
    partOfSpeech: "Phrasal Verb",
    meanings: item.meanings || [],
    examples: [],
    synonyms: [],
    isPhrasal: true
  };
}
function formatEnglish(word) {
  const entry = dictionary.english_entries[word];
  if (!entry) return null;
  return {
    word: entry.word || word,
    direction: "en-tr",
    partOfSpeech: entry.part_of_speech || "",
    meanings: cleanMeanings(entry),
    examples: [],
    synonyms: (entry.synonyms || []).map(x => x.word).filter(Boolean).slice(0, 12)
  };
}
function formatTurkish(word, matches) {
  const synonyms = [];
  // For each English equivalent, collect its dictionary synonyms for Turkish-to-English searches.
  for (const match of matches.slice(0, 12)) {
    const key = normalize(match);
    const entry = dictionary.english_entries[key];
    for (const item of (entry && entry.synonyms) || []) {
      const synonym = item && (typeof item === "string" ? item : item.word);
      if (synonym && !matches.some(m => normalize(m) === normalize(synonym)) &&
          !synonyms.some(s => normalize(s) === normalize(synonym))) {
        synonyms.push(synonym);
      }
      if (synonyms.length >= 12) break;
    }
    if (synonyms.length >= 12) break;
  }
  return {
    word,
    direction: "tr-en",
    partOfSpeech: "",
    meanings: matches.slice(0, 30),
    examples: [],
    synonyms: synonyms.slice(0, 12)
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

  // Exact phrasal-verb lookup takes priority for multi-word expressions.
  if (phrasalVerbs[query]) {
    return res.status(200).json({
      found: true,
      ...formatPhrasal(phrasalVerbs[query]),
      relatedPhrasals: relatedPhrasals(query.split(" ")[0])
    });
  }

  // Exact English headword lookup, with related phrasal verbs attached.
  const english = formatEnglish(query);
  if (english) {
    return res.status(200).json({
      found: true,
      ...english,
      relatedPhrasals: relatedPhrasals(query)
    });
  }

  // Turkish-to-English reverse index.
  const index = dictionary.turkish_to_english_index || {};
  let matches = index[query] || index[query.replace(/[.!?,;:]+$/g, "")];
  if (!matches) {
    const key = Object.keys(index).find(k => normalize(k) === query);
    if (key) matches = index[key];
  }
  if (matches && matches.length) {
    return res.status(200).json({
      found: true,
      ...formatTurkish(rawQuery.trim(), matches),
      relatedPhrasals: []
    });
  }

  // Even if the base verb is not a standalone headword, show its phrasal family.
  const related = relatedPhrasals(query);
  if (related.length) {
    return res.status(200).json({
      found: false,
      query: rawQuery.trim(),
      relatedPhrasals: related,
      message: "Bu fiille başlayan phrasal verb kalıpları bulundu."
    });
  }
  return res.status(200).json({
    found: false,
    query: rawQuery.trim(),
    relatedPhrasals: [],
    message: "Bu kelime sözlük veri tabanında bulunamadı."
  });
};
