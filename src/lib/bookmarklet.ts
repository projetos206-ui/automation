/**
 * Favorito "Enviar para curadoria".
 *
 * Roda na página de produto da Shopee que a própria usuária está vendo (sem robô,
 * sem senha guardada): lê título, preços, imagem e — se a página tiver — o vídeo do
 * produto, copia a URL do produto e abre o formulário "Adicionar oferta" já preenchido.
 *
 * Vídeo: só entra quando há um mp4 da Shopee na página (tag <video> ou arquivo já
 * carregado). A Shopee costuma carregar o vídeo só depois do play, então se ele não
 * vier, basta dar play no vídeo do produto e clicar no favorito de novo.
 *
 * O código fica em ES5 simples porque vira uma URL "javascript:".
 */
function bookmarkletSource(appOrigin: string) {
  return `(function(){
var APP=${JSON.stringify(appOrigin)};
if(!/(^|\\.)shopee\\.com\\.br$/.test(location.hostname)){alert("Abra a página de um produto na Shopee e clique de novo no favorito.");return;}
function meta(p){var m=document.querySelector('meta[property="'+p+'"],meta[name="'+p+'"]');return m&&m.content?m.content:"";}
function fixUrl(u){u=String(u||"");if(u.indexOf("//")===0)u="https:"+u;return u.replace(/^http:/,"https:");}
var title="",image="",price="",orig="";
var lds=document.querySelectorAll('script[type="application/ld+json"]');
for(var i=0;i<lds.length;i++){try{var j=JSON.parse(lds[i].textContent);var arr=[].concat(j);for(var k=0;k<arr.length;k++){var o=arr[k];if(o&&o["@type"]==="Product"){title=title||o.name||"";image=image||[].concat(o.image||[])[0]||"";var of=[].concat(o.offers||[])[0]||{};price=price||String(of.lowPrice||of.price||"");}}}catch(e){}}
function clean(t){return String(t||"").replace(/\\s+/g," ").replace(/\\s*\\|\\s*Shopee Brasil.*$/i,"").trim();}
function generic(t){return !t||/^Shopee( Brasil)?\\b|ofertas incr[ií]veis|melhores pre[cç]os/i.test(t);}
var cands=[title];var h1s=document.querySelectorAll("h1");for(var h=0;h<h1s.length;h++)cands.push(h1s[h].textContent);
cands.push(meta("og:title"),meta("twitter:title"),document.title);
title="";for(var ci=0;ci<cands.length;ci++){var ct=clean(cands[ci]);if(!generic(ct)&&ct.length>=3){title=ct;break;}}
function fullImg(u){return fixUrl(u).replace(/@resize_[^?#]*/,"").replace(/_tn(\\b|$)/,"");}
var best="",bestArea=0,nodes=document.querySelectorAll("img,div,picture source");
for(var n2=0;n2<nodes.length;n2++){var nd=nodes[n2],src="";
if(nd.tagName==="IMG")src=nd.currentSrc||nd.src;else if(nd.tagName==="SOURCE")src=(nd.srcset||"").split(" ")[0];else{var bg=nd.style&&nd.style.backgroundImage;if(bg&&bg.indexOf("susercontent")>-1){var mm=bg.match(/url\\(["']?([^"')]+)/);src=mm?mm[1]:"";}}
if(!src||src.indexOf("susercontent.com/file/")<0)continue;
var el2=nd.tagName==="SOURCE"?nd.parentElement:nd;var r=el2.getBoundingClientRect();var area=r.width*r.height;
if(area>bestArea&&r.width>=150){bestArea=area;best=src;}}
image=fullImg(best||image||meta("og:image"));
var re=/^R\\$\\s?(\\d{1,3}(\\.\\d{3})*(,\\d{2})?|\\d+(,\\d{2})?)$/;
function isStrike(el){for(var n=0;el&&n<3;n++,el=el.parentElement){if((getComputedStyle(el).textDecorationLine||"").indexOf("line-through")>-1)return true;}return false;}
var cur=[],old=[],els=document.querySelectorAll("div,span,s,del");
for(var x=0;x<els.length&&cur.length+old.length<12;x++){var el=els[x];var t=(el.textContent||"").replace(/\\s+/g," ").trim();if(t.length>20||!re.test(t))continue;var inner=false;for(var c=0;c<el.children.length;c++){if(re.test((el.children[c].textContent||"").replace(/\\s+/g," ").trim())){inner=true;break;}}if(inner)continue;var v=t.replace(/^R\\$\\s?/,"");(isStrike(el)?old:cur).push(v);}
if(cur.length)price=cur[0];
if(old.length)orig=old[0];
function isVid(u){return /^https:\\/\\/[^\\/?#]*(susercontent\\.com|shopee\\.com\\.br)\\/[^?#]*(\\.mp4|\\/mms\\/)/i.test(u||"")&&!/\\.m3u8/i.test(u);}
var video="",vs=document.querySelectorAll("video,video source");
for(var vi=0;vi<vs.length&&!video;vi++){var vu=fixUrl(vs[vi].currentSrc||vs[vi].src||vs[vi].getAttribute("src"));if(isVid(vu))video=vu;}
if(!video&&window.performance&&performance.getEntriesByType){var rs=performance.getEntriesByType("resource");for(var ri=rs.length-1;ri>=0;ri--){var rn=fixUrl(rs[ri].name);if(isVid(rn)){video=rn;break;}}}
var productUrl=location.origin+location.pathname;
try{navigator.clipboard.writeText(productUrl);}catch(e){}
var q="add=1&title="+encodeURIComponent(title)+"&price="+encodeURIComponent(price)+"&originalPrice="+encodeURIComponent(orig)+"&imageUrl="+encodeURIComponent(image)+"&productUrl="+encodeURIComponent(productUrl)+(video?"&videoUrl="+encodeURIComponent(video):"");
window.open(APP+"/dashboard/ofertas?"+q,"_blank");
})();`;
}

export function buildBookmarklet(appOrigin: string) {
  return "javascript:" + encodeURIComponent(bookmarkletSource(appOrigin));
}

/** Exposto para testes: o mesmo código, sem o prefixo "javascript:". */
export const __bookmarkletSourceForTests = bookmarkletSource;

export type BookmarkletPrefill = {
  title?: string;
  price?: string;
  originalPrice?: string;
  imageUrl?: string;
  productUrl?: string;
  /** mp4 do produto, só quando a página tinha um. */
  videoUrl?: string;
};

/** Lê os dados enviados pelo favorito na URL (?add=1&...). */
export function readBookmarkletPrefill(search: string): BookmarkletPrefill | null {
  const sp = new URLSearchParams(search);
  if (sp.get("add") !== "1") return null;
  const get = (k: string) => sp.get(k)?.trim() || undefined;
  return {
    title: get("title")?.slice(0, 300),
    price: get("price"),
    originalPrice: get("originalPrice"),
    imageUrl: get("imageUrl"),
    productUrl: get("productUrl"),
    videoUrl: get("videoUrl"),
  };
}
