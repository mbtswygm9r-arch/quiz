// Fehlermeldungen des Browsers bei Funkloch oder WLAN-Aussetzer verständlich machen
export const fehlertext=e=>/fetch|network|load failed/i.test(e?.message??"")?"Keine Verbindung. Bitte nochmal versuchen.":e?.message??"Unbekannter Fehler";
