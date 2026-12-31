
// LINGO dictionary API - diagnostic-safe recovery build
function normalize(value) {
  return String(value || "").normalize("NFC").trim().toLocaleLowerCase("tr-TR").replace(/\s+/g, " ");
}

module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");

  let stage = "request-validation";
  try {
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return res.status(405).json({ error: "Method not allowed" });
    }

    const rawQuery = typeof req.query?.q === "string" ? req.query.q : "";
    const query = normalize(rawQuery);
    if (!query) return res.status(400).json({ error: "q parameter is required" });
    if (query.length > 80) return res.status(400).json({ error: "Search term is too long" });

    stage = "load-dictionary-json";
    const dictionary = require("../lingo_dictionary_core.json");
    stage = "load-phrasal-json";
    const phrasalVerbs = require("../phrasal_verbs.json");

    if (!dictionary || typeof dictionary !== "object") throw new Error("Dictionary JSON did not load as an object");
    if (!phrasalVerbs || typeof phrasalVerbs !== "object") throw new Error("Phrasal JSON did not load as an object");

    const englishEntries = dictionary.english_entries || {};
    const turkishIndex = dictionary.turkish_to_english_index || {};

    function cleanMeanings(entry) {
      const out = [];
      for (const sense of (Array.isArray(entry?.senses) ? entry.senses : [])) {
        for (const meaning of (Array.isArray(sense?.meanings) ? sense.meanings : [])) {
          if (meaning && !out.includes(meaning)) out.push(meaning);
        }
      }
      return out;
    }

    function relatedPhrasals(base) {
      const q = normalize(base);
      if (!q || q.includes(" ")) return [];
      return Object.values(phrasalVerbs)
        .filter(item => item && typeof item.word === "string" && item.word.startsWith(q + " "))
        .sort((a, b) => a.word.localeCompare(b.word))
        .map(item => ({ word: item.word, meanings: Array.isArray(item.meanings) ? item.meanings : [] }));
    }

    function formatPhrasal(item) {
      return {
        word: item.word,
        direction: "en-tr",
        partOfSpeech: "Phrasal Verb",
        meanings: Array.isArray(item.meanings) ? item.meanings : [],
        examples: [],
        synonyms: [],
        isPhrasal: true
      };
    }

    function formatEnglish(word) {
      const entry = englishEntries[word];
      if (!entry) return null;
      const synonyms = Array.isArray(entry.synonyms)
        ? entry.synonyms.map(x => typeof x === "string" ? x : x?.word).filter(Boolean).slice(0, 12)
        : [];
      return {
        word: entry.word || word,
        direction: "en-tr",
        partOfSpeech: entry.part_of_speech || "",
        meanings: cleanMeanings(entry),
        examples: [],
        synonyms
      };
    }

    stage = "dictionary-lookup";
    const phrasal = phrasalVerbs[query];
    if (phrasal) {
      return res.status(200).json({ found: true, ...formatPhrasal(phrasal), relatedPhrasals: relatedPhrasals(query.split(" ")[0]) });
    }

    const english = formatEnglish(query);
    if (english) {
      return res.status(200).json({ found: true, ...english, relatedPhrasals: relatedPhrasals(query) });
    }

    let matches = turkishIndex[query] || turkishIndex[query.replace(/[.!?,;:]+$/g, "")];
    if (!matches) {
      const key = Object.keys(turkishIndex).find(k => normalize(k) === query);
      if (key) matches = turkishIndex[key];
    }

    if (Array.isArray(matches) && matches.length) {
      return res.status(200).json({
        found: true,
        word: rawQuery.trim(),
        direction: "tr-en",
        partOfSpeech: "",
        meanings: matches.slice(0, 30),
        examples: [],
        synonyms: [],
        relatedPhrasals: []
      });
    }

    const related = relatedPhrasals(query);
    if (related.length) {
      return res.status(200).json({ found: false, query: rawQuery.trim(), relatedPhrasals: related, message: "Bu fiille başlayan phrasal verb kalıpları bulundu." });
    }

    return res.status(200).json({ found: false, query: rawQuery.trim(), relatedPhrasals: [], message: "Bu kelime sözlük veri tabanında bulunamadı." });

  } catch (error) {
    console.error("LINGO_DICTIONARY_API_ERROR", { stage, message: error?.message, stack: error?.stack });
    return res.status(500).json({
      found: false,
      diagnostic: "LINGO_API_ERROR",
      stage,
      error: String(error?.message || error || "Unknown error")
    });
  }
};
