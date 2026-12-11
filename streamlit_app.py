"""
Isobar — Weather Intelligence Platform (Streamlit edition)
Single-file Streamlit app. Data: Open-Meteo (no API key required).

Run locally:    streamlit run streamlit_app.py
Deploy:         push this file + requirements.txt to a repo and deploy on
                Streamlit Community Cloud (https://share.streamlit.io)
"""

import html
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import plotly.graph_objects as go
import requests
import streamlit as st

# ============================================================================
# CONFIG
# ============================================================================
st.set_page_config(
    page_title="Isobar — Weather Intelligence",
    page_icon="🌤️",
    layout="wide",
    initial_sidebar_state="expanded",
)

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search"
AQI_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
IP_GEO_URL = "https://ipapi.co/json/"

DEFAULT_PLACE = {"name": "Mumbai", "region": "Maharashtra", "country": "India", "lat": 19.076, "lon": 72.8777}

WCODE = {
    0: {"label": "Clear sky", "icon": "☀️", "cat": "clear"},
    1: {"label": "Mainly clear", "icon": "🌤️", "cat": "clear"},
    2: {"label": "Partly cloudy", "icon": "⛅", "cat": "cloudy"},
    3: {"label": "Overcast", "icon": "☁️", "cat": "cloudy"},
    45: {"label": "Fog", "icon": "🌫️", "cat": "fog"},
    48: {"label": "Rime fog", "icon": "🌫️", "cat": "fog"},
    51: {"label": "Light drizzle", "icon": "🌦️", "cat": "rain"},
    53: {"label": "Drizzle", "icon": "🌦️", "cat": "rain"},
    55: {"label": "Dense drizzle", "icon": "🌧️", "cat": "rain"},
    56: {"label": "Freezing drizzle", "icon": "🌧️", "cat": "rain"},
    57: {"label": "Freezing drizzle", "icon": "🌧️", "cat": "rain"},
    61: {"label": "Light rain", "icon": "🌦️", "cat": "rain"},
    63: {"label": "Rain", "icon": "🌧️", "cat": "rain"},
    65: {"label": "Heavy rain", "icon": "🌧️", "cat": "rain"},
    66: {"label": "Freezing rain", "icon": "🌧️", "cat": "rain"},
    67: {"label": "Heavy freezing rain", "icon": "🌧️", "cat": "rain"},
    71: {"label": "Light snow", "icon": "🌨️", "cat": "snow"},
    73: {"label": "Snow", "icon": "❄️", "cat": "snow"},
    75: {"label": "Heavy snow", "icon": "❄️", "cat": "snow"},
    77: {"label": "Snow grains", "icon": "❄️", "cat": "snow"},
    80: {"label": "Rain showers", "icon": "🌦️", "cat": "rain"},
    81: {"label": "Rain showers", "icon": "🌧️", "cat": "rain"},
    82: {"label": "Violent showers", "icon": "⛈️", "cat": "storm"},
    85: {"label": "Snow showers", "icon": "🌨️", "cat": "snow"},
    86: {"label": "Heavy snow showers", "icon": "❄️", "cat": "snow"},
    95: {"label": "Thunderstorm", "icon": "⛈️", "cat": "storm"},
    96: {"label": "Thunderstorm + hail", "icon": "⛈️", "cat": "storm"},
    99: {"label": "Severe thunderstorm", "icon": "⛈️", "cat": "storm"},
}

MOOD_GRADIENTS = {
    ("clear", True): ("#bfe3ff", "#eaf6ff", "#8fcdfb"),
    ("clear", False): ("#1b2a47", "#0d1626", "#101a2c"),
    ("cloudy", True): ("#cdd8e8", "#eef1f6", "#aab8cc"),
    ("cloudy", False): ("#222e44", "#0e1726", "#161f33"),
    ("fog", True): ("#cfd6dd", "#eef0f2", "#aeb6c0"),
    ("fog", False): ("#262b33", "#10131a", "#1a1f28"),
    ("rain", True): ("#a7c0da", "#dde9f5", "#7e9bbd"),
    ("rain", False): ("#0f2238", "#081320", "#0b1a2c"),
    ("storm", True): ("#a79be0", "#e2dcf7", "#8579c4"),
    ("storm", False): ("#1c1838", "#0a081a", "#120f29"),
    ("snow", True): ("#e2effa", "#f7fbff", "#cfe3f5"),
    ("snow", False): ("#3c5573", "#16263b", "#283d57"),
}

WIND_COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"]


def wcode(code):
    return WCODE.get(code, {"label": "Unknown", "icon": "🌡️", "cat": "cloudy"})


def deg_to_compass(deg):
    return WIND_COMPASS[round((deg or 0) / 22.5) % 16]


def c_to_f(c):
    return c * 9 / 5 + 32


def kmh_to_mph(k):
    return k * 0.621371


def fmt_temp(c, unit):
    if c is None:
        return "--"
    v = c_to_f(c) if unit == "imperial" else c
    return round(v)


def fmt_wind(kmh, unit):
    v = kmh_to_mph(kmh) if unit == "imperial" else kmh
    return f"{round(v)} {'mph' if unit == 'imperial' else 'km/h'}"


def fmt_precip(mm, unit):
    if unit == "imperial":
        return f"{(mm or 0) * 0.0393701:.2f} in"
    return f"{(mm or 0):.1f} mm"


def fmt_hour_label(dt: datetime) -> str:
    return dt.strftime("%I %p").lstrip("0")


def local_now(tz: str | None) -> datetime:
    """Return naive datetime in the location's local timezone for comparing against Open-Meteo local ISO strings."""
    try:
        return datetime.now(ZoneInfo(tz or "UTC")).replace(tzinfo=None)
    except Exception:
        return datetime.now(timezone.utc).replace(tzinfo=None)


def unit_symbol(unit):
    return "°F" if unit == "imperial" else "°C"


@st.cache_resource
def get_http_session() -> requests.Session:
    return requests.Session()


# ============================================================================
# SESSION STATE + QUERY PARAMS PERSISTENCE
# ============================================================================
def _initial_place():
    qp = st.query_params
    try:
        if "lat" in qp and "lon" in qp and "name" in qp:
            return {
                "name": str(qp["name"]),
                "region": str(qp.get("region", "")),
                "country": str(qp.get("country", "")),
                "lat": float(qp["lat"]),
                "lon": float(qp["lon"]),
            }
    except Exception:
        pass
    return DEFAULT_PLACE


defaults = {
    "place": _initial_place(),
    "unit": st.query_params.get("unit", "metric") if st.query_params.get("unit") in ("metric", "imperial") else "metric",
    "theme": st.query_params.get("theme", "light") if st.query_params.get("theme") in ("light", "dark") else "light",
    "favorites": [],
    "recents": [],
    "daily_days": 7,
    "weather": None,
    "aqi": None,
    "yesterday": None,
    "search_results": [],
}
for k, v in defaults.items():
    if k not in st.session_state:
        st.session_state[k] = v


def same_spot(a, b):
    return a["name"] == b["name"] and abs(a["lat"] - b["lat"]) < 0.01


def add_recent(place):
    st.session_state.recents = [r for r in st.session_state.recents if not same_spot(r, place)]
    st.session_state.recents.insert(0, place)
    st.session_state.recents = st.session_state.recents[:8]


def is_favorite(place):
    return any(same_spot(f, place) for f in st.session_state.favorites)


def toggle_favorite(place):
    if is_favorite(place):
        st.session_state.favorites = [f for f in st.session_state.favorites if not same_spot(f, place)]
    else:
        st.session_state.favorites.append(place)


# ============================================================================
# DATA FETCHERS (cached)
# ============================================================================
@st.cache_data(ttl=300, show_spinner=False)
def geocode_search(query: str):
    if not query or len(query) < 2:
        return []
    try:
        r = get_http_session().get(GEOCODE_URL, params={"name": query, "count": 7, "language": "en", "format": "json"}, timeout=8)
        return r.json().get("results", [])
    except Exception:
        return []


@st.cache_data(ttl=600, show_spinner=False)
def fetch_weather(lat: float, lon: float):
    params = {
        "latitude": lat, "longitude": lon,
        "current": "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility",
        "hourly": "temperature_2m,apparent_temperature,precipitation_probability,weather_code,wind_speed_10m,wind_direction_10m,uv_index,visibility,relative_humidity_2m",
        "daily": "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,wind_direction_10m_dominant",
        "timezone": "auto",
        "forecast_days": 14,
    }
    r = get_http_session().get(FORECAST_URL, params=params, timeout=10)
    r.raise_for_status()
    return r.json()


@st.cache_data(ttl=600, show_spinner=False)
def fetch_aqi(lat: float, lon: float):
    params = {
        "latitude": lat, "longitude": lon,
        "current": "us_aqi,pm2_5,pm10,ozone,nitrogen_dioxide,carbon_monoxide",
        "hourly": "us_aqi",
        "timezone": "auto",
    }
    try:
        r = get_http_session().get(AQI_URL, params=params, timeout=10)
        return r.json() if r.ok else None
    except Exception:
        return None


@st.cache_data(ttl=3600, show_spinner=False)
def fetch_yesterday(lat: float, lon: float, tz: str = "auto"):
    try:
        ds = (local_now(tz if tz != "auto" else "UTC") - timedelta(days=1)).strftime("%Y-%m-%d")
        params = {"latitude": lat, "longitude": lon, "start_date": ds, "end_date": ds,
                  "daily": "temperature_2m_max,temperature_2m_min", "timezone": tz or "auto"}
        r = get_http_session().get(ARCHIVE_URL, params=params, timeout=10)
        return r.json().get("daily") if r.ok else None
    except Exception:
        return None


@st.cache_data(ttl=1800, show_spinner=False)
def ip_location():
    try:
        r = get_http_session().get(IP_GEO_URL, timeout=6)
        j = r.json()
        return {"name": j.get("city", "Your location"), "region": j.get("region", ""),
                "country": j.get("country_name", ""), "lat": float(j["latitude"]), "lon": float(j["longitude"])}
    except Exception:
        return None


def sync_query_params():
    place = st.session_state.place
    st.query_params.update({
        "name": place["name"],
        "country": place.get("country", ""),
        "lat": f"{place['lat']:.4f}",
        "lon": f"{place['lon']:.4f}",
        "unit": st.session_state.unit,
        "theme": st.session_state.theme,
    })


def load_location(place):
    try:
        with ThreadPoolExecutor(max_workers=3) as pool:
            f_weather = pool.submit(fetch_weather, place["lat"], place["lon"])
            f_aqi = pool.submit(fetch_aqi, place["lat"], place["lon"])
            f_yest = pool.submit(fetch_yesterday, place["lat"], place["lon"])
            weather = f_weather.result()
            aqi = f_aqi.result()
            yesterday = f_yest.result()
    except Exception:
        st.error("Could not load weather data. Please check your connection and try again.")
        return
    st.session_state.place = place
    st.session_state.weather = weather
    st.session_state.aqi = aqi
    st.session_state.yesterday = yesterday
    add_recent(place)
    sync_query_params()


# ============================================================================
# STYLE
# ============================================================================
def inject_css(mood_key):
    bg1, bg2, bg3 = MOOD_GRADIENTS.get(mood_key, MOOD_GRADIENTS[("clear", True)])
    dark = st.session_state.theme == "dark"
    text_primary = "#f2f6fc" if dark else "#0d1626"
    text_secondary = "#aab7cd" if dark else "#56657f"
    text_tertiary = "#76849c" if dark else "#8a96ad"
    glass_bg = "rgba(20,32,54,0.55)" if dark else "rgba(255,255,255,0.6)"
    glass_bg_strong = "rgba(24,38,62,0.78)" if dark else "rgba(255,255,255,0.82)"
    glass_border = "rgba(255,255,255,0.1)" if dark else "rgba(255,255,255,0.8)"
    canvas = "#0a1322" if dark else "#eef4fc"
    if dark:
        bg1, bg2, bg3 = "#16284a", "#0d1b33", "#000000"

    cat, is_day = mood_key
    if cat == "clear" and is_day:
        bg_fx_css = """
        .stApp::before {
            content: ""; position: fixed; inset: 0; pointer-events: none; z-index: 0;
            background: radial-gradient(380px 380px at 88% 12%, rgba(255,214,120,0.34) 0%, rgba(255,214,120,0.08) 45%, transparent 72%);
            animation: sunPulse 7s ease-in-out infinite alternate;
        }
        @keyframes sunPulse { 0% { opacity: 0.75; transform: scale(0.98); } 100% { opacity: 1; transform: scale(1.04); } }
        """
    elif cat == "clear" and not is_day:
        bg_fx_css = """
        .stApp::before {
            content: ""; position: fixed; inset: 0; pointer-events: none; z-index: 0;
            background-image:
                radial-gradient(1.5px 1.5px at 12% 18%, rgba(255,255,255,0.65) 50%, transparent 100%),
                radial-gradient(1px 1px at 28% 42%, rgba(255,255,255,0.5) 50%, transparent 100%),
                radial-gradient(2px 2px at 48% 15%, rgba(255,255,255,0.7) 50%, transparent 100%),
                radial-gradient(1.5px 1.5px at 66% 35%, rgba(255,255,255,0.55) 50%, transparent 100%),
                radial-gradient(1px 1px at 82% 22%, rgba(255,255,255,0.65) 50%, transparent 100%),
                radial-gradient(1.5px 1.5px at 91% 54%, rgba(255,255,255,0.45) 50%, transparent 100%);
            background-size: 420px 320px;
            animation: starTwinkle 5s ease-in-out infinite alternate;
        }
        @keyframes starTwinkle { 0% { opacity: 0.45; } 100% { opacity: 0.9; } }
        """
    elif cat in ("rain", "storm"):
        flash = ", stormFlash 6s infinite" if cat == "storm" else ""
        bg_fx_css = f"""
        .stApp::before {{
            content: ""; position: fixed; inset: -120px 0 0 0; pointer-events: none; z-index: 0;
            background-image: repeating-linear-gradient(102deg, transparent 0 28px, rgba(120,170,255,0.14) 28px 29.5px, transparent 29.5px 64px);
            background-size: 160px 160px;
            animation: rainFall 0.9s linear infinite{flash};
        }}
        @keyframes rainFall {{ 0% {{ transform: translate3d(0, 0, 0); }} 100% {{ transform: translate3d(-24px, 160px, 0); }} }}
        @keyframes stormFlash {{ 0%, 92%, 100% {{ background-color: transparent; }} 94% {{ background-color: rgba(255,255,255,0.12); }} 96% {{ background-color: transparent; }} 97% {{ background-color: rgba(255,255,255,0.08); }} }}
        """
    elif cat == "snow":
        bg_fx_css = """
        .stApp::before {
            content: ""; position: fixed; inset: -180px 0 0 0; pointer-events: none; z-index: 0;
            background-image:
                radial-gradient(3px 3px at 20% 25%, rgba(255,255,255,0.7) 50%, transparent 100%),
                radial-gradient(2px 2px at 55% 60%, rgba(255,255,255,0.55) 50%, transparent 100%),
                radial-gradient(3.5px 3.5px at 80% 35%, rgba(255,255,255,0.65) 50%, transparent 100%),
                radial-gradient(2px 2px at 38% 85%, rgba(255,255,255,0.5) 50%, transparent 100%);
            background-size: 220px 220px;
            animation: snowFall 8s linear infinite;
        }
        @keyframes snowFall { 0% { transform: translate3d(0, 0, 0); } 100% { transform: translate3d(24px, 220px, 0); } }
        """
    else:  # cloudy / fog
        bg_fx_css = """
        .stApp::before {
            content: ""; position: fixed; inset: 0; pointer-events: none; z-index: 0;
            background:
                radial-gradient(320px 120px at 20% 22%, rgba(255,255,255,0.22) 0%, transparent 70%),
                radial-gradient(420px 140px at 75% 38%, rgba(255,255,255,0.18) 0%, transparent 70%);
            animation: cloudDrift 22s ease-in-out infinite alternate;
        }
        @keyframes cloudDrift { 0% { transform: translate3d(-2%, 0, 0); } 100% { transform: translate3d(3%, 0, 0); } }
        """

    st.markdown(
        f"""
        <style>
        @import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@600;700&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600&display=swap');

        html, body, [class*="css"]  {{
            font-family: 'Inter', sans-serif;
        }}
        .stApp {{
            background-color: {canvas};
            background-image:
                radial-gradient(900px 560px at 8% -8%, {bg1} 0%, transparent 60%),
                radial-gradient(760px 620px at 108% 6%, {bg2} 0%, transparent 55%),
                radial-gradient(700px 500px at 50% 120%, {bg3} 0%, transparent 60%);
            background-attachment: fixed;
            color: {text_primary};
        }}
        section[data-testid="stMain"] {{ position: relative; z-index: 1; }}
        {bg_fx_css}
        @media (prefers-reduced-motion: reduce) {{ .stApp::before {{ animation: none !important; }} }}
        section[data-testid="stSidebar"] {{
            background: {glass_bg_strong};
            backdrop-filter: blur(20px);
            border-right: 1px solid {glass_border};
        }}
        header[data-testid="stHeader"] {{ background: transparent; }}
        #MainMenu, footer {{ visibility: hidden; }}
        h1, h2, h3, .iso-display {{ font-family: 'Space Grotesk', sans-serif; }}
        .iso-mono {{ font-family: 'JetBrains Mono', monospace; }}

        /* Glassmorphism for st.container(border=True) used in charts */
        div[data-testid="stVerticalBlockBorderWrapper"] {{
            background: {glass_bg};
            backdrop-filter: blur(22px) saturate(160%);
            -webkit-backdrop-filter: blur(22px) saturate(160%);
            border: 1px solid {glass_border} !important;
            border-radius: 20px !important;
            box-shadow: 0 10px 40px rgba(35,78,168,0.12), 0 2px 8px rgba(35,78,168,0.06);
            padding: 18px 20px !important;
            margin-bottom: 14px;
            transition: transform .2s ease, box-shadow .2s ease;
        }}
        div[data-testid="stVerticalBlockBorderWrapper"]:hover {{
            transform: translateY(-2px);
            box-shadow: 0 18px 54px rgba(35,78,168,0.18);
        }}

        .glass-card {{
            background: {glass_bg};
            backdrop-filter: blur(22px) saturate(160%);
            -webkit-backdrop-filter: blur(22px) saturate(160%);
            border: 1px solid {glass_border};
            border-radius: 20px;
            box-shadow: 0 10px 40px rgba(35,78,168,0.12), 0 2px 8px rgba(35,78,168,0.06);
            padding: 18px 20px;
            margin-bottom: 14px;
            transition: transform .2s ease, box-shadow .2s ease;
            color: {text_primary};
        }}
        .glass-card:hover {{ transform: translateY(-3px); box-shadow: 0 18px 54px rgba(35,78,168,0.18); }}

        .hero-card {{
            background: linear-gradient(135deg, rgba(59,124,240,0.18), rgba(108,99,255,0.12));
            backdrop-filter: blur(26px) saturate(160%);
            -webkit-backdrop-filter: blur(26px) saturate(160%);
            border: 1px solid {glass_border};
            border-radius: 28px;
            box-shadow: 0 16px 48px rgba(35,78,168,0.14);
            padding: 32px 36px;
            margin-bottom: 18px;
            color: {text_primary};
        }}
        .hero-badge {{
            display:inline-flex; align-items:center; gap:6px;
            padding:5px 12px; border-radius:999px;
            background:{glass_bg_strong}; border:1px solid {glass_border};
            font-family:'JetBrains Mono',monospace; font-size:0.74rem; color:{text_secondary};
        }}
        .hero-temp {{ font-size: 5.2rem; font-weight: 700; line-height: 0.9; font-family:'Space Grotesk',sans-serif; letter-spacing:-0.02em; }}
        .hero-unit {{ font-size: 1.8rem; opacity:0.7; font-weight:600; }}
        .hero-cond {{ font-size: 1.25rem; font-weight: 700; margin-top: 6px; }}
        .hero-sub {{ color: {text_secondary}; font-family:'JetBrains Mono',monospace; font-size: 0.88rem; margin-top: 4px; }}
        .hero-loc {{ font-size: 1.7rem; font-weight: 700; font-family:'Space Grotesk',sans-serif; }}
        .hero-meta {{ color:{text_secondary}; font-family:'JetBrains Mono',monospace; font-size:0.84rem; margin-top:4px; }}

        .stat-label {{ font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.07em; color: {text_tertiary}; font-weight: 700; }}
        .stat-value {{ font-size: 1.55rem; font-weight: 700; font-family:'Space Grotesk',sans-serif; margin-top:2px; color: {text_primary}; }}
        .stat-sub {{ font-size: 0.76rem; color: {text_secondary}; font-family:'JetBrains Mono',monospace; margin-top:2px; }}
        .stat-bar {{ height: 5px; border-radius: 5px; background: rgba(120,150,200,0.18); overflow: hidden; margin-top: 10px; }}
        .stat-bar i {{ display: block; height: 100%; border-radius: 5px; background: linear-gradient(90deg, #3b7cf0, #6c63ff); }}

        .pollutant-strip {{ display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; padding-top:10px; border-top:1px solid {glass_border}; }}
        .pollutant-pill {{
            font-family:'JetBrains Mono',monospace; font-size:0.72rem; color:{text_secondary};
            background:{glass_bg_strong}; border:1px solid {glass_border}; border-radius:999px; padding:4px 10px;
        }}
        .pollutant-pill b {{ color:{text_primary}; }}

        .hour-card {{
            display:inline-flex; flex-direction:column; align-items:center; gap:6px;
            background: {glass_bg}; border: 1px solid {glass_border}; border-radius: 16px;
            padding: 14px 10px; min-width: 80px; margin-right: 10px; color:{text_primary};
            transition: transform .16s ease;
        }}
        .hour-card:hover {{ transform: translateY(-2px); }}
        .hour-card.now {{ background: linear-gradient(135deg, #3b7cf0, #6c63ff); color:#fff; border-color:transparent; box-shadow: 0 8px 20px rgba(59,124,240,0.3); }}
        .scroll-row {{ display:flex; overflow-x:auto; padding: 4px 2px 12px; scrollbar-width: thin; }}

        .chip {{
            display:inline-flex; align-items:center; gap:6px; background:{glass_bg_strong};
            border:1px solid {glass_border}; border-radius:999px; padding:7px 14px; margin:4px 6px 4px 0;
            font-size:0.82rem; font-weight:600; color:{text_primary};
        }}
        .insight-card {{
            display:flex; gap:12px; align-items:flex-start;
            background:{glass_bg}; border:1px solid {glass_border}; border-radius:18px; padding:16px 18px; margin-bottom:12px;
            color:{text_primary};
        }}
        .insight-ic {{
            width:40px; height:40px; border-radius:12px; flex:none;
            background: linear-gradient(135deg, #3b7cf0, #6c63ff); display:flex; align-items:center; justify-content:center; font-size:1.2rem;
        }}
        .insight-title {{ font-weight:700; font-family:'Space Grotesk',sans-serif; font-size:0.92rem; margin-bottom:2px; }}
        .insight-body {{ font-size:0.85rem; color:{text_secondary}; line-height:1.5; }}

        .alert-banner {{
            display:flex; align-items:center; gap:10px; padding:13px 18px; border-radius:14px;
            background: linear-gradient(90deg, rgba(255,93,122,0.16), rgba(255,93,122,0.05));
            border: 1px solid rgba(255,93,122,0.35); margin-bottom: 10px; font-size:0.88rem; color:{text_primary};
        }}
        .alert-dot {{ width:9px; height:9px; border-radius:50%; background:#ff5d7a; flex:none; }}

        .eyebrow {{
            font-family:'JetBrains Mono',monospace; font-size:0.7rem; letter-spacing:0.12em; text-transform:uppercase;
            color:#3b7cf0; font-weight:700; padding:3px 10px; border-radius:999px; background:rgba(59,124,240,0.12);
            margin-right:8px;
        }}
        .section-heading {{ display:flex; align-items:center; margin: 28px 0 12px; font-family:'Space Grotesk',sans-serif; font-weight:700; font-size:1.1rem; color:{text_primary}; }}

        .day-grid-header {{ font-size:0.72rem; text-transform:uppercase; letter-spacing:0.06em; color:{text_tertiary}; font-weight:700; padding: 4px 6px; }}
        </style>
        """,
        unsafe_allow_html=True,
    )


# ============================================================================
# SIDEBAR — search, location, units, theme, favorites, recents
# ============================================================================
def sidebar():
    with st.sidebar:
        st.markdown("### 🌤️ Isobar")
        st.caption("Weather Intelligence Platform")

        query = st.text_input("Search a city", placeholder="e.g. London, Tokyo, São Paulo", label_visibility="collapsed")
        if query and len(query) >= 2:
            results = geocode_search(query)
            for r in results[:6]:
                label = f"{r['name']}, {r.get('admin1', '')} {r.get('country', '')}".strip()
                if st.button(label, key=f"sugg-{r['id']}", use_container_width=True):
                    place = {"name": r["name"], "region": r.get("admin1", ""), "country": r.get("country", ""),
                             "lat": r["latitude"], "lon": r["longitude"]}
                    load_location(place)
                    st.rerun()

        col_a, col_b = st.columns(2)
        with col_a:
            if st.button("📍 My location", use_container_width=True):
                loc = ip_location()
                if loc:
                    load_location(loc)
                    st.rerun()
                else:
                    st.warning("Could not detect location.")
        with col_b:
            if st.button("↻ Refresh", use_container_width=True):
                fetch_weather.clear()
                fetch_aqi.clear()
                load_location(st.session_state.place)
                st.rerun()

        st.markdown("&nbsp;", unsafe_allow_html=True)
        unit_choice = st.radio("Units", ["°C / km/h", "°F / mph"], horizontal=True,
                                index=0 if st.session_state.unit == "metric" else 1, label_visibility="visible")
        new_unit = "metric" if unit_choice.startswith("°C") else "imperial"

        theme_choice = st.radio("Theme", ["Light", "Dark"], horizontal=True,
                                 index=0 if st.session_state.theme == "light" else 1)
        new_theme = theme_choice.lower()
        if new_unit != st.session_state.unit or new_theme != st.session_state.theme:
            st.session_state.unit = new_unit
            st.session_state.theme = new_theme
            sync_query_params()
            st.rerun()

        st.markdown("---")
        place = st.session_state.place
        fav = is_favorite(place)
        if st.button("★ Remove favorite" if fav else "☆ Add to favorites", use_container_width=True):
            toggle_favorite(place)
            st.rerun()

        if st.session_state.favorites:
            st.markdown("**Favorites**")
            for i, f in enumerate(st.session_state.favorites):
                c1, c2 = st.columns([5, 1])
                with c1:
                    if st.button(f"⭐ {f['name']}", key=f"fav-{i}", use_container_width=True):
                        load_location(f)
                        st.rerun()
                with c2:
                    if st.button("✕", key=f"favrm-{i}"):
                        st.session_state.favorites.pop(i)
                        st.rerun()

        if st.session_state.recents:
            st.markdown("**Recent searches**")
            for i, r in enumerate(st.session_state.recents):
                if st.button(f"🕘 {r['name']}", key=f"rec-{i}", use_container_width=True):
                    load_location(r)
                    st.rerun()

        st.markdown("---")
        st.caption("Data: [Open-Meteo](https://open-meteo.com) · No API key required")


# ============================================================================
# HERO + ALERTS
# ============================================================================
def render_hero():
    place = st.session_state.place
    weather = st.session_state.weather
    aqi = st.session_state.aqi
    unit = st.session_state.unit
    cur = weather["current"]
    daily = weather["daily"]
    w = wcode(cur["weather_code"])

    tz = weather.get("timezone", "UTC")
    now_local = local_now(tz)

    loc_label = html.escape(f"{place['name']}{', ' + place['country'] if place.get('country') else ''}")
    day_badge = "☀️ Daytime" if cur.get("is_day", 1) == 1 else "🌙 Nighttime"

    hero_html = (
        f'<div class="hero-card">'
        f'<div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:14px;">'
        f'<div>'
        f'<div class="hero-loc">{loc_label}</div>'
        f'<div class="hero-meta">{now_local.strftime("%a, %I:%M %p")} &nbsp;·&nbsp; {place["lat"]:.2f}°, {place["lon"]:.2f}°</div>'
        f'</div>'
        f'<span class="hero-badge">{day_badge}</span>'
        f'</div>'
        f'<div style="display:flex; align-items:flex-end; gap:18px; margin-top:18px; flex-wrap:wrap;">'
        f'<div class="hero-temp">{fmt_temp(cur["temperature_2m"], unit)}<span class="hero-unit">{unit_symbol(unit)}</span></div>'
        f'<div>'
        f'<div class="hero-cond">{w["icon"]} {w["label"]}</div>'
        f'<div class="hero-sub">Feels like {fmt_temp(cur["apparent_temperature"], unit)}° · H:{fmt_temp(daily["temperature_2m_max"][0], unit)}° L:{fmt_temp(daily["temperature_2m_min"][0], unit)}°</div>'
        f'</div>'
        f'</div>'
        f'</div>'
    )
    st.markdown(hero_html, unsafe_allow_html=True)

    render_alerts(weather, aqi, unit)


def render_alerts(weather, aqi, unit):
    cur = weather["current"]
    h = weather["hourly"]
    daily = weather["daily"]
    alerts = []
    if any(p >= 70 for p in h["precipitation_probability"][:6]):
        alerts.append("Heavy rain likely in the next few hours — carry an umbrella.")
    if cur.get("wind_gusts_10m", 0) >= 50:
        alerts.append(f"Strong wind gusts up to {fmt_wind(cur['wind_gusts_10m'], unit)} expected.")
    if wcode(cur["weather_code"])["cat"] == "storm":
        alerts.append("Thunderstorm activity detected in current conditions.")
    max_uv = daily["uv_index_max"][0] or 0
    if max_uv >= 8:
        alerts.append(f"Extreme UV index ({max_uv:.0f}) today — limit midday sun exposure.")
    if aqi and aqi.get("current", {}).get("us_aqi", 0) > 150:
        alerts.append(f"Unhealthy air quality (AQI {round(aqi['current']['us_aqi'])}) — sensitive groups should stay indoors.")
    if wcode(cur["weather_code"])["cat"] == "snow":
        alerts.append("Snowfall in progress — roads may be slippery.")

    for msg in alerts[:2]:
        st.markdown(f'<div class="alert-banner"><span class="alert-dot"></span><span>{msg}</span></div>', unsafe_allow_html=True)


# ============================================================================
# STATS GRID
# ============================================================================
def render_stats():
    weather = st.session_state.weather
    aqi = st.session_state.aqi
    unit = st.session_state.unit
    cur = weather["current"]
    daily = weather["daily"]

    sunrise = datetime.fromisoformat(daily["sunrise"][0])
    sunset = datetime.fromisoformat(daily["sunset"][0])
    aqi_val = round(aqi["current"]["us_aqi"]) if aqi and aqi.get("current") else None
    aqi_label = ("—" if aqi_val is None else
                 "Good" if aqi_val <= 50 else
                 "Moderate" if aqi_val <= 100 else
                 "Unhealthy (SG)" if aqi_val <= 150 else
                 "Unhealthy" if aqi_val <= 200 else "Hazardous")
    vis_unit = "mi" if unit == "imperial" else "km"
    if cur.get("visibility") is not None:
        km = cur["visibility"] / 1000
        vis_val = f"{(km * 0.621371 if unit == 'imperial' else km):.1f}"
    else:
        vis_val = "--"

    dur_mins = max(int((sunset - sunrise).total_seconds() // 60), 0)
    daylight_sub = f"{dur_mins // 60}h {dur_mins % 60}m daylight"
    now_local = local_now(weather.get("timezone"))
    daylight_pct = max(0.0, min(100.0, ((now_local - sunrise).total_seconds() / 60 / dur_mins) * 100)) if dur_mins > 0 else 0.0
    uv_val = daily["uv_index_max"][0] or 0

    items = [
        ("💧 Humidity", f"{cur['relative_humidity_2m']}%", "", cur["relative_humidity_2m"]),
        ("🍃 Wind", fmt_wind(cur["wind_speed_10m"], unit), f"{deg_to_compass(cur['wind_direction_10m'])} · gusts {fmt_wind(cur.get('wind_gusts_10m', 0), unit)}", None),
        ("⏲️ Pressure", f"{round(cur['pressure_msl'])}", "hPa", None),
        ("👁️ Visibility", vis_val, vis_unit, None),
        ("🔆 UV Index", f"{uv_val:.1f}", "", min(uv_val / 11 * 100, 100)),
        ("🏭 Air Quality", f"{aqi_val if aqi_val is not None else '—'}", aqi_label, min(aqi_val / 300 * 100, 100) if aqi_val is not None else 0),
        ("☁️ Cloud cover", f"{cur['cloud_cover']}%", "", cur["cloud_cover"]),
        ("🌅 Sunrise", sunrise.strftime("%I:%M %p"), daylight_sub, daylight_pct),
        ("🌇 Sunset", sunset.strftime("%I:%M %p"), "", None),
    ]

    cols = st.columns(3)
    for i, (label, value, sub, bar) in enumerate(items):
        with cols[i % 3]:
            sub_html = f'<div class="stat-sub">{html.escape(sub)}</div>' if sub else ""
            bar_html = f'<div class="stat-bar"><i style="width:{bar:.0f}%"></i></div>' if bar is not None else ""
            st.markdown(
                f'<div class="glass-card"><div class="stat-label">{label}</div><div class="stat-value">{value}</div>{sub_html}{bar_html}</div>',
                unsafe_allow_html=True,
            )


# ============================================================================
# HOURLY FORECAST
# ============================================================================
def render_hourly():
    weather = st.session_state.weather
    unit = st.session_state.unit
    h = weather["hourly"]
    times = [datetime.fromisoformat(t) for t in h["time"]]
    now = local_now(weather.get("timezone"))
    start_idx = next((i for i, t in enumerate(times) if t >= now), 0)
    idxs = list(range(start_idx, min(start_idx + 48, len(times))))

    cards = []
    for n, i in enumerate(idxs):
        is_now = n == 0
        label = "Now" if is_now else fmt_hour_label(times[i])
        w = wcode(h["weather_code"][i])
        cls = "hour-card now" if is_now else "hour-card"
        cards.append(
            f'<div class="{cls}">'
            f'<div class="iso-mono" style="font-size:0.74rem;">{label}</div>'
            f'<div style="font-size:1.5rem;">{w["icon"]}</div>'
            f'<div style="font-weight:700;">{fmt_temp(h["temperature_2m"][i], unit)}°</div>'
            f'<div class="iso-mono" style="font-size:0.68rem; opacity:0.85;">{h["precipitation_probability"][i] or 0}%</div>'
            f'</div>'
        )
    st.markdown(f'<div class="scroll-row">{"".join(cards)}</div>', unsafe_allow_html=True)


# ============================================================================
# DAILY FORECAST
# ============================================================================
def render_daily():
    weather = st.session_state.weather
    unit = st.session_state.unit
    d = weather["daily"]

    tabs = st.tabs(["7 days", "14 days"])
    day_counts = [7, 14]
    for tab, n_days in zip(tabs, day_counts):
        with tab:
            n = min(n_days, len(d["time"]))
            for i in range(n):
                date = datetime.fromisoformat(d["time"][i])
                dname = "Today" if i == 0 else date.strftime("%A")
                w = wcode(d["weather_code"][i])
                lo, hi = d["temperature_2m_min"][i], d["temperature_2m_max"][i]
                header = f"{w['icon']}  {dname}, {date.strftime('%b %d')} — {w['label']}  |  {fmt_temp(lo, unit)}° / {fmt_temp(hi, unit)}°  ·  💧{d['precipitation_probability_max'][i] or 0}%"
                with st.expander(header):
                    c1, c2, c3, c4 = st.columns(4)
                    c1.metric("UV Index", f"{(d['uv_index_max'][i] or 0):.1f}")
                    c2.metric("Precipitation", fmt_precip(d["precipitation_sum"][i], unit))
                    c3.metric("Max wind", fmt_wind(d["wind_speed_10m_max"][i] or 0, unit))
                    c4.metric("Wind dir", deg_to_compass(d["wind_direction_10m_dominant"][i] or 0))
                    sr = datetime.fromisoformat(d["sunrise"][i]).strftime("%I:%M %p")
                    ss = datetime.fromisoformat(d["sunset"][i]).strftime("%I:%M %p")
                    st.caption(f"Sunrise {sr} · Sunset {ss}")


# ============================================================================
# CHARTS
# ============================================================================
def chart_layout(fig, accent):
    fig.update_layout(
        margin=dict(l=10, r=10, t=10, b=10),
        height=260,
        paper_bgcolor="rgba(0,0,0,0)",
        plot_bgcolor="rgba(0,0,0,0)",
        font=dict(family="Inter, sans-serif", size=11, color="#56657f" if st.session_state.theme == "light" else "#aab7cd"),
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="left", x=0),
        xaxis=dict(showgrid=False),
        yaxis=dict(showgrid=True, gridcolor="rgba(120,150,200,0.14)"),
    )
    return fig


def render_charts():
    weather = st.session_state.weather
    aqi = st.session_state.aqi
    unit = st.session_state.unit
    h = weather["hourly"]
    times = [datetime.fromisoformat(t) for t in h["time"]]
    now = local_now(weather.get("timezone"))
    start_idx = next((i for i, t in enumerate(times) if t >= now), 0)
    idxs48 = list(range(start_idx, min(start_idx + 48, len(times))))
    idxs24 = idxs48[:24]
    accent = "#3b7cf0"

    col1, col2 = st.columns(2)
    with col1:
        with st.container(border=True):
            st.markdown("**Temperature Trend (48h)** · actual vs feels-like")
            temps = [fmt_temp(h["temperature_2m"][i], unit) for i in idxs48]
            feels = [fmt_temp(h["apparent_temperature"][i], unit) for i in idxs48]
            labels = [fmt_hour_label(times[i]) for i in idxs48]
            fig = go.Figure()
            fig.add_trace(go.Scatter(x=labels, y=temps, name="Temp", fill="tozeroy", line=dict(color=accent, width=2.5)))
            fig.add_trace(go.Scatter(x=labels, y=feels, name="Feels like", line=dict(color="#ff5d7a", width=1.6, dash="dash")))
            st.plotly_chart(chart_layout(fig, accent), use_container_width=True, config={"displayModeBar": False})

    with col2:
        with st.container(border=True):
            st.markdown("**Precipitation Probability** · next 48h")
            pop = [h["precipitation_probability"][i] or 0 for i in idxs48]
            labels = [fmt_hour_label(times[i]) for i in idxs48]
            fig = go.Figure(go.Bar(x=labels, y=pop, marker_color=accent))
            st.plotly_chart(chart_layout(fig, accent), use_container_width=True, config={"displayModeBar": False})

    col3, col4 = st.columns(2)
    with col3:
        with st.container(border=True):
            st.markdown("**Wind Speed** · next 24h")
            wind = [float(fmt_wind(h["wind_speed_10m"][i], unit).split()[0]) for i in idxs24]
            labels = [fmt_hour_label(times[i]) for i in idxs24]
            fig = go.Figure(go.Scatter(x=labels, y=wind, fill="tozeroy", line=dict(color="#33c08a", width=2.2)))
            st.plotly_chart(chart_layout(fig, accent), use_container_width=True, config={"displayModeBar": False})

    with col4:
        with st.container(border=True):
            st.markdown("**Air Quality Trend** · US AQI, next 24h")
            if aqi and aqi.get("hourly"):
                ah = aqi["hourly"]
                atimes = [datetime.fromisoformat(t) for t in ah["time"]]
                astart = next((i for i, t in enumerate(atimes) if t >= now), 0)
                aidxs = list(range(astart, min(astart + 24, len(atimes))))
                labels = [fmt_hour_label(atimes[i]) for i in aidxs]
                vals = [ah["us_aqi"][i] for i in aidxs]
                fig = go.Figure(go.Scatter(x=labels, y=vals, fill="tozeroy", line=dict(color="#ffb454", width=2.2)))
                st.plotly_chart(chart_layout(fig, accent), use_container_width=True, config={"displayModeBar": False})
                ac = aqi.get("current", {})
                pollutants = [
                    ("PM2.5", ac.get("pm2_5")),
                    ("PM10", ac.get("pm10")),
                    ("O₃", ac.get("ozone")),
                    ("NO₂", ac.get("nitrogen_dioxide")),
                    ("CO", ac.get("carbon_monoxide")),
                ]
                pills = [f'<span class="pollutant-pill">{k} <b>{v:.1f}</b> µg/m³</span>' for k, v in pollutants if v is not None]
                if pills:
                    st.markdown(f'<div class="pollutant-strip">{"".join(pills)}</div>', unsafe_allow_html=True)
            else:
                st.caption("Air quality data unavailable for this location.")


# ============================================================================
# SMART INSIGHTS
# ============================================================================
def render_insights():
    weather = st.session_state.weather
    aqi = st.session_state.aqi
    yesterday = st.session_state.yesterday
    unit = st.session_state.unit
    cur = weather["current"]
    daily = weather["daily"]
    aqi_val = aqi["current"]["us_aqi"] if aqi and aqi.get("current") else None
    uv = daily["uv_index_max"][0] or 0
    cat = wcode(cur["weather_code"])["cat"]
    temp = cur["temperature_2m"]
    wind = cur["wind_speed_10m"]
    humidity = cur["relative_humidity_2m"]

    insights = []

    if cat == "snow":
        clothing = "Bundle up: insulated coat, gloves, and waterproof boots — snow is falling."
    elif cat in ("rain", "storm"):
        clothing = "Bring a waterproof jacket or umbrella; avoid open umbrellas if winds exceed 40 km/h."
    elif temp <= 5:
        clothing = "Heavy coat, layers, and a hat — it is cold out there."
    elif temp <= 15:
        clothing = "A warm jacket or sweater layer will keep you comfortable."
    elif temp <= 25:
        clothing = "Light layers work well — comfortable conditions for most outfits."
    else:
        clothing = "Light, breathable fabrics recommended — stay hydrated in the heat."
    insights.append(("👕", "What to wear", clothing))

    if cat == "storm":
        activity = "Postpone outdoor plans — thunderstorm activity nearby is a safety risk."
    elif cat == "rain":
        activity = "Better for indoor activities today, or pack rain gear if heading out."
    elif uv >= 8:
        activity = "Great for outdoor plans, but seek shade and wear sunscreen during midday UV peak."
    elif cat == "clear" and 15 <= temp <= 28:
        activity = "Excellent conditions for hiking, cycling, or a day outdoors."
    elif cat == "snow":
        activity = "Good conditions for winter sports — dress warmly and watch for icy patches."
    else:
        activity = "Decent conditions for most outdoor activities with light precautions."
    insights.append(("🏃", "Outdoor activities", activity))

    if aqi_val is not None and aqi_val > 150:
        health = f"Air quality is unhealthy (AQI {round(aqi_val)}) — limit prolonged outdoor exertion, especially for sensitive groups."
    elif aqi_val is not None and aqi_val > 100:
        health = f"Moderate-to-unhealthy air (AQI {round(aqi_val)}) for sensitive groups — consider a mask if you have respiratory issues."
    elif uv >= 8:
        health = f"UV index is high ({uv:.1f}) — apply SPF 30+ sunscreen and limit midday sun exposure."
    elif humidity >= 85 and temp >= 27:
        health = "High heat and humidity — heat index may feel significantly higher; stay hydrated."
    else:
        health = "No significant health advisories — conditions are within comfortable ranges."
    insights.append(("❤️", "Health advisory", health))

    if cat == "storm" or wind >= 50:
        travel = "Travel disruptions possible — strong winds or storms may affect flights and road conditions."
    elif cat == "snow":
        travel = "Roads may be slippery; allow extra travel time and check conditions before driving."
    elif cat == "fog":
        travel = "Reduced visibility — drive carefully and allow extra following distance."
    else:
        travel = "Conditions look favorable for travel with no major weather-related disruptions expected."
    insights.append(("✈️", "Travel suitability", travel))

    if cat == "rain":
        garden = "Natural watering today — hold off on manual irrigation."
    elif temp <= 2:
        garden = "Frost risk — cover sensitive plants overnight."
    elif humidity < 30 and temp > 28:
        garden = "Hot and dry — water plants early morning or evening to reduce evaporation loss."
    else:
        garden = "Favorable growing conditions — a good day for routine garden maintenance."
    insights.append(("🌱", "Garden & farming tip", garden))

    summary = (f"Today's high of {fmt_temp(daily['temperature_2m_max'][0], unit)}°, "
               f"low of {fmt_temp(daily['temperature_2m_min'][0], unit)}°, with "
               f"{daily['precipitation_probability_max'][0] or 0}% chance of precipitation.")
    insights.append(("📋", "Weather summary", summary))

    if yesterday:
        diff = daily["temperature_2m_max"][0] - yesterday["temperature_2m_max"][0]
        diff_shown = diff * 9 / 5 if unit == "imperial" else diff
        direction = "warmer" if diff > 0.3 else "cooler" if diff < -0.3 else "about the same as"
        insights.append(("📊", "Historical comparison", f"Today's high is running {abs(round(diff_shown))}° {direction} compared to yesterday."))

    cols = st.columns(2)
    for i, (ic, title, body) in enumerate(insights):
        with cols[i % 2]:
            st.markdown(
                f'<div class="insight-card"><div class="insight-ic">{ic}</div><div><div class="insight-title">{title}</div><div class="insight-body">{html.escape(body)}</div></div></div>',
                unsafe_allow_html=True,
            )


def render_favorites_compare():
    favs = st.session_state.favorites
    if len(favs) < 2:
        return
    unit = st.session_state.unit
    st.markdown('<div class="section-heading"><span class="eyebrow">Quick compare</span> Favorites Comparison</div>', unsafe_allow_html=True)
    cols = st.columns(min(len(favs), 4))
    for i, fav in enumerate(favs[:4]):
        with cols[i % len(cols)]:
            try:
                wdata = fetch_weather(fav["lat"], fav["lon"])
                cur = wdata["current"]
                wc = wcode(cur["weather_code"])
                st.markdown(
                    f'<div class="glass-card"><div class="stat-label">{html.escape(fav["name"])}</div><div class="stat-value">{wc["icon"]} {fmt_temp(cur["temperature_2m"], unit)}°</div><div class="stat-sub">{wc["label"]} · {fmt_wind(cur["wind_speed_10m"], unit)}</div></div>',
                    unsafe_allow_html=True,
                )
            except Exception:
                st.caption(f"{fav['name']}: unavailable")


# ============================================================================
# MAIN
# ============================================================================
def main():
    if st.session_state.weather is None:
        load_location(st.session_state.place)

    weather = st.session_state.weather
    mood_key = ("clear", True)
    if weather:
        cur = weather["current"]
        mood_key = (wcode(cur["weather_code"])["cat"], cur.get("is_day", 1) == 1)
    inject_css(mood_key)

    sidebar()

    if not weather:
        st.warning("No weather data loaded yet.")
        return

    render_hero()

    st.markdown('<div class="section-heading"><span class="eyebrow">Right now</span> Current Conditions</div>', unsafe_allow_html=True)
    render_stats()

    st.markdown('<div class="section-heading"><span class="eyebrow">Next 48 hours</span> Hourly Forecast</div>', unsafe_allow_html=True)
    render_hourly()

    st.markdown('<div class="section-heading"><span class="eyebrow">Outlook</span> Daily Forecast</div>', unsafe_allow_html=True)
    render_daily()

    st.markdown('<div class="section-heading"><span class="eyebrow">Analytics</span> Weather Dashboard</div>', unsafe_allow_html=True)
    render_charts()

    st.markdown('<div class="section-heading"><span class="eyebrow">Generated from current data</span> Smart Insights</div>', unsafe_allow_html=True)
    render_insights()

    render_favorites_compare()

    st.markdown("---")
    st.caption("Weather data & geocoding via Open-Meteo. Advisories shown are derived locally from forecast thresholds and are not an official severe-weather alerts feed.")


if __name__ == "__main__":
    main()
