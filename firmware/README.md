# Smart Energy Meter - ESP32 Firmware

This firmware is written in C++ for the **ESP32 NodeMCU-32S** using the **PlatformIO** extension in VS Code. It uses **FreeRTOS** multitasking to sample the voltage and current waveforms at 1kHz on Core 0 while managing the display, Wi-Fi, and real-time WebSockets communication on Core 1.

## ⚠️ High Voltage Safety & Hardware Warning

1. **AC Mains Exposure:** You are working with high-voltage electricity (110V/230V AC). Always make sure the AC power is fully unplugged before connecting, disconnecting, or adjusting the hardware.
2. **ESP32 Pin Tolerance:** The **HW-872 (ACS712)** and **ZMPT101B** sensors typically operate on **5V VCC** and output a signal centered at **2.5V**. Since the ESP32 inputs are only rated up to **3.3V**, you **MUST** use a resistor divider to step down the sensor outputs before connecting them to the ESP32 ADC pins.
   - **Recommended Divider:** Connect a 10kΩ resistor in series from the sensor's `OUT` pin to the ESP32 ADC pin, and a 20kΩ resistor from the ESP32 ADC pin to `GND`. This scales down the 0–5V sensor output to a safe 0–3.3V range.

---

## Hardware Pin Connections

| Component | Component Pin | ESP32 Pin | Notes |
| :--- | :--- | :--- | :--- |
| **ZMPT101B** | VCC | 5V | Power supply |
| | GND | GND | Ground |
| | OUT | GPIO 34 | Through 10k/20k voltage divider to scale to 3.3V |
| **ACS712 (HW-872)** | VCC | 5V | Power supply |
| | GND | GND | Ground |
| | OUT | GPIO 35 | Through 10k/20k voltage divider to scale to 3.3V |
| **5V Relay** | VCC | 5V | Power supply |
| | GND | GND | Ground |
| | IN | GPIO 26 | Digital output control pin |
| **Active Buzzer** | VCC / (+) | GPIO 27 | Digital output control pin (Active High) |
| | GND / (-) | GND | Ground |
| **I2C LCD** | VCC | 5V / 3.3V | Power supply |
| (16x2 / 20x4) | GND | GND | Ground |
| | SDA | GPIO 21 | I2C Data line |
| | SCL | GPIO 22 | I2C Clock line |

---

## Flashing Instructions using VS Code & PlatformIO

### Step 1: Open the firmware project in VS Code
1. Install [VS Code](https://code.visualstudio.com/).
2. Install the **PlatformIO IDE** extension from the Extensions marketplace.
3. Open the `firmware/` folder in VS Code (`File > Open Folder...` and select the `firmware` folder).

### Step 2: Configure Wi-Fi and server settings
1. Open `src/config.h` in the firmware editor.
2. Set your network credentials:
   - `WIFI_SSID` to your Wi-Fi network name.
   - `WIFI_PASSWORD` to your Wi-Fi password.
3. Set the backend server IP address:
   - `SERVER_HOST` should be the IP address of your Windows PC running the Python backend server, for example `192.168.1.100`.

> Make sure the ESP32 and the PC are on the same local network.

### Step 3: Build the firmware
*Using VS Code GUI:*
1. Connect the ESP32 board to your PC with a USB cable.
2. In VS Code, open the PlatformIO sidebar.
3. Click the **Build** button (`✓`) to compile the project.
4. Confirm there are no compilation errors in the Terminal output.

*Using Terminal CLI:*
Run the following command in the `firmware/` directory:
```bash
python -m platformio run
```

### Step 4: Upload the firmware to the ESP32
*Using VS Code GUI:*
1. With the board connected, click the **Upload** button (`→`) in the PlatformIO sidebar.
2. Watch the Terminal output for upload progress and completion.

*Using Terminal CLI:*
Run the following command in the `firmware/` directory:
```bash
python -m platformio run --target upload
```

### Step 5: Open the serial monitor
*Using VS Code GUI:*
1. In VS Code PlatformIO, click the **Serial Monitor** icon or use the command palette `PlatformIO: Monitor`.

*Using Terminal CLI:*
Run the following command in the `firmware/` directory:
```bash
python -m platformio device monitor --baud 115200
```


### Troubleshooting
- If the ESP32 does not connect to the backend, re-check `SERVER_HOST` in `src/config.h`.
- If the device never appears on the network, verify your Wi-Fi credentials and that the ESP32 is within range.
- If the serial monitor cannot open, close any other programs that may be using the same COM port.

---

## 🌟 Web Dashboard & Telemetry Simulation Mode (v2.6)

The web dashboard and central server have been upgraded to **v2.6** to support direct telemetry simulation and improved sensor calibration:
- **Voltage Calibration Factor:** The `VOLTAGE_CAL_FACTOR` multiplier inside `src/config.h` has been calibrated to `0.4253`. This compensates for the 1kΩ resistor configuration to provide highly accurate RMS voltage readings matching multimeter measurements (verified at 253V AC mains) and eliminating false under-voltage safety trips.
- **Telemetry Simulation Mode:** Accessible via the sidebar menu. Toggling simulation mode tells the central server backend to discard incoming hardware telemetry from the ESP32. Instead, it accepts mock telemetry values from the dashboard (Voltage, Current, PF, Frequency, and Energy) to test overcurrent/voltage alerts and relay switching states offline.
- **Secure Login Gateway:** Enforces authentication with credentials `admin` / `admin123`.
- **Interactive SVG Dial Gauge:** Toggles between budget tracking (₹1500 monthly limit) and daily energy consumption tracking (10.0 kWh limit).
- **Active Relay Runtime Tracker:** Tracks cumulative duration the relay has been active.
- **Collapsible Sidebar Layout:** Collapses sidebar menu to a floating 3-dot toggle button for full-screen dashboards.

---

## Features Implemented in Firmware

1. **FreeRTOS Multitasking:**
   - **Core 0 Task:** Executes a tight loop every 1ms (1kHz) using `vTaskDelayUntil`. It samples the ADCs, tracks the AC waveforms, and updates dynamic averages.
   - **Core 1 (Main Loop):** Manages the Wi-Fi connection, runs the local web server, connects the WebSockets client to streaming host, updates the LCD, and monitors safety limits.
2. **Local Dashboard & Local OTA Update:**
   - If the main server is down, you can open the ESP32's local IP address in any browser to see a local dashboard.
   - Open `http://[esp32_ip]/` to view measurements, toggle the relay, and beep the buzzer.
   - Go to `http://[esp32_ip]/update` or use the file upload form on the local page to flash a new compiled `.bin` file directly.
3. **Advanced AC Measurement Math:**
   - **DC Offset Tracking:** A low-pass moving filter dynamically tracks the zero voltage/current points.
   - **True RMS Calculation:** Formulates voltage and current by aggregating the sum of squared differences from the DC offset over a 200ms window (exactly 10 grid periods at 50Hz).
   - **Zero-Crossing Frequency Detector:** Tracks microsecond-precise timings of zero voltage transitions to calculate the exact grid frequency.
   - **Active Power & Power Factor:** Integrates instantaneous values of ($V \times I$) to find true active power, apparent power, and power factor.
   - **Energy Consumption Accumulator:** Integrates active power over time and periodically persists the total (kWh) to the ESP32's internal EEPROM (Preferences), ensuring it survives power failures.
4. **Hardware Safety Interlock:**
   - Automatically trips the relay if voltage exceeds **250V**, falls below **180V** (while active), or if current exceeds **5A**.
   - Sound a pulsed alarm on the buzzer during error conditions.
