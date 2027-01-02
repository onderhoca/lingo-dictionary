// LINGO Visual Dictionary image lookup.
// Searches Wikimedia Commons first, then Wikipedia page thumbnails.
module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const q = String(req.query.q || "").trim().slice(0, 100);
  if (!q) return res.status(400).json({ found: false, error: "q parameter is required" });

  const headers = {
    "Accept": "application/json",
    "User-Agent": "LINGO-Dictionary/1.1 (educational dictionary; image lookup)"
  };

  try {
    // Use list=search, then request imageinfo for the matching file pages.
    const searchUrl = new URL("https://commons.wikimedia.org/w/api.php");
    searchUrl.search = new URLSearchParams({
      action: "query",
      list: "search",
      srsearch: `filetype:bitmap ${q}`,
      srnamespace: "6",
      srlimit: "20",
      format: "json"
    }).toString();

    const searchResponse = await fetch(searchUrl.toString(), { headers });
    if (!searchResponse.ok) throw new Error(`Commons search returned ${searchResponse.status}`);
    const searchData = await searchResponse.json();
    const titles = (searchData.query?.search || []).map(item => item.title).filter(Boolean);

    if (titles.length) {
      const infoUrl = new URL("https://commons.wikimedia.org/w/api.php");
      infoUrl.search = new URLSearchParams({
        action: "query",
        titles: titles.join("|"),
        prop: "imageinfo",
        iiprop: "url|mime",
        iiurlwidth: "700",
        format: "json"
      }).toString();

      const infoResponse = await fetch(infoUrl.toString(), { headers });
      if (!infoResponse.ok) throw new Error(`Commons image lookup returned ${infoResponse.status}`);
      const infoData = await infoResponse.json();
      const pages = Object.values(infoData.query?.pages || {});
      const candidate = pages.find(page => {
        const info = page.imageinfo?.[0];
        return info && /^image\/(jpeg|png|webp)$/i.test(info.mime || "") && (info.thumburl || info.url);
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

    // Fallback: use the matching English Wikipedia page's lead image.
    const wikiUrl = new URL(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(q.replace(/\s+/g, "_"))}`);
    const wikiResponse = await fetch(wikiUrl.toString(), { headers });
    if (wikiResponse.ok) {
      const wikiData = await wikiResponse.json();
      const imageUrl = wikiData.thumbnail?.source || wikiData.originalimage?.source;
      if (imageUrl) {
        return res.status(200).json({
          found: true,
          url: imageUrl,
          title: wikiData.title || q,
          source: "Wikipedia"
        });
      }
    }

    return res.status(200).json({ found: false });
  } catch (error) {
    console.error("LINGO image lookup error:", error);
    return res.status(200).json({ found: false, error: "Image lookup temporarily unavailable" });
  }
};
