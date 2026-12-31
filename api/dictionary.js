
// LINGO dictionary API: English/Turkish lookup + phrasal-verb discovery.

const dictionary = require("../lingo_dictionary_core.json");
const phrasalVerbs = require("../phrasal_verbs.json");

function normalize(value) {
  return String(value || "")
    .normalize("NFC")
    .trim()
    .toLocaleLowerCase("tr-TR")
    .replace(/\s+/g, " ");
}

function cleanMeanings(entry) {
  const out = [];

  for (const sense of (entry?.senses || [])) {
    for (const meaning of (sense?.meanings || [])) {
      if (meaning && !out.includes(meaning)) {
        out.push(meaning);
      }
    }
  }

  return out;
}

function relatedPhrasals(query) {
  const q = normalize(query);

  if (!q || q.includes(" ")) return [];

  return Object.values(phrasalVerbs)
    .filter(item =>
      item &&
      typeof item.word === "string" &&
      item.word.toLocaleLowerCase("tr-TR").startsWith(q + " ")
    )
    .sort((a, b) => a.word.localeCompare(b.word))
    .map(item => ({
      word: item.word,
      meanings: Array.isArray(item.meanings) ? item.meanings : []
    }));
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

function cleanExamples(entry) {
  const out = [];
  for (const sense of (entry?.senses || [])) {
    const source = Array.isArray(sense?.examples_source) ? sense.examples_source : [];
    for (let i = 0; i < source.length; i++) {
      const first = source[i];
      if (typeof first !== "string" || !first.trim()) continue;
      const second = source[i + 1];
      // When the source stores an English sentence followed by its Turkish translation,
      // keep the pair together; otherwise preserve the English example with an empty translation.
      const hasTurkishTranslation = typeof second === "string" && /[çğıöşüİ]/i.test(second);
      out.push(hasTurkishTranslation ? [first, second] : [first, ""]);
      if (hasTurkishTranslation) i++;
      if (out.length >= 8) return out;
    }
  }
  return out;
}

function formatEnglish(word) {
  const entry = dictionary.english_entries?.[word];

  if (!entry) return null;

  return {
    word: entry.word || word,
    direction: "en-tr",
    partOfSpeech: entry.part_of_speech || "",
    meanings: cleanMeanings(entry),
    examples: cleanExamples(entry),
    synonyms: (Array.isArray(entry.synonyms) ? entry.synonyms : [])
      .map(x => typeof x === "string" ? x : x?.word)
      .filter(Boolean)
      .slice(0, 12)
  };
}

function synonymsForEnglishMatches(matches) {
  const englishEntries = dictionary.english_entries || {};
  const out = [];
  for (const match of matches) {
    const key = normalize(match);
    let entry = englishEntries[key];
    if (!entry) {
      const foundKey = Object.keys(englishEntries).find(k => normalize(k) === key);
      if (foundKey) entry = englishEntries[foundKey];
    }
    for (const item of (Array.isArray(entry?.synonyms) ? entry.synonyms : [])) {
      const synonym = typeof item === "string" ? item : item?.word;
      if (typeof synonym === "string" && synonym.trim() && !out.includes(synonym.trim())) out.push(synonym.trim());
    }
  }
  return out.slice(0, 12);
}

function formatTurkish(word, matches) {
  return {
    word,
    direction: "tr-en",
    partOfSpeech: "",
    meanings: matches.slice(0, 30),
    examples: [],
    synonyms: synonymsForEnglishMatches(matches)
  };
}

module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader(
    "Cache-Control",
    "public, s-maxage=3600, stale-while-revalidate=86400"
  );

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const rawQuery = typeof req.query.q === "string" ? req.query.q : "";
  const query = normalize(rawQuery);

  if (!query) {
    return res.status(400).json({ error: "q parameter is required" });
  }

  if (query.length > 80) {
    return res.status(400).json({ error: "Search term is too long" });
  }

  // Exact phrasal-verb lookup.
  const phrasal = phrasalVerbs[query];

  if (phrasal) {
    return res.status(200).json({
      found: true,
      ...formatPhrasal(phrasal),
      relatedPhrasals: relatedPhrasals(query.split(" ")[0])
    });
  }

  // Exact English headword lookup.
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

  let matches =
    index[query] ||
    index[query.replace(/[.!?,;:]+$/g, "")];

  if (!matches) {
    const key = Object.keys(index).find(
      k => normalize(k) === query
    );

    if (key) matches = index[key];
  }

  if (Array.isArray(matches) && matches.length) {
    return res.status(200).json({
      found: true,
      ...formatTurkish(rawQuery.trim(), matches),
      relatedPhrasals: []
    });
  }

  // Show phrasal-verb family even if the base verb
  // is not a standalone dictionary headword.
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
