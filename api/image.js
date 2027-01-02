// LINGO meaning-first visual lookup. Never force a result when the concept is ambiguous.
module.exports = async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method !== "GET") { res.setHeader("Allow","GET"); return res.status(405).json({found:false,error:"Method not allowed"}); }

  const q=String((req.query&&req.query.q)||"").trim().slice(0,100);
  const meaning=String((req.query&&req.query.meaning)||"").trim().slice(0,120);
  if(!q&&!meaning)return res.status(400).json({found:false,error:"q or meaning is required"});

  // Common Turkish first-sense equivalents used to search Commons by concept, not names.
  const translations={
    "çalı":"shrub plant","çalı, çalılık":"shrub plant","elma":"apple fruit",
    "inek":"cow animal","sığır":"cattle cow","musluk":"water tap faucet",
    "nehir":"river","banka":"bank building finance","yarasa":"bat animal",
    "gül":"rose flower","kaz":"goose bird","armut":"pear fruit",
    "ağaç":"tree","kuş":"bird","köpek":"dog","kedi":"cat",
    "ev":"house building","araba":"car vehicle","kitap":"book"
  };
  const key=meaning.toLocaleLowerCase("tr-TR").split(/[;,]/)[0].trim();
  const concept=translations[key]||meaning||q;
  const headers={"Accept":"application/json","User-Agent":"LINGO-Visual-Dictionary/2.0 (educational vocabulary website)"};
  async function getJson(url){const r=await fetch(url,{headers});if(!r.ok)throw new Error("Provider "+r.status);return r.json();}
  try{
    // Search Commons with the first Turkish meaning translated to a visual concept.
    const search=new URL("https://commons.wikimedia.org/w/api.php");
    search.search=new URLSearchParams({action:"query",list:"search",srsearch:concept,srnamespace:"6",srlimit:"20",format:"json",origin:"*"}).toString();
    const data=await getJson(search.toString());
    const titles=(data.query?.search||[]).map(x=>x.title).filter(Boolean);
    if(titles.length){
      const info=new URL("https://commons.wikimedia.org/w/api.php");
      info.search=new URLSearchParams({action:"query",titles:titles.join("|"),prop:"imageinfo",iiprop:"url|mime",iiurlwidth:"500",format:"json",origin:"*"}).toString();
      const details=await getJson(info.toString());
      const pages=Object.values(details.query?.pages||{});
      const usable=pages.filter(p=>{
        const i=p.imageinfo?.[0], title=String(p.title||"").toLowerCase();
        if(!i||!/^image\/(jpeg|png|webp)$/i.test(i.mime||""))return false;
        if(/portrait|politician|president|person|headshot|official portrait|george.?bush/i.test(title))return false;
        return true;
      });
      if(usable.length){
        const best=usable[0],i=best.imageinfo[0];
        return res.status(200).json({found:true,url:i.thumburl||i.url,title:best.title,source:"Wikimedia Commons",concept});
      }
    }
    // Conservative fallback: only use Wikipedia when meaning is absent or the article title
    // clearly describes the requested concept. Otherwise return no image instead of a namesake.
    if(!meaning){
      const wiki=new URL("https://en.wikipedia.org/w/api.php");
      wiki.search=new URLSearchParams({action:"query",generator:"search",gsrsearch:q,gsrnamespace:"0",gsrlimit:"8",prop:"pageimages",piprop:"thumbnail",pithumbsize:"500",format:"json",origin:"*"}).toString();
      const wd=await getJson(wiki.toString());
      const pages=Object.values(wd.query?.pages||{}).filter(p=>p.thumbnail?.source);
      const best=pages.find(p=>String(p.title||"").toLowerCase()===q.toLowerCase()&&!/disambiguation/i.test(p.title||""));
      if(best)return res.status(200).json({found:true,url:best.thumbnail.source,title:best.title,source:"Wikipedia"});
    }
    return res.status(200).json({found:false,query:q,meaning,concept,reason:"No sufficiently relevant concept image found"});
  }catch(error){
    console.error("LINGO meaning image lookup:",error);
    return res.status(200).json({found:false,query:q,meaning,error:error.message});
  }
};
