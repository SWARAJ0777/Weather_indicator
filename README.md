# 🌤️ Isobar — Weather Intelligence Platform
 
A premium, portfolio-grade weather dashboard with a glassmorphism UI, real-time forecasts, air quality tracking, interactive analytics, and AI-style smart insights. Ships as two parallel implementations — a static JS/HTML Progressive Web App and a Python/Streamlit app — both powered by the free, key-free [Open-Meteo](https://open-meteo.com) API.
 
> Isobar is a premium weather intelligence platform delivering real-time conditions, 16-day forecasts, AQI and UV tracking, and AI-style insights. It features a glassmorphism UI, dynamic weather-reactive backgrounds, interactive analytics charts, and full offline PWA support, built as a JS app and a Streamlit deployment, powered via Open-Meteo API.
 
---
 
## ✨ Features
 
- **Real-time weather** — current temperature, feels-like, humidity, wind, pressure, visibility, cloud cover
- **Forecasts** — 48-hour hourly outlook and 7 / 14 / 16-day daily forecast with expandable detail rows
- **Air Quality Index (AQI)** — current US AQI plus a 24-hour trend chart
- **UV Index & sun times** — daily UV max, sunrise and sunset
- **Dynamic weather-reactive backgrounds** — sun glow, drifting clouds, rain, snow, lightning, and stars rendered live based on actual conditions
- **Interactive analytics** — temperature trend, precipitation probability, wind speed, and AQI charts
- **Smart insights** — rule-based clothing, activity, health, travel, and gardening recommendations plus a yesterday-vs-today comparison
- **Locations** — city search with autocomplete, geolocation detection, favorites, and recent-search history
- **Derived weather advisories** — local threshold-based warnings for heavy rain, high wind, storms, extreme UV, and poor air quality (not an official alerts feed)
- **Personalization** — °C/°F and km/h/mph unit toggle, light/dark theme
- **PWA support** *(JS version)* — installable, with offline caching for recently viewed locations via a service worker
- **Print-to-PDF report** — quick downloadable summary via the browser print dialog
---
 
## 🗂️ Project Structure
 
This project ships as two independent, fully-functional implementations of the same product.
 
### 1. Web App (HTML / CSS / JavaScript / PWA)
```
isobar-weather-app/
├── index.html        # App markup, PWA meta tags
├── style.css          # Glassmorphism design system, light/dark themes, animations
├── app.js              # Modular app logic (Utils, WCode, CacheStore, Store, Api, Sky, Charts, UI, App)
├── manifest.json    # PWA manifest (installability)
├── sw.js                # Service worker (app-shell + offline API caching)
├── icon-192.png      # App icon
└── icon-512.png      # App icon
```
 
### 2. Streamlit App (Python)
```
streamlit_app.py     # Single-file Streamlit application
requirements.txt    # Python dependencies
```
 
---
 
## 🛠️ Tech Stack
 
| Layer            | Web App                          | Streamlit App                |
|-------------------|-----------------------------------|-------------------------------|
| Language        | HTML5, CSS3, vanilla JS        | Python                       |
| Charts           | Chart.js                          | Plotly                        |
| Data source    | Open-Meteo (forecast, geocoding, air quality, archive APIs) | Same |
| Geolocation   | Browser Geolocation API + reverse geocoding | IP-based lookup (ipapi.co) |
| Offline / PWA | Service Worker + Cache API + localStorage | Session state (in-memory) |
| Hosting         | Any static host (Netlify, Vercel, GitHub Pages) | Streamlit Community Cloud or any Python host |
 
No API keys are required for either version — all weather data comes from Open-Meteo's free, open endpoints.
 
---
 
## 🚀 Getting Started
 
### Web App
1. Download the `isobar-weather-app/` folder (all files must stay together — `app.js` and `style.css` are loaded relatively).
2. Open `index.html` directly in a browser to try it locally, **or**
3. Deploy the folder to any static host (Netlify, Vercel, GitHub Pages, Cloudflare Pages) to unlock full PWA install + offline support — service workers require an `https://` origin and won't activate from a local `file://` path.
### Streamlit App
```bash
pip install -r requirements.txt
streamlit run streamlit_app.py
```
 
**Deploying to Streamlit Community Cloud:**
1. Push `streamlit_app.py` and `requirements.txt` to a GitHub repo (same folder).
2. Go to [share.streamlit.io](https://share.streamlit.io) → "New app".
3. Point it at your repo, branch, and `streamlit_app.py` as the entry point. Dependencies install automatically from `requirements.txt`.
---
 
## 🌐 Data Source
 
All weather, geocoding, air quality, and historical data is provided by the [Open-Meteo API](https://open-meteo.com) — free for non-commercial use, no API key required. Endpoints used:
 
- `api.open-meteo.com/v1/forecast` — current, hourly, and daily forecast
- `geocoding-api.open-meteo.com/v1/search` — city search/autocomplete
- `air-quality-api.open-meteo.com/v1/air-quality` — AQI and pollutant data
- `archive-api.open-meteo.com/v1/archive` — historical comparison data
---
 
## ⚠️ Known Limitations
 
- Weather "alerts" are **derived locally** from forecast thresholds (e.g. high wind, heavy rain probability, extreme UV) — they are not an official government severe-weather alert feed.
- The web app's offline caching and install prompt require deployment to a real `https://` host; they're inert when the file is opened locally or in a sandboxed preview.
- The Streamlit app's favorites/recents live in session state and reset on page reload unless connected to persistent storage (e.g. a database).
- Geolocation precision differs between versions: the web app uses the browser's native Geolocation API; the Streamlit app falls back to IP-based location, which is less precise.
---
 
## 📄 License
 
This project is provided as a portfolio/demonstration build. Weather data is © [Open-Meteo](https://open-meteo.com), used under their open data terms.
 
