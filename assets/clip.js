// Kurze Song-Ausschnitte exakt abspielen (TV und Admin-Vorschau).
// Ein <audio>-Element startet und stoppt zu ungenau für kurze Ausschnitte, deshalb Web Audio:
// Vorschau laden, dekodieren und auf das Sample genau abspielen.

// Songraten: Ausschnitt je Stufe in Sekunden
export const STEP_S=[0.5,2,8,15];
export const sek=s=>String(s).replace(".",",")+" s";

let ctx=null,quelle=null,lauf=0;
const puffer=new Map();
function kontext(){return ctx??=new (window.AudioContext||window.webkitAudioContext)()}

export function ladeClip(url){
if(!puffer.has(url)){
const p=fetch(url).then(r=>{if(!r.ok)throw new Error("Vorschau nicht ladbar ("+r.status+")");return r.arrayBuffer()}).then(b=>kontext().decodeAudioData(b));
p.catch(()=>puffer.delete(url));
puffer.set(url,p);
}
return puffer.get(url);
}

// Stille am Anfang überspringen, sonst wäre der erste Ausschnitt stumm
function hoerbarAb(buf,start){
const d=buf.getChannelData(0),n=Math.floor(buf.sampleRate/100);
const bis=Math.min(d.length-n,Math.floor((start+5)*buf.sampleRate));
for(let i=Math.floor(start*buf.sampleRate);i<bis;i+=n){
let e=0;for(let k=i;k<i+n;k++)e+=d[k]*d[k];
if(Math.sqrt(e/n)>.02)return i/buf.sampleRate;
}
return start;
}

export function stoppeClip(){lauf++;if(quelle){try{quelle.stop()}catch(e){}quelle=null}}

// Spielt dur Sekunden ab start, nach vorlauf Millisekunden.
// Ergebnis: true = läuft, false = inzwischen abgebrochen. Fehler "blockiert", wenn der Browser Ton sperrt.
export async function spieleClip(url,start,dur,vorlauf=0){
stoppeClip();const my=lauf;
const c=kontext();
const [buf]=await Promise.all([ladeClip(url),new Promise(r=>setTimeout(r,vorlauf))]);
if(my!==lauf)return false;
if(c.state!=="running"){
await Promise.race([c.resume(),new Promise(r=>setTimeout(r,600))]);
if(my!==lauf)return false;
if(c.state!=="running")throw new Error("blockiert");
}
const ab=hoerbarAb(buf,start),t=c.currentTime+.03,blende=.004;
const s=c.createBufferSource(),g=c.createGain();
s.buffer=buf;s.connect(g).connect(c.destination);
// winzige Blenden gegen Knackser
g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(1,t+blende);
g.gain.setValueAtTime(1,t+dur-blende);g.gain.linearRampToValueAtTime(0,t+dur);
s.start(t,ab,dur);quelle=s;
return true;
}
