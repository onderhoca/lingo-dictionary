
// LINGO dictionary API: case-safe English/Turkish lookup + phrasal verbs.
const dictionary = require("../lingo_dictionary_core.json");
const phrasalData = require("../phrasal_verbs.json");

function normalize(value) {
  return String(value || "")
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function cleanMeanings(entry) {
  const out = [];
  for (const sense of (entry.senses || [])) {
    for (const meaning of (sense.meanings || [])) {
      if (
        typeof meaning === "string" &&
        meaning.trim() &&
        !out.includes(meaning.trim())
      ) {
        out.push(meaning.trim());
      }
    }
  }
  return out;
}

const phrasalVerbs = phrasalData && phrasalData.entries &&
  typeof phrasalData.entries === "object"
  ? phrasalData.entries
  : phrasalData;

const phrasalLookup = new Map(
  Object.entries(phrasalVerbs || {}).map(([key, item]) => [
    normalize(key), item
  ])
);

const englishEntries = dictionary.english_entries || {};
const englishLookup = new Map();

// Soyadı ve özel ad kayıtlarını genel kelime aramasından çıkar.
for (const [key, item] of Object.entries(englishEntries)) {
  const partOfSpeech = String(
    item && item.part_of_speech || ""
  ).trim().toLocaleLowerCase("tr-TR");

  const meanings = cleanMeanings(item);

  const surnameOnly = meanings.length > 0 &&
    meanings.every(value =>
      /^(bir soyad[ıi]|soyadı|a surname|family name)$/i.test(
        value.trim()
      )
    );

  if (partOfSpeech === "özel ad" || surnameOnly) continue;

  const normalizedKey = normalize(key);

  if (!englishLookup.has(normalizedKey) || key === normalizedKey) {
    englishLookup.set(normalizedKey, { key, item });
  }
}

const turkishIndex = dictionary.turkish_to_english_index || {};

const turkishLookup = new Map(
  Object.entries(turkishIndex).map(([key, value]) => [
    normalize(key), value
  ])
);

function relatedPhrasals(query) {
  const q = normalize(query);
  if (!q || q.includes(" ")) return [];

  return Array.from(phrasalLookup.entries())
    .filter(([key]) => key.startsWith(q + " "))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, item]) => ({
      word: item.word || key,
      meanings: Array.isArray(item.meanings) ? item.meanings : []
    }));
}

function formatPhrasal(key, item) {
  return {
    word: item.word || key,
    direction: "en-tr",
    partOfSpeech: "Phrasal Verb",
    meanings: Array.isArray(item.meanings) ? item.meanings : [],
    examples: [],
    synonyms: [],
    isPhrasal: true
  };
}

function formatEnglish(word, entry) {
  return {
    word: entry.word || word,
    direction: "en-tr",
    partOfSpeech: entry.part_of_speech || "",
    meanings: cleanMeanings(entry),
    examples: [],
    synonyms: (entry.synonyms || [])
      .map(x => typeof x === "string" ? x : x.word)
      .filter(Boolean)
      .slice(0, 12)
  };
}

function formatTurkish(word, matches) {
  return {
    word,
    direction: "tr-en",
    partOfSpeech: "",
    meanings: Array.isArray(matches) ? matches.slice(0, 30) : [],
    examples: [],
    synonyms: []
  };
}

module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const rawQuery = typeof req.query.q === "string"
    ? req.query.q : "";

  const query = normalize(rawQuery);

  if (!query) {
    return res.status(400).json({
      error: "q parameter is required"
    });
  }

  if (query.length > 80) {
    return res.status(400).json({
      error: "Search term is too long"
    });
  }

  // 1. Tam phrasal verb araması.
  const phrasal = phrasalLookup.get(query);

  if (phrasal) {
    return res.status(200).json({
      found: true,
      ...formatPhrasal(query, phrasal),
      relatedPhrasals: relatedPhrasals(query.split(" ")[0]),
      dictionaryVersion: "lingo-phrasals-v3"
    });
  }

  // 2. Büyük-küçük harf duyarsız genel İngilizce araması.
  // Büyük harfle yazılması kelimeyi otomatik olarak özel ad yapmaz.
  const englishRecord = englishLookup.get(query);

  if (englishRecord) {
    return res.status(200).json({
      found: true,
      ...formatEnglish(englishRecord.key, englishRecord.item),
      relatedPhrasals: relatedPhrasals(query),
      dictionaryVersion: "lingo-core-v3"
    });
  }

  // 3. Türkçe-İngilizce ters arama.
  let matches = turkishLookup.get(query);

  if (!matches) {
    matches = turkishLookup.get(
      query.replace(/[.!?,;:]+$/g, "")
    );
  }

  if (matches && matches.length) {
    return res.status(200).json({
      found: true,
      ...formatTurkish(rawQuery.trim(), matches),
      relatedPhrasals: [],
      dictionaryVersion: "lingo-core-v3"
    });
  }

  // 4. Fiille başlayan phrasal verb kalıpları.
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
