// Vorschläge beim Tippen aus den mitgelieferten Listen (assets/listen, gebaut von werkzeug/suchlisten.py).
// Sie enthalten den ganzen Bestand in fester Reihenfolge und verraten deshalb nichts über die laufende Frage.
export const MAX=5;
const norm=t=>String(t||"").toLowerCase().replace(/ä/g,"ae").replace(/ö/g,"oe").replace(/ü/g,"ue").replace(/ß/g,"ss").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/['’.!?]/g,"").replace(/[^a-z0-9$]+/g," ").trim();
const eng=t=>norm(t).replace(/ /g,"");
const listen={};
function lade(name){
return listen[name]??=fetch(`assets/listen/${name}.txt`).then(r=>{if(!r.ok)throw new Error("Liste fehlt: "+r.status);return r.text()})
.then(t=>t.trim().split("\n").map(z=>{const[title,artist]=z.split("\t");return{title,artist,t:" "+norm(title),te:eng(title),a:" "+norm(artist)}}))
.catch(e=>{delete listen[name];throw e});
}
export function ladeListe(name){lade(name).catch(()=>{})}

// Ein Tippfehler ist erlaubt, sobald vier Buchstaben da sind
function fastAnfang(q,wort){
if(q.length<4)return false;
for(let l=q.length-1;l<=q.length+1;l++){
const w=wort.slice(0,l);if(w.length<l)continue;
let i=0,a=q.length,b=w.length;
while(i<a&&i<b&&q[i]===w[i])i++;
while(a>i&&b>i&&q[a-1]===w[b-1]){a--;b--}
if(a-i<=1&&b-i<=1)return true;
}
return false;
}

export async function sucheRapper(begriff){
const alle=await lade("rapper"),q=norm(begriff),e=eng(begriff);
if(e.length<2)return[];
let t=alle.filter(x=>x.te.startsWith(e));
t=t.concat(alle.filter(x=>!t.includes(x)&&x.t.includes(" "+q)));
if(!t.length)t=alle.filter(x=>fastAnfang(e,x.te)||x.t.trim().split(" ").some(w=>fastAnfang(e,w)));
return t.slice(0,MAX).map(x=>({title:x.title}));
}

// Titel zuerst. Songs eines Künstlers nur, wenn es mehrere davon gibt, sonst wäre der Künstler schon die Lösung
export async function sucheSongliste(begriff){
const alle=await lade("songs"),q=norm(begriff),e=eng(begriff);
if(e.length<2)return[];
let t=alle.filter(x=>x.te.startsWith(e));
if(t.length<MAX)t=t.concat(alle.filter(x=>!t.includes(x)&&x.t.includes(" "+q)));
if(t.length<MAX){
const woerter=q.split(" "),k=alle.filter(x=>!t.includes(x)&&woerter.every(w=>(x.a+x.t).includes(" "+w)));
if(k.length>=4||woerter.length>1&&k.some(x=>!x.a.includes(" "+q)))t=t.concat(k);
}
if(!t.length)t=alle.filter(x=>fastAnfang(e,x.te));
return t.slice(0,MAX).map(({title,artist})=>({title,artist}));
}
