# Revive Tech · Web

Web estática (HTML + CSS + JS, sin dependencias) lista para GitHub Pages. Bilingüe ES/EN.

## Estructura
- `index.html`: la página
- `css/styles.css`: estilos y animaciones
- `js/config.js`: **tus datos de contacto (rellénalos)**
- `js/i18n.js`: todos los textos en español e inglés
- `js/main.js`: interacciones (idioma, sliders, barra de progreso, formulario…)
- `assets/`: logos e iconos

## Antes de publicar
1. Abre `js/config.js` y pon tu email, WhatsApp (ej. `34600123456`), Instagram y zona (aparecen en Contacto).
   Lo que dejes vacío no aparece en la web.
2. Para cambiar textos, edita `js/i18n.js` (cada texto existe en `es` y `en`).

## Verla en local
    cd ~/revive-tech-web && python3 -m http.server 8000
Abre http://localhost:8000 (añade `?lang=en` para forzar inglés).

## Publicar en GitHub Pages
1. Crea un repositorio público en github.com (ej. `revive-tech`).
2. En esta carpeta:

       git init -b main
       git add .
       git commit -m "Web de Revive Tech"
       git remote add origin https://github.com/TU_USUARIO/revive-tech.git
       git push -u origin main

3. En GitHub: Settings → Pages → Source: "Deploy from a branch" → `main` / `(root)` → Save.
4. En 1–2 minutos estará en `https://TU_USUARIO.github.io/revive-tech/`.

Dominio propio (ej. revivetech.es): cómpralo, añade un archivo `CNAME` con el dominio
y configura el DNS según la guía de GitHub Pages.
