# Fremde Bibliotheken

`supabase.js` ist `@supabase/supabase-js` 2.121.0 als eine Datei. Sie liegt hier statt auf einem CDN,
damit das Spiel nicht von einem weiteren Server abhängt und sich die Version nie von selbst ändert.

Neu bauen:

    npm i @supabase/supabase-js@2.121.0 esbuild
    echo 'export{createClient}from"@supabase/supabase-js"' > e.js
    npx esbuild e.js --bundle --minify --format=esm --platform=browser --target=es2020,safari14 --legal-comments=none --outfile=supabase.js
