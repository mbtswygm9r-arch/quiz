# Baut die Vorschlagslisten fürs Handy aus den Song-Metadaten (Sicherung als JSON, siehe Tabelle song_metadata):
#   python3 werkzeug/suchlisten.py song-metadaten.json
# Ergebnis: assets/listen/songs.txt (Titel, Tab, Künstler) und assets/listen/rapper.txt, Bekannte zuerst.
# Beide Listen enthalten den ganzen Bestand und sagen deshalb nichts über die laufende Frage. Neue Songs, die hier
# noch fehlen, findet das Handy weiter über Deezer.
import collections,json,pathlib,re,sys
ZIEL=pathlib.Path(__file__).resolve().parent.parent/"assets/listen"
# Namen aus den Rapzitaten, die die Regel unten sonst nicht findet
DAZU=["B-Tight","Fler","Kitty Kat","Lady Bitch Ray","Tic Tac Toe","Der Tobi & Das Bo"]
RAUS=re.compile(r"\b(seeed|fettes brot|fantastischen vier|fanta ?4)\b",re.I)
ohne=lambda t:re.sub(r"\s*[(\[][^)\]]*[)\]]","",t).strip() or t.strip()
norm=lambda t:re.sub(r"[^a-z0-9]+","",t.lower().replace("ä","ae").replace("ö","oe").replace("ü","ue").replace("ß","ss"))or t.lower()
songs=[s for s in json.load(open(sys.argv[1])) if not RAUS.search(s["artist"])]
songs.sort(key=lambda s:(-(s["deezer_rank"] or 0),s["title"]))
zeilen={}
for s in songs:zeilen.setdefault((norm(ohne(s["title"])),norm(s["artist"])),f'{ohne(s["title"])}\t{s["artist"].strip()}')
rang=collections.Counter();zahl=collections.Counter()
for s in songs:rang[s["artist"]]+=s["deezer_rank"] or 0;zahl[s["artist"]]+=1
# Feste Duos bleiben. Gemeinsame Songs von Leuten, die auch einzeln dabei sind, sind keine eigenen Rapper
teile=lambda a:[t for t in re.split(r"\s*(?:[,&]|\bfeat\.?|\bfeaturing\b|\bvs\.?)\s*",a,flags=re.I) if t]
einzeln={norm(a) for a in rang if len(teile(a))==1}|{norm(n) for n in DAZU}
namen=[a for a,_ in rang.most_common() if len(teile(a))==1 or zahl[a]>=3 and not any(norm(t) in einzeln for t in teile(a))]
namen[60:60]=[n for n in DAZU if n not in namen]
(ZIEL/"songs.txt").write_text("\n".join(zeilen.values())+"\n")
(ZIEL/"rapper.txt").write_text("\n".join(namen)+"\n")
print(len(zeilen),"Songs,",len(namen),"Namen")
