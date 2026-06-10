# IoT-Enabled Advanced Smart Energy Meter (v2.6)

An advanced, IoT-enabled AC Smart Energy Meter system built using an **ESP32 NodeMCU-32S** and a **FastAPI Python backend server**. The system features real-time telemetry streaming (via WebSockets), domestic billing slab calculations (BESCOM standard), active load disaggregation, carbon footprint estimation, physical relay controls, and a comprehensive offline **Telemetry Simulation Mode**.

---

## 🏗️ System Architecture

```mermaid
graph TD
    A[ESP32 Hardware Client] -->|WebSockets /ws/device| B[FastAPI Backend Server]
    C[Web Dashboard UI] -->|WebSockets /ws/client| B
    B -->|Logs Data| D[SQLite Database]
    B -->|Logs Data| E[Excel log file]
    C -->|REST API Control| B
```

---

## 📁 Repository Directory Structure

* **`firmware/`**: ESP32 C++ source code configured for VS Code + PlatformIO.
  * `src/config.h`: Central Wi-Fi network credentials, server IPs, hardware pin definitions, safety thresholds, and sensor calibration multipliers.
  * `src/main.cpp`: Core FreeRTOS multitasking loop: Core 0 handles high-speed 1kHz ADC waveform sampling and RMS math; Core 1 runs networking, LCD graphics, and safety checks.
* **`software/`**: FastAPI python dashboard server.
  * `main.py`: Uvicorn HTTP endpoints and WebSocket routing.
  * `database.py`: Thread-safe database logging (SQLite & Excel sheet logs) with automated self-healing file repair.
  * `static/`: Frontend dashboard assets (HTML5, vanilla CSS dark-glass theme, and Chart.js graphs).

---

## 🚀 Installation & Quick Start

### 1. Backend Server Setup
1. Open a terminal in the `software/` folder.
2. Create and activate a Python virtual environment:
   ```powershell
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   ```
3. Install required packages:
   ```powershell
   pip install -r requirements.txt
   ```
4. Run the backend server:
   ```powershell
   python main.py
   ```
   * The server runs on `http://localhost:8000/`.
   * Note the server's network IP printed on startup (e.g. `192.168.31.101`).

### 2. ESP32 Firmware Setup & Compilation
1. Install [VS Code](https://code.visualstudio.com/) and the **PlatformIO IDE** extension.
2. Open the `firmware/` folder in VS Code.
3. Open `src/config.h` and configure:
   * `WIFI_SSID` & `WIFI_PASSWORD` to your local Wi-Fi router.
   * `SERVER_HOST` to the IP address of the computer running your Python backend.
4. Build and upload the firmware to the ESP32:
   * Command Line: `pio run --target upload`
   * Or click the **Upload** arrow button in the PlatformIO sidebar.

---

## 🧪 Simulation Mode & Offline Testing

If no ESP32 hardware is connected, you can toggle **Simulation Mode** from the sidebar panel on the Web UI:
- **Telemetry Simulator:** Enter mock values for Voltage, Current, PF, and Frequency. The dashboard automatically calculates Active Power ($P = V \times I \times \text{PF}$) and increments Energy Consumption.
- **Trip Relay testing:** Inputting voltages $>265\text{V}$ (OV) or $<180\text{V}$ (UV) and currents $>5\text{A}$ (OC) will trigger safety alert bars and open the load disconnect relay.

---

## 🔑 Default Credentials
- **Username:** `admin`
- **Password:** `admin123`
