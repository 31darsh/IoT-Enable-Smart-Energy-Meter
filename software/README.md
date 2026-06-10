# Smart Energy Meter Backend Server

This is the Python backend for the Smart Energy Meter system. It hosts the web dashboard, handles WebSocket connections, stores telemetry logs, and serves OTA firmware files to the ESP32.

## 🌟 Application Updates (v2.6)

The system has been upgraded to **v2.6** with the following key features:

1. **⚡ ZMPT101B Voltage Calibration Factor:**
   - Modified `VOLTAGE_CAL_FACTOR` in `src/config.h` to `0.4253` to correct ADC readings scaled by the 1kΩ resistor configuration. This resolves false under-voltage safety trips and ensures extremely accurate measurements matching physical multimeters (calibrated against 253V AC mains).

2. **🧪 Telemetry Simulation Mode:**
   - Adds a **Simulation Mode** view panel to the dashboard to test limits offline.
   - **Mode Overrides:** Enabling the simulator tells the Python backend to drop actual ESP32 sensor feeds. The client dashboard runs a continuous 1-second transmission loop pushing simulated telemetry packets.
   - **Dynamic UI Control:** Enter mock values for Voltage, Current, Power Factor, and Grid Frequency. The simulator auto-calculates Wattage ($P = V \times I \times \text{PF}$) and accumulates energy (kWh).
   - **Offline Alert Testing:** Simulating voltages $>250\text{V}$ (OV) or $<180\text{V}$ (UV) and currents $>5.0\text{A}$ (OC) triggers safety warnings and simulates relay trip signals.

3. **🔑 Secure Gateway Login Portal:**
   - Enforces authentication using browser `sessionStorage` (Credentials: `admin` / `admin123`).
   - designed with an attractive dark glassmorphic layout, floating neon glows, and a pulsing energy bolt icon.

4. **🍩 Clickable / Interactive Circular Dial Gauge:**
   - Located on the *Cost & Billing* page. Toggles between **Budget Mode** (percentage of ₹1500 monthly target) and **Usage Mode** (daily kWh consumed compared to a 10.0 kWh target).

5. **⏱️ Active Relay Runtime Tracker:**
   - Located on the *Load Control* panel under the relay switch. Displays cumulative active duration (`00h 00m 00s`) of power draw, pausing automatically on disconnect.

6. **📱 Collapsible Sidebar & 3-Dot Menu Toggle:**
   - Click the floating 3-dot toggle button to collapse the sidebar for a gorgeous full-screen visual. The menu auto-collapses on sidebar item click.



## Requirements

- Python 3.11+ (or compatible 3.10+)
- A local virtual environment in `software/.venv`
- The package dependencies in `requirements.txt`

## Setup

1. Open a terminal in the `software` folder.
2. Activate the virtual environment:
   ```powershell
   cd "D:/Client Projects/Smart Energy Meter/software"
   .\.venv\Scripts\Activate.ps1
   ```
3. Install the dependencies if not already installed:
   ```powershell
   pip install -r requirements.txt
   ```

## Run the backend server

From the activated `.venv` and inside the `software` folder:

```powershell
python main.py
```

The server will start and show the local dashboard URL:

- `http://localhost:8000`
- `http://<your-pc-ip>:8000` for other devices on the same network

## What the server does

- Serves the web dashboard UI from `static/`
- Accepts WebSocket connections from the ESP32 at `/ws/device`
- Accepts WebSocket connections from browser dashboards at `/ws/client`
- Saves telemetry to `data/energy_data.db`
- Serves OTA firmware from `firmware_bin/` at `/static_firmware/`

## WebSocket support

If you see warnings about unsupported WebSocket upgrades, install the standard Uvicorn extras in the `.venv`:

```powershell
pip install "uvicorn[standard]"
```

## Confirm the server is running

Open your browser and visit `http://localhost:8000`.

- The dashboard should load.
- The server console should show HTTP requests and WebSocket connection logs.

## Helpful commands

Activate the virtual environment:

```powershell
cd "D:/Client Projects/Smart Energy Meter/software"
.\.venv\Scripts\Activate.ps1
```

Run the server:

```powershell
python main.py
```

Check a WebSocket endpoint manually:

```powershell
python ws_check.py
```

## Notes

- If `python main.py` fails because port `8000` is already in use, stop the existing process or choose a different port.
- Make sure the ESP32 is configured to connect to the same `SERVER_HOST` IP that this backend prints on startup.
