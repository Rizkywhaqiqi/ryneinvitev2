// Search metadata uses public catalog rows only; private invitation pages retain share::page/noindex.
use crate::util::*;
use serde_json::Value;
use worker::*;

const PRODUCTION: &str = "https://ryneinvite.my.id";
const PAGES: &[(&str,&str,&str)] = &[
    ("/","Undangan Digital Pernikahan, Lamaran & Ulang Tahun | RyneInvite","Buat undangan digital yang personal dan elegan. Pilih desain, bagikan tautan tamu, kelola RSVP dan check-in QR sesuai paket."),
    ("/katalog","Katalog Undangan Digital | RyneInvite","Jelajahi desain undangan digital untuk pernikahan, lamaran dan ulang tahun. Coba pratinjau template sebelum membeli."),
    ("/harga","Harga & Paket Undangan Digital | RyneInvite","Bandingkan paket Essential, Alive dan Story. Pilih undangan digital sesuai kebutuhan, dengan RSVP dan fitur check-in QR pada paket yang mendukung."),
    ("/tentang","Tentang RyneInvite | Digital Atelier","RyneInvite membantu kamu merancang undangan digital dan mengelola acara dalam satu platform."),
    ("/faq","FAQ Undangan Digital | RyneInvite","Temukan jawaban seputar template undangan, RSVP, tiket QR, masa aktif dan pembayaran QRIS."),
    ("/kontak","Bantuan Pelanggan | RyneInvite","Informasi bantuan pelanggan RyneInvite, termasuk cara menghubungi tim tentang undangan dan pembayaran."),
    ("/syarat","Syarat Layanan | RyneInvite","Informasi syarat penggunaan layanan undangan digital RyneInvite."),
    ("/privasi","Kebijakan Privasi | RyneInvite","Informasi pengelolaan data dan privasi pengguna RyneInvite."),
    ("/referral","Program Referral | RyneInvite","Pelajari program referral RyneInvite dan cara pengelolaan tautan referral."),
];
fn escape(s:&str)->String {s.replace('&',"&amp;").replace('<',"&lt;").replace('>',"&gt;").replace('"',"&quot;").replace('\'',"&#39;")}
const CATALOG: &str = "SELECT t.slug,t.name,t.description FROM themes t JOIN template_versions v ON v.id=t.template_version_id JOIN event_categories c ON c.code=t.category_code WHERE c.active=1 AND v.status='approved' AND t.status='published'";
fn origin(env:&Env)->String {var(env,"PUBLIC_ORIGIN").trim_end_matches('/').to_string()}
fn production(env:&Env,req:&Request)->bool {origin(env)==PRODUCTION && req.url().ok().map(|u|u.origin().ascii_serialization()==PRODUCTION).unwrap_or(false)}
fn valid_slug(slug:&str)->bool {!slug.is_empty() && slug.len()<=120 && slug.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-')}
fn tags(url:&str,title:&str,desc:&str,indexable:bool)->String {let (url,title,desc)=(escape(url),escape(title),escape(desc)); format!("<title>{title}</title>\n<meta name=\"description\" content=\"{desc}\">\n<link rel=\"canonical\" href=\"{url}\">\n<meta name=\"robots\" content=\"{}\">\n<meta property=\"og:type\" content=\"website\">\n<meta property=\"og:locale\" content=\"id_ID\">\n<meta property=\"og:site_name\" content=\"RyneInvite\">\n<meta property=\"og:url\" content=\"{url}\">\n<meta property=\"og:title\" content=\"{title}\">\n<meta property=\"og:description\" content=\"{desc}\">",if indexable{"index, follow"}else{"noindex, follow"})}
pub fn handles(path:&str)->bool {path=="/robots.txt"||path=="/sitemap.xml"||PAGES.iter().any(|p|p.0==path.trim_end_matches('/') || (path=="/"&&p.0=="/"))||path.starts_with("/template/")}
pub async fn serve(env:&Env,req:Request)->Result<Response>{
    let path=req.path();
    let live=production(env,&req);
    if path=="/robots.txt" {
        let txt=if live {format!("User-agent: *\nAllow: /\nSitemap: {PRODUCTION}/sitemap.xml\n")}else{"User-agent: *\nDisallow: /\n".to_string()};
        let mut r=Response::ok(txt)?; r.headers_mut().set("content-type","text/plain; charset=utf-8")?;r.headers_mut().set("cache-control","public, max-age=300")?;return Ok(r)
    }
    if path=="/sitemap.xml" {
        if !live {return Response::error("Not found",404)}
        let mut urls=PAGES.iter().map(|p|p.0.to_string()).collect::<Vec<_>>();
        for v in q_all(&db(env)?,&format!("{CATALOG} ORDER BY t.slug"),&[]).await? {let slug=vs(&v,"slug");if valid_slug(&slug){urls.push(format!("/template/{slug}"));}}
        let mut xml=String::from("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">");
        for p in urls {xml.push_str(&format!("\n<url><loc>{}</loc></url>",escape(&format!("{PRODUCTION}{p}"))));}
        xml.push_str("\n</urlset>");
        let mut r=Response::ok(xml)?;r.headers_mut().set("content-type","application/xml; charset=utf-8")?;r.headers_mut().set("cache-control","public, max-age=300")?;return Ok(r)
    }
    let canonical_path=if path=="/" {"/"} else {path.trim_end_matches('/')};
    let mut found=true;
    let (title,desc)=if let Some((_,t,d))=PAGES.iter().find(|p|p.0==canonical_path){(t.to_string(),d.to_string())}else if let Some(slug)=canonical_path.strip_prefix("/template/"){
        let item:Option<Value>=if valid_slug(slug){q_one(&db(env)?,&format!("{CATALOG} AND t.slug=?"),&[s(slug)]).await?}else{None};
        match item {Some(v)=>{let name=vs(&v,"name");let description=vs(&v,"description");(format!("{name} — Template Undangan Digital | RyneInvite"),if description.trim().is_empty(){format!("Pratinjau desain undangan digital {name} di katalog RyneInvite.")}else{description.chars().take(180).collect()})},None=>{found=false;("Desain tidak ditemukan | RyneInvite".into(),"Jelajahi katalog desain undangan digital RyneInvite.".into())}}
    }else{found=false;("RyneInvite".into(),"Undangan digital premium.".into())};
    let mut shell=env.assets("ASSETS")?.fetch_request(Request::new(&format!("{}/",origin(env)),Method::Get)?).await?;
    let mut html=shell.text().await?;
    for (start,end) in [("<title>","</title>"),("<meta\n      name=\"description\"",">"),("<meta name=\"description\"",">")]{
        if let Some(i)=html.find(start){if let Some(n)=html[i..].find(end){html.replace_range(i..i+n+end.len(),"");}}
    }
    html=html.replacen("</head>",&format!("{}\n</head>",tags(&format!("{PRODUCTION}{canonical_path}"),&title,&desc,live&&found)),1);
    let fallback=format!("<noscript><main><h1>{}</h1><p>{}</p><nav><a href=\"/\">Beranda</a> · <a href=\"/katalog\">Katalog</a> · <a href=\"/harga\">Paket harga</a> · <a href=\"/faq\">FAQ</a></nav><p>Aktifkan JavaScript untuk melihat desain dan memesan undangan.</p></main></noscript>",escape(&title),escape(&desc));
    html=html.replacen("<div id=\"root\"></div>",&format!("<div id=\"root\"></div>{fallback}"),1);
    let mut r=Response::from_html(if req.method()==Method::Head {String::new()}else{html})?.with_status(if found {200}else{404});
    let h=r.headers_mut();h.set("cache-control","public, max-age=0, must-revalidate")?;h.set("x-content-type-options","nosniff")?;h.set("x-frame-options","DENY")?;h.set("referrer-policy","no-referrer")?;h.set("permissions-policy","camera=(self), microphone=(), geolocation=(), payment=(), usb=()")?;
    if !live||!found{h.set("x-robots-tag","noindex")?;}
    Ok(r)
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test] fn escapes_metadata(){let h=tags("https://ryneinvite.my.id/template/a","A & B <script>","\"description\"",true);assert!(h.contains("A &amp; B &lt;script&gt;"));assert!(!h.contains("<script>"));assert!(h.contains("&quot;description&quot;"));}
    #[test] fn only_public_routes(){assert!(handles("/harga"));assert!(handles("/"));assert!(!handles("/dashboard"));assert!(!handles("/u/example"));assert!(!valid_slug("../secret"));}
}
