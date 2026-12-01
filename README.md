# Mushroom Weather Station

Real-time monitoring dashboard for small-scale oyster mushroom cultivation. It streams sensor
readings from an ESP32-P4 board over USB with the Web Serial API and shows them next to outdoor
weather from Open-Meteo for the user's current location.

**Live demo:** https://mushroom-weather-station.vercel.app

The site is static: it has no backend, no build step and no API keys. Sensor data stays in the
user's browser and is never uploaded.

## Features

**Outdoor weather (Open-Meteo)**
- Detects the device's current location on page load: browser geolocation first, IP-based
  lookup as fallback. The place name comes from reverse geocoding.
- Current conditions, a 24-hour chart (temperature, humidity, precipitation probability) and a
  7-day forecast.
- Location search with autocomplete. The 📍 button returns to the current location.
- Refreshes every 10 minutes.

**Indoor sensors (ESP32-P4 over USB)**
- Five live readings, each card labelled with its sensor and GPIO pin: humidity, light, CO₂,
  substrate temperature and air temperature.
- Change indicator against the previous sample, a sparkline of recent readings and a status
  badge per metric.
- Indoor vs. outdoor comparison of temperature and humidity.
- Auto-connect: after the first permission grant, plugging in the board connects without
  further input. Unplugging is detected and reported.

**Alerts for oyster mushrooms grown at home** (rooftop, balcony, small yard)

| Metric | Good | Warning | Critical |
|---|---|---|---|
| Relative humidity | 80–92 % | 70–80 % or 92–95 % | < 70 % or > 95 % |
| CO₂ | < 1000 ppm | 1000–1500 ppm | > 1500 ppm |

- An alert is raised after two consecutive out-of-range samples, to filter single noisy reads.
- Hysteresis (1.5 %RH, 60 ppm) keeps an alert from flickering near a threshold.
- Each alert includes care advice. When the air is dry, the advice also refers to outdoor weather.
- Audible beep (can be muted), system notification while the tab is hidden, and an alert history.
- A sensor that fails three samples in a row raises a "signal lost" warning.

**15-minute AI forecast**
- The seven LightGBM V2-WF models from
  [oyster_mushroom_iot](https://github.com/datdtq/oyster_mushroom_iot) run in the browser with
  `onnxruntime-web`. No backend is needed.
- A **Real-data demo** button replays six hours of recorded data so forecasts appear immediately.

## AI forecast

The models are **classifiers**. From the data up to the current minute, they predict the
condition of the growing room 15 minutes ahead: three action targets (humidity: hold / mist /
dehumidify; ventilation; temperature) and four status targets. Their thresholds are the
labelling thresholds used in training (data percentiles, e.g. humidity 75.16 % / 81.98 %),
which differ from the recommended thresholds used for alerts.

- `ml-core.js` is a one-to-one port of the backend's `features.py` and `rules.py`. It resamples
  raw readings to a 1-minute grid and builds 50 features (15-minute means and deltas, 1-hour
  extremes, 5/10/15-minute lags, 15-minute standard deviation, hour-of-day sin/cos and current
  rule states). Forecasting starts after 16 continuous minutes; a gap longer than 5 minutes
  restarts the warm-up.
- `ml.js` loads the seven ONNX files from `models/`, runs a forecast each time a minute closes
  and renders the results.
- Verified against the Python backend on 361 minutes of real data: feature difference
  ≤ 1e-12, 2,422 of 2,422 predictions identical, probability difference ≤ 2e-9.
- All five channels are required (DHT22 temperature and humidity, DS18B20, CO₂, lux).
  `temp_diff = temp_dht − temp_ds` was trained with the DS18B20 inserted in the substrate bag.
- The demo replays 28 Oct 2026, 05:13–11:13, from `models/replay.json`.

## Architecture

```
 Sensors                      ESP32-P4                    Host computer               Browser (Chrome / Edge)
┌──────────────────┐        ┌────────────┐  UART0       ┌──────────────┐  USB      ┌──────────────────────────┐
│ BH1750   (I2C)   │──────► │  firmware  │  115200 8N1  │ CH343 bridge │ ───────►  │ Web Serial API           │
│ DS18B20  (1-Wire)│──────► │  reads all │ ───────────► │ → virtual    │           │ → line parser (sensor.js)│
│ C8 CO₂   (UART)  │──────► │  sensors,  │  one text    │   COM port   │           │ → cards, charts, alerts  │
│ DHT22    (1-wire)│──────► │  prints 1  │  line/~3.4 s └──────────────┘           │                          │
└──────────────────┘        │  line      │                                         │ Open-Meteo REST (HTTPS)  │
                            └────────────┘                                         │ → weather.js             │
                                                                                   └──────────────────────────┘
                                         Vercel only serves the static files (HTML / CSS / JS).
```

### Hardware and wiring

| Sensor | Measures | Protocol | ESP32-P4 pin |
|---|---|---|---|
| DHT22 | Air humidity and temperature | Single-wire (DHT) | GPIO4 |
| BH1750 | Light (lux) | I²C, address 0x23 (bit-banged) | GPIO7 SDA, GPIO8 SCL |
| C8 NDIR | CO₂ (ppm) | UART 9600 8N1, RX only | GPIO3 |
| DS18B20 | Substrate temperature | 1-Wire | GPIO2 |

The ESP32-P4 has no built-in Wi-Fi or Bluetooth, so this dashboard reads it over USB. Firmware:
[naoNao89/esp32-mushroom-monitor](https://github.com/naoNao89/esp32-mushroom-monitor)
(Rust, `esp-hal`, ESP32-P4 rev 1.3).

### Serial line format

The firmware prints one line per measurement cycle at 115200 baud:

```text
up_ms=12345ms seq=7 lux=171.7lx temp_ds=28.50C co2=427ppm hum=78.4% temp_dht=28.8C
```

A failed read is reported with a sentinel value instead of dropping the line:
`lux=-1.0`, `temp_ds=-999.00`, `temp_dht=-999.0`, `hum=-1.0`, `co2=0`. The dashboard shows
these as sensor errors. Lines that do not match the format appear in the on-page serial log.

## Getting started

### Requirements

- **Chrome or Edge on desktop.** Web Serial is not available in Firefox, Safari or mobile
  browsers.
- The page must be served over `https://` or from `localhost`. Opening `index.html` as a file
  does not work.
- An ESP32-P4 running the firmware above, connected by USB.

### Connect the board

1. Close any other program holding the serial port (for example, the Arduino Serial Monitor).
2. Open the dashboard and click **🔌 Kết nối ESP32-P4** (Connect).
3. Select the board's port, for example `USB-Enhanced-SERIAL CH343`.
4. Readings appear within a few seconds. Next time, plugging in the board is enough.

Allow location access when prompted for GPS-level accuracy. Without it, the location is
estimated from the IP address (city level).

### Run locally

```sh
git clone https://github.com/datdtq/mushroom-weather-station.git
cd mushroom-weather-station
python -m http.server 5173
```

Open http://localhost:5173.

### Deploy to Vercel

1. Import the repository in Vercel (**Add New → Project**).
2. Framework preset: **Other**. Leave the build command and output directory empty.
3. Deploy. Every push to `main` redeploys automatically.

`vercel.json` enables clean URLs and sets a `Permissions-Policy` header that allows the serial
and geolocation features for this origin only.

## Configuration

| What | Where |
|---|---|
| Alert thresholds, hysteresis, confirmation count, care advice | `alerts.js` (`RULES`, `CONFIRM`) |
| Card ranges, sensor labels, colours | `sensor.js` (`M`) |
| Accepted USB vendor IDs (CH34x, Espressif, CP210x, FTDI) | `sensor.js` (`USB_FILTERS`) |
| Weather variables and refresh interval | `weather.js` |

## Project structure

| File | Responsibility |
|---|---|
| `index.html` | Page layout |
| `style.css` | Dark, responsive theme |
| `weather.js` | Location detection, Open-Meteo forecast and geocoding, hourly chart |
| `sensor.js` | Web Serial connection, line parsing, sensor cards, indoor/outdoor comparison |
| `alerts.js` | Threshold alerts with confirmation, hysteresis, sound and notifications |
| `ml-core.js` | Feature engineering and rule engine (port of the Python backend) |
| `ml.js` | Runs the seven ONNX models, forecast panel, demo mode |
| `models/` | ONNX models, manifest and demo data |
| `vercel.json` | Deployment headers |

## Privacy

- Sensor readings are processed only in the browser. They are not sent to any server.
- Coordinates are sent only to Open-Meteo (forecast), BigDataCloud (place name) and, when
  geolocation is denied, ipwho.is (IP lookup).
- The last selected location and the mute setting are kept in the browser's `localStorage`.

## Limitations

- One board per browser tab, and only while the tab is open. Readings are not stored after
  the tab is closed.
- No mobile support, since Web Serial is desktop-only.
- Alert thresholds follow general agronomic guidance for oyster mushrooms in the fruiting stage
  and should be adjusted for the species and growth stage.

## Related projects

- [oyster_mushroom_iot](https://github.com/datdtq/oyster_mushroom_iot): research repository
  with the dataset, LightGBM V2-WF action-forecasting models, FastAPI/ONNX backend, Docker
  Compose deployment and monitoring.
- [esp32-mushroom-monitor](https://github.com/naoNao89/esp32-mushroom-monitor): ESP32-P4
  sensor firmware.

## Acknowledgements

Weather data by [Open-Meteo](https://open-meteo.com/) (CC BY 4.0). Reverse geocoding by
[BigDataCloud](https://www.bigdatacloud.com/). IP geolocation by [ipwho.is](https://ipwho.is/).

Developed as part of the capstone project *Real-time IoT Monitoring and Smart Care System for
Oyster Mushroom Cultivation in Vietnam using Machine Learning* (FPT University, AIP491).
