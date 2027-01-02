// LINGO Visual Dictionary image lookup.
// Uses Wikimedia REST summary first, then MediaWiki search and Commons.
module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  res.setHeader("Access-Control-Allow-Origin", "*");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ found: false, error: "Method not allowed" });
  }

  const q = String((req.query && req.query.q) || "").trim().slice(0, 100);
  if (!q) return res.status(400).json({ found: false, error: "q parameter is required" });

  const headers = {
    "Accept": "application/json",
    "Api-User-Agent": "LINGO-Visual-Dictionary/2.0 (educational vocabulary website)",
    "User-Agent": "Mozilla/5.0 (compatible; LINGO-Visual-Dictionary/2.0; educational vocabulary website)"
  };
  const failures = [];

  async function getJson(url) {
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`Provider returned HTTP ${response.status}`);
    return response.json();
  }

  function sendImage(url, title, source) {
    return res.status(200).json({ found: true, url, title, source, query: q });
  }

  // 1) Exact Wikipedia article summary. This is the most reliable path for
  // straightforward concrete words such as apple, book, tree and car.
  try {
    const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(q.replace(/\s+/g, "_"))}`;
    const summary = await getJson(summaryUrl);
    const imageUrl = summary.thumbnail && summary.thumbnail.source;
    if (imageUrl) return sendImage(imageUrl, summary.title || q, "Wikipedia REST API");
    failures.push("Wikipedia summary returned no thumbnail");
  } catch (error) {
    failures.push(`Wikipedia summary: ${error.message}`);
  }

  // 2) Search Wikipedia pages and select a page with a thumbnail.
  try {
    const url = new URL("https://en.wikipedia.org/w/api.php");
    url.search = new URLSearchParams({
      action: "query", generator: "search", gsrsearch: q,
      gsrnamespace: "0", gsrlimit: "10", prop: "pageimages",
      piprop: "thumbnail", pithumbsize: "700", format: "json", origin: "*"
    }).toString();
    const data = await getJson(url.toString());
    const pages = Object.values((data.query && data.query.pages) || {});
    const withImage = pages.filter(page => page.thumbnail && page.thumbnail.source);
    const key = q.toLocaleLowerCase("en-US");
    const best = withImage.find(page => String(page.title || "").toLocaleLowerCase("en-US") === key)
      || withImage.find(page => String(page.title || "").toLocaleLowerCase("en-US").startsWith(key))
      || withImage[0];
    if (best) return sendImage(best.thumbnail.source, best.title, "Wikipedia Search API");
    failures.push(`Wikipedia search returned ${pages.length} pages, ${withImage.length} with images`);
  } catch (error) {
    failures.push(`Wikipedia search: ${error.message}`);
  }

  // 3) Wikimedia Commons fallback, restricted to actual raster image files.
  try {
    const searchUrl = new URL("https://commons.wikimedia.org/w/api.php");
    searchUrl.search = new URLSearchParams({
      action: "query", list: "search", srsearch: q,
      srnamespace: "6", srlimit: "15", format: "json"
    }).toString();
    const searchData = await getJson(searchUrl.toString());
    const titles = ((searchData.query && searchData.query.search) || []).map(item => item.title).filter(Boolean);
    if (titles.length) {
      const infoUrl = new URL("https://commons.wikimedia.org/w/api.php");
      infoUrl.search = new URLSearchParams({
        action: "query", titles: titles.join("|"), prop: "imageinfo",
        iiprop: "url|mime", iiurlwidth: "700", format: "json"
      }).toString();
      const infoData = await getJson(infoUrl.toString());
      const pages = Object.values((infoData.query && infoData.query.pages) || {});
      const candidate = pages.find(page => {
        const info = page.imageinfo && page.imageinfo[0];
        return info && /^image\/(jpeg|png|webp|gif)$/i.test(info.mime || "") && (info.thumburl || info.url);
      });
      if (candidate) {
        const info = candidate.imageinfo[0];
        return sendImage(info.thumburl || info.url, candidate.title, "Wikimedia Commons");
      }
    }
    failures.push(`Wikimedia Commons returned ${titles.length} file candidates`);
  } catch (error) {
    failures.push(`Wikimedia Commons: ${error.message}`);
  }

  // Return diagnostics so the actual provider failure is visible during testing.
  return res.status(200).json({ found: false, query: q, diagnostics: failures });
};
