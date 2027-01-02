// LINGO word image lookup via Wikimedia Commons (no API key required).
module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const q = String(req.query.q || "").trim().slice(0, 80);
  if (!q) return res.status(400).json({ error: "q parameter is required" });
  try {
    const endpoint = new URL("https://commons.wikimedia.org/w/api.php");
    endpoint.search = new URLSearchParams({
      action: "query", generator: "search", gsrsearch: `filetype:bitmap ${q}`,
      gsrnamespace: "6", gsrlimit: "12", prop: "imageinfo",
      iiprop: "url|mime", iiurlwidth: "700", format: "json", origin: "*"
    }).toString();
    const response = await fetch(endpoint.toString(), {
      headers: { "Accept": "application/json", "User-Agent": "LINGO-Dictionary/1.0 (educational dictionary)" }
    });
    if (!response.ok) throw new Error(`Wikimedia returned ${response.status}`);
    const data = await response.json();
    const pages = Object.values(data.query?.pages || {});
    const candidate = pages.find(page => {
      const info = page.imageinfo?.[0];
      return info && /^image\/(jpeg|png|webp)$/i.test(info.mime || "") && (info.thumburl || info.url);
    });
    if (!candidate) return res.status(200).json({ found: false });
    const info = candidate.imageinfo[0];
    return res.status(200).json({ found: true, url: info.thumburl || info.url, title: candidate.title, source: "Wikimedia Commons" });
  } catch (error) {
    console.error("LINGO image lookup error:", error);
    return res.status(200).json({ found: false });
  }
};
