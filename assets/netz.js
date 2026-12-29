// Fehlermeldungen des Browsers bei Funkloch oder WLAN-Aussetzer verständlich machen
export const istNetzfehler=e=>/fetch|network|load failed/i.test(e?.message??"");
export const fehlertext=e=>istNetzfehler(e)?"Keine Verbindung. Bitte nochmal versuchen.":e?.message??"Unbekannter Fehler";
