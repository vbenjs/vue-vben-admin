---
'@vben/vite-config': patch
---

fix: bind the dev server to 127.0.0.1 unless VITE_DEV_HOST says otherwise; an empty VITE_DEV_HOST is treated as unset and a value exported in the shell wins over .env files
