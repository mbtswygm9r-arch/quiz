// Die zehn Figuren. Größe und Lage je Figur stehen in style.css ([data-figur]).
export const FIGUREN={a:"Mic",b:"Kette",c:"Zeit",d:"Ohr",e:"Baggy",f:"Vinyl",g:"Cup",h:"Tape",i:"Tag",j:"Bucket"};
// Wer nichts wählt, bekommt die nächste freie Figur: erst die Standardcrew, dann der Rest
export const REIHENFOLGE=["a","b","i","j","c","d","e","f","g","h"];
export const bild=(figur,seite)=>`assets/bilder/figur-${figur}-${seite}.webp`;
// Beide Ansichten vorab laden und dekodieren, damit beim Umdrehen und Auswählen nichts flackert
export const ladeVor=()=>REIHENFOLGE.flatMap(f=>["hinten","vorn"].map(seite=>{const b=new Image();b.src=bild(f,seite);b.decode().catch(()=>{});return b}));

// Auswahl auf dem Handy. Der Fernseher vergibt die Figuren und meldet den Stand über den
// Steuerkanal: "figur?" fragt danach, "figur" wünscht eine, "figuren" ist die Antwort {Spieler-ID: Figur}.
export function figurenwahl(box,kanal,spielerId){
let stand=null,wunsch=null;
const sende=payload=>kanal.send({type:"broadcast",event:"control",payload});
const knoepfe=Object.entries(FIGUREN).map(([id,name])=>{
const b=document.createElement("button"),img=document.createElement("img"),text=document.createElement("span");
b.type="button";b.dataset.figur=id;b.disabled=true;img.src=bild(id,"vorn");img.alt="";text.textContent=name;b.append(img,text);
b.onclick=()=>{wunsch=id;zeige();frage()};
return b;
});
box.replaceChildren(...knoepfe);
function zeige(){
const meine=wunsch??stand?.[spielerId],weg=new Set(Object.entries(stand??{}).filter(([id])=>id!==spielerId).map(([,f])=>f));
for(const b of knoepfe){b.disabled=!stand||weg.has(b.dataset.figur);b.classList.toggle("vergeben",weg.has(b.dataset.figur));b.setAttribute("aria-pressed",b.dataset.figur===meine)}
}
function frage(){sende(wunsch?{action:"figur",spieler:spielerId,figur:wunsch}:{action:"figur?"})}
return{
frage,
// Solange der Fernseher nicht geantwortet hat, in Abständen nachfragen
nachfassen(){if(!stand||wunsch)frage()},
empfange(payload){
if(payload.action!=="figuren")return;
stand=payload.figuren;
if(wunsch&&(stand[spielerId]===wunsch||Object.values(stand).includes(wunsch)))wunsch=null;
zeige();
}
};
}
