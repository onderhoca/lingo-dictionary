// LINGO Visual Dictionary image lookup.
// Uses Wikipedia's page-image API as the primary source, then Wikimedia Commons.
module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
  res.setHeader("Access-Control-Allow-Origin", "*");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ found: false, error: "Method not allowed" });
  }

  const q = String((req.query && req.query.q) || "").trim().slice(0, 100);
  if (!q) return res.status(400).json({ found: false, error: "q parameter is required" });

  const headers = {
    "Accept": "application/json",
    "User-Agent": "LINGO-Visual-Dictionary/1.2 (educational vocabulary website)"
  };

  async function getJson(url) {
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`Image provider returned ${response.status}`);
    return response.json();
  }

  try {
    // 1) Search English Wikipedia for an article with a lead image.
    // Adding the term itself keeps exact-title matches high in the results.
    const wikiSearch = new URL("https://en.wikipedia.org/w/api.php");
    wikiSearch.search = new URLSearchParams({
      action: "query",
      generator: "search",
      gsrsearch: q,
      gsrnamespace: "0",
      gsrlimit: "8",
      prop: "pageimages",
      piprop: "thumbnail",
      pithumbsize: "700",
      format: "json",
      origin: "*"
    }).toString();

    try {
      const wikiData = await getJson(wikiSearch.toString());
      const pages = Object.values((wikiData.query && wikiData.query.pages) || {});
      // Prefer a title that begins with the searched term and has a usable thumbnail.
      const normalized = q.toLowerCase();
      const withImage = pages.filter(p => p.thumbnail && p.thumbnail.source);
      const best = withImage.find(p => String(p.title || "").toLowerCase() === normalized)
        || withImage.find(p => String(p.title || "").toLowerCase().startsWith(normalized))
        || withImage[0];
      if (best) {
        return res.status(200).json({
          found: true,
          url: best.thumbnail.source,
          title: best.title,
          source: "Wikipedia"
        });
      }
    } catch (wikiError) {
      console.warn("LINGO Wikipedia image lookup failed:", wikiError.message);
    }

    // 2) Fallback to Wikimedia Commons file search.
    const commonsSearch = new URL("https://commons.wikimedia.org/w/api.php");
    commonsSearch.search = new URLSearchParams({
      action: "query",
      list: "search",
      srsearch: q,
      srnamespace: "6",
      srlimit: "12",
      format: "json",
      origin: "*"
    }).toString();

    const commonsData = await getJson(commonsSearch.toString());
    const titles = ((commonsData.query && commonsData.query.search) || [])
      .map(item => item.title).filter(Boolean);

    if (titles.length) {
      const infoUrl = new URL("https://commons.wikimedia.org/w/api.php");
      infoUrl.search = new URLSearchParams({
        action: "query",
        titles: titles.join("|"),
        prop: "imageinfo",
        iiprop: "url|mime",
        iiurlwidth: "700",
        format: "json",
        origin: "*"
      }).toString();

      const infoData = await getJson(infoUrl.toString());
      const pages = Object.values((infoData.query && infoData.query.pages) || {});
      const candidate = pages.find(page => {
        const info = page.imageinfo && page.imageinfo[0];
        return info && /^image\/(jpeg|png|webp|gif)$/i.test(info.mime || "") && (info.thumburl || info.url);
      });
      if (candidate) {
        const info = candidate.imageinfo[0];
        return res.status(200).json({
          found: true,
          url: info.thumburl || info.url,
          title: candidate.title,
          source: "Wikimedia Commons"
        });
      }
    }

    return res.status(200).json({ found: false, query: q });
  } catch (error) {
    console.error("LINGO image lookup error:", error);
    return res.status(200).json({ found: false, error: error.message });
  }
};
