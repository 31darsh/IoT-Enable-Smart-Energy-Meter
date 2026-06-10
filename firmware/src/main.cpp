#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include <Update.h>
#include <HTTPClient.h>
#include <HTTPUpdate.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <ArduinoJson.h>
#include <WebSocketsClient.h>
#include <Preferences.h>

#include "config.h"
#include "dashboard.h"

// ==========================================
// Global State & Thread Safety
// ==========================================
SemaphoreHandle_t telemetryMutex;
Preferences preferences;

// Volatile telemetry variables accessed by Core 0 (Sampling) and Core 1 (Networking/System)
volatile float voltageRMS = 0.0;
volatile float currentRMS = 0.0;
volatile float activePower = 0.0;
volatile float apparentPower = 0.0;
volatile float powerFactor = 1.0;
volatile float frequency = 0.0;
volatile float energyConsumption = 0.0; // In kWh
volatile bool relayState = true;        // true = ON, false = OFF
volatile bool buzzerState = false;

// Safety Alarm Flags
volatile bool alarmOverVoltage = false;
volatile bool alarmUnderVoltage = false;
volatile bool alarmOverCurrent = false;

// Network status
bool wifiConnected = false;
bool wsConnected = false;

// System Timing
unsigned long lastTelemetrySend = 0;
unsigned long lastPreferencesSave = 0;
unsigned long lastDisplaySwitch = 0;
uint8_t displayPage = 0;

// ==========================================
// Object Declarations
// ==========================================
LiquidCrystal_I2C lcd(LCD_I2C_ADDR, LCD_COLS, LCD_ROWS);
WebServer server(80);
WebSocketsClient webSocket;

// Flag to trigger server OTA update
String pendingOtaUrl = "";
bool triggerOtaFlag = false;

// ==========================================
// Function Prototypes
// ==========================================
void core0SamplingTask(void *pvParameters);
void handleLocalApiData();
void handleLocalApiRelay();
void handleLocalApiBuzzer();
void handleLocalRoot();
void handleLocalUpdatePage();
void webSocketEvent(WStype_t type, uint8_t * payload, size_t length);
void performOtaUpdate(const String &url);
void updateLcdDisplay();
void checkSafetyLimits();
void loadEnergyPreference();
void saveEnergyPreference();

// ==========================================
// Setup
// ==========================================
void setup() {
    Serial.begin(115200);
    delay(1000);
    Serial.println("--- Smart Energy Meter Initializing ---");

    // Create mutex for thread-safe telemetry sharing
    telemetryMutex = xSemaphoreCreateMutex();
    if (telemetryMutex == NULL) {
        Serial.println("Error: Failed to create Mutex!");
        while (1) delay(1000);
    }

    // Configure Pin Modes
    pinMode(PIN_RELAY, OUTPUT);
    digitalWrite(PIN_RELAY, RELAY_ACTIVE_LOW ? LOW : HIGH); // Default ON
    
    pinMode(PIN_BUZZER, OUTPUT);
    digitalWrite(PIN_BUZZER, LOW); // Default OFF

    // Initialize I2C LCD
    Wire.begin(21, 22); // SDA=21, SCL=22
    lcd.init();
    lcd.backlight();
    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("Energy Meter");
    lcd.setCursor(0, 1);
    lcd.print("Initializing...");

    // Load persisted Energy Consumption
    loadEnergyPreference();

    // Start Core 0 Sampling Task (High Priority, pinned to Core 0)
    xTaskCreatePinnedToCore(
        core0SamplingTask,      // Task Function
        "AC_Sampling_Task",     // Task Name
        8192,                   // Stack Size
        NULL,                   // Parameter
        3,                      // Priority (High)
        NULL,                   // Task Handle
        0                       // Core ID
    );
    Serial.println("FreeRTOS: Sampling task spawned on Core 0");

    // Initialize Wi-Fi
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    Serial.print("Connecting to Wi-Fi: ");
    Serial.println(WIFI_SSID);

    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("Connecting WiFi...");
    lcd.setCursor(0, 1);
    lcd.print(WIFI_SSID);

    // Give Wi-Fi a few seconds to connect synchronously, otherwise it retries in loop
    int wifiRetries = 0;
    while (WiFi.status() != WL_CONNECTED && wifiRetries < 15) {
        delay(500);
        Serial.print(".");
        wifiRetries++;
    }
    Serial.println();

    if (WiFi.status() == WL_CONNECTED) {
        wifiConnected = true;
        Serial.print("Wi-Fi connected. IP address: ");
        Serial.println(WiFi.localIP());
        
        lcd.clear();
        lcd.setCursor(0, 0);
        lcd.print("WiFi Connected!");
        lcd.setCursor(0, 1);
        lcd.print(WiFi.localIP().toString());
        delay(2000);
    } else {
        Serial.println("Wi-Fi connection failed. Will keep retrying asynchronously.");
        lcd.clear();
        lcd.setCursor(0, 0);
        lcd.print("WiFi Connection");
        lcd.setCursor(0, 1);
        lcd.print("Failed (Retrying)");
        delay(2000);
    }

    // Configure local Web Server
    server.on("/", HTTP_GET, handleLocalRoot);
    server.on("/api/data", HTTP_GET, handleLocalApiData);
    server.on("/api/relay", HTTP_POST, handleLocalApiRelay);
    server.on("/api/buzzer", HTTP_POST, handleLocalApiBuzzer);
    
    // Set up Local OTA web route
    server.on("/update", HTTP_POST, []() {
        server.sendHeader("Connection", "close");
        server.send(200, "text/plain", (Update.hasError()) ? "FAIL" : "OK");
        ESP.restart();
    }, []() {
        HTTPUpload& upload = server.upload();
        if (upload.status == UPLOAD_FILE_START) {
            Serial.printf("Update: %s\n", upload.filename.c_str());
            if (!Update.begin(UPDATE_SIZE_UNKNOWN)) { // Start with max available size
                Update.printError(Serial);
            }
        } else if (upload.status == UPLOAD_FILE_WRITE) {
            // Write flash chunk
            if (Update.write(upload.buf, upload.currentSize) != upload.currentSize) {
                Update.printError(Serial);
            }
        } else if (upload.status == UPLOAD_FILE_END) {
            if (Update.end(true)) { // true to set size to current progress
                Serial.printf("Update Success: %u bytes\nRebooting...\n", upload.totalSize);
            } else {
                Update.printError(Serial);
            }
        }
    });

    server.begin();
    Serial.println("Local Web Server started on port 80");

    // Initialize WebSocket client connection to central server
    if (wifiConnected) {
        webSocket.begin(SERVER_HOST, SERVER_PORT, "/ws/device");
        webSocket.onEvent(webSocketEvent);
        webSocket.setReconnectInterval(5000); // Reconnect every 5 seconds if disconnected
        Serial.printf("WebSocket Client configured for ws://%s:%d/ws/device\n", SERVER_HOST, SERVER_PORT);
    }
}

// ==========================================
// Core 1 Main Loop
// ==========================================
void loop() {
    // 1. Maintain WiFi Connection
    if (WiFi.status() == WL_CONNECTED) {
        if (!wifiConnected) {
            Serial.println("Wi-Fi Connection Restored!");
            wifiConnected = true;
            webSocket.begin(SERVER_HOST, SERVER_PORT, "/ws/device");
            webSocket.onEvent(webSocketEvent);
        }
        
        // Handle web server requests
        server.handleClient();
        
        // Handle WebSocket communications
        webSocket.loop();
    } else {
        if (wifiConnected) {
            Serial.println("Wi-Fi Connection Lost!");
            wifiConnected = false;
            wsConnected = false;
        }
    }

    // 2. Transmit Telemetry (every 1 second)
    unsigned long now = millis();
    if (wifiConnected && wsConnected && (now - lastTelemetrySend >= 1000)) {
        lastTelemetrySend = now;

        StaticJsonDocument<300> doc;
        
        xSemaphoreTake(telemetryMutex, portMAX_DELAY);
        doc["voltage"] = voltageRMS;
        doc["current"] = currentRMS;
        doc["active_power"] = activePower;
        doc["apparent_power"] = apparentPower;
        doc["power_factor"] = powerFactor;
        doc["frequency"] = frequency;
        doc["energy"] = energyConsumption;
        doc["relay_state"] = relayState;
        doc["buzzer_state"] = buzzerState;
        
        // Add alarm codes
        doc["alarm_ov"] = alarmOverVoltage;
        doc["alarm_uv"] = alarmUnderVoltage;
        doc["alarm_oc"] = alarmOverCurrent;
        xSemaphoreGive(telemetryMutex);

        String jsonString;
        serializeJson(doc, jsonString);
        webSocket.sendTXT(jsonString);
    }

    // 3. Update local physical LCD (every 1 second)
    updateLcdDisplay();

    // 4. Run safety check limits
    checkSafetyLimits();

    // 5. Save accumulated energy to preferences periodically (every 5 minutes)
    if (now - lastPreferencesSave >= 300000) {
        lastPreferencesSave = now;
        saveEnergyPreference();
    }

    // 6. Asynchronous Server OTA Trigger
    if (triggerOtaFlag) {
        triggerOtaFlag = false;
        performOtaUpdate(pendingOtaUrl);
    }

    delay(10); // Yield to background tasks
}

// ==========================================
// Core 0: High-Priority AC Sampling Task
// ==========================================
void core0SamplingTask(void *pvParameters) {
    TickType_t xLastWakeTime;
    xLastWakeTime = xTaskGetTickCount();

    // Oversampling tracking variables
    long v_sum = 0;
    long i_sum = 0;
    
    // Dynamic offsets (start with config defaults, calibrated on the fly)
    float v_offset = ADC_OFFSET_V_START;
    float i_offset = ADC_OFFSET_I_START;

    // RMS variables
    double v_sq_sum = 0.0;
    double i_sq_sum = 0.0;
    double p_inst_sum = 0.0;
    int sample_count = 0;

    // Zero crossing tracking variables for frequency
    unsigned long last_crossing_time = 0;
    unsigned long first_crossing_time = 0;
    int crossing_count = 0;
    float prev_voltage_dev = 0.0;

    while (true) {
        // Read raw ADC values (0 - 4095)
        int raw_v = analogRead(PIN_VOLTAGE_SENSOR);
        int raw_i = analogRead(PIN_CURRENT_SENSOR);

        // Track sums to compute average DC bias (offsets)
        v_sum += raw_v;
        i_sum += raw_i;

        // Compute instantaneous deviation from offsets
        float v_dev = (float)raw_v - v_offset;
        float i_dev = (float)raw_i - i_offset;

        // Accumulate squares and instantaneous power
        v_sq_sum += (v_dev * v_dev);
        i_sq_sum += (i_dev * i_dev);
        p_inst_sum += (v_dev * i_dev);

        // Zero-Crossing Detection for Frequency Measurement
        // Positive-going crossing: deviation goes from negative to positive
        if (prev_voltage_dev < 0.0 && v_dev >= 0.0) {
            unsigned long now_us = micros();
            if (crossing_count == 0) {
                first_crossing_time = now_us;
            }
            last_crossing_time = now_us;
            crossing_count++;
        }
        prev_voltage_dev = v_dev;

        sample_count++;

        // Once sampling window is complete (e.g. 200 samples = 200 ms)
        if (sample_count >= TOTAL_SAMPLES) {
            // 1. Calculate dynamic offsets (moving average low-pass filter)
            float v_offset_calc = (float)v_sum / sample_count;
            float i_offset_calc = (float)i_sum / sample_count;
            
            v_offset = (v_offset * 0.9) + (v_offset_calc * 0.1);
            i_offset = (i_offset * 0.9) + (i_offset_calc * 0.1);

            // 2. Compute RMS values using calibration factors
            float v_rms = sqrt(v_sq_sum / sample_count) * VOLTAGE_CAL_FACTOR;
            float i_rms = sqrt(i_sq_sum / sample_count) * CURRENT_CAL_FACTOR;

            // Apply noise squelch for low currents (e.g. if below 50mA)
            if (i_rms < 0.05) {
                i_rms = 0.0;
            }

            // 3. Compute active power
            float p_active = 0.0;
            if (i_rms > 0.0) {
                p_active = (p_inst_sum / sample_count) * (VOLTAGE_CAL_FACTOR * CURRENT_CAL_FACTOR);
                // Active power cannot exceed apparent power, force lower bound
                if (p_active < 0.0) p_active = 0.0;
            }

            // 4. Compute apparent power & power factor
            float p_apparent = v_rms * i_rms;
            float pf = 1.0;
            if (p_apparent > 0.0) {
                pf = p_active / p_apparent;
                if (pf > 1.0) pf = 1.0;
                if (pf < 0.0) pf = 0.0;
            } else {
                pf = 1.0;
            }

            // 5. Compute Frequency from crossing timestamps
            float freq = 0.0;
            if (crossing_count > 1) {
                unsigned long total_period_us = last_crossing_time - first_crossing_time;
                int periods = crossing_count - 1;
                if (total_period_us > 0) {
                    freq = (periods * 1000000.0) / total_period_us;
                }
            }
            // Squelch frequency if voltage is zero
            if (v_rms < 10.0) {
                freq = 0.0;
            }

            // 6. Save computed values in thread-safe block
            xSemaphoreTake(telemetryMutex, portMAX_DELAY);
            voltageRMS = v_rms;
            currentRMS = i_rms;
            activePower = p_active;
            apparentPower = p_apparent;
            powerFactor = pf;
            frequency = freq;
            
            // Accumulate energy consumption:
            // SAMPLING_WINDOW_MS = 200 ms = 0.2 seconds = 0.2 / 3600.0 hours
            // Energy (kWh) = Power (W) * time (hours) / 1000.0
            float energyIncrement = (p_active * (SAMPLING_WINDOW_MS / 1000.0)) / 3600000.0;
            energyConsumption += energyIncrement;
            
            xSemaphoreGive(telemetryMutex);

            // Reset oversampling counters
            v_sum = 0;
            i_sum = 0;
            v_sq_sum = 0.0;
            i_sq_sum = 0.0;
            p_inst_sum = 0.0;
            sample_count = 0;
            crossing_count = 0;
        }

        // Wait precisely 1 millisecond using FreeRTOS tick timing
        vTaskDelayUntil(&xLastWakeTime, pdMS_TO_TICKS(1000 / SAMPLING_RATE_HZ));
    }
}

// ==========================================
// Hardware Safety limits
// ==========================================
void checkSafetyLimits() {
    float v, i;
    bool currentRelayState;

    xSemaphoreTake(telemetryMutex, portMAX_DELAY);
    v = voltageRMS;
    i = currentRMS;
    currentRelayState = relayState;
    xSemaphoreGive(telemetryMutex);

    bool triggerTrip = false;
    bool shouldBeep = false;

    // Check Overvoltage with 5.0V hysteresis
    if (v > OVER_VOLTAGE_THRESHOLD) {
        if (!alarmOverVoltage) {
            Serial.printf("SAFETY ALARM: Over-Voltage detected (%.1f V)\n", v);
            alarmOverVoltage = true;
        }
    } else if (v < (OVER_VOLTAGE_THRESHOLD - 5.0)) {
        alarmOverVoltage = false;
    }

    // Check Undervoltage (only trip if mains voltage is present but too low, i.e. between 50V and 180V)
    // Clear alarm only when it goes back above 180V + 5.0V hysteresis = 185V
    if (v > 50.0 && v < UNDER_VOLTAGE_THRESHOLD) {
        if (!alarmUnderVoltage) {
            Serial.printf("SAFETY ALARM: Under-Voltage detected (%.1f V)\n", v);
            alarmUnderVoltage = true;
        }
    } else if (v < 50.0 || v > (UNDER_VOLTAGE_THRESHOLD + 5.0)) {
        alarmUnderVoltage = false;
    }

    // Check Overcurrent with 0.2A hysteresis
    if (i > OVER_CURRENT_THRESHOLD) {
        if (!alarmOverCurrent) {
            Serial.printf("SAFETY ALARM: Over-Current detected (%.2f A)\n", i);
            alarmOverCurrent = true;
        }
    } else if (i < (OVER_CURRENT_THRESHOLD - 0.2)) {
        alarmOverCurrent = false;
    }

    // Safety trip triggers if any alarm is currently active
    if (alarmOverVoltage || alarmUnderVoltage || alarmOverCurrent) {
        triggerTrip = true;
        shouldBeep = true;
    }

    // Trip relay if safety threshold crossed
    if (triggerTrip && currentRelayState) {
        Serial.println("SAFETY ACTION: Tripping Load Relay!");
        xSemaphoreTake(telemetryMutex, portMAX_DELAY);
        relayState = false;
        xSemaphoreGive(telemetryMutex);
        
        digitalWrite(PIN_RELAY, RELAY_ACTIVE_LOW ? HIGH : LOW); // Turn Relay OFF
    }

    // Trigger Buzzer for alarm state
    if (shouldBeep) {
        // Fast warning pulsed beep
        buzzerState = (millis() % 500 < 250); 
        digitalWrite(PIN_BUZZER, buzzerState ? HIGH : LOW);
    } else {
        if (buzzerState) {
            buzzerState = false;
            digitalWrite(PIN_BUZZER, LOW);
        }
    }
}

// ==========================================
// Local Web Server Handlers
// ==========================================
void handleLocalRoot() {
    server.send(200, "text/html", LOCAL_DASHBOARD_HTML);
}

void handleLocalApiData() {
    StaticJsonDocument<256> doc;
    
    xSemaphoreTake(telemetryMutex, portMAX_DELAY);
    doc["voltage"] = voltageRMS;
    doc["current"] = currentRMS;
    doc["active_power"] = activePower;
    doc["apparent_power"] = apparentPower;
    doc["power_factor"] = powerFactor;
    doc["frequency"] = frequency;
    doc["energy"] = energyConsumption;
    doc["relay_state"] = relayState;
    doc["buzzer_state"] = buzzerState;
    xSemaphoreGive(telemetryMutex);

    String response;
    serializeJson(doc, response);
    server.send(200, "application/json", response);
}

void handleLocalApiRelay() {
    if (server.hasArg("state")) {
        int state = server.arg("state").toInt();
        xSemaphoreTake(telemetryMutex, portMAX_DELAY);
        relayState = (state == 1);
        xSemaphoreGive(telemetryMutex);

        if (relayState) {
            digitalWrite(PIN_RELAY, RELAY_ACTIVE_LOW ? LOW : HIGH); // ON
        } else {
            digitalWrite(PIN_RELAY, RELAY_ACTIVE_LOW ? HIGH : LOW); // OFF
        }

        Serial.printf("Local HTTP: Relay state toggled to %s\n", relayState ? "ON" : "OFF");
        server.send(200, "application/json", "{\"status\":\"success\"}");
    } else {
        server.send(400, "application/json", "{\"status\":\"error\",\"message\":\"Missing state arg\"}");
    }
}

void handleLocalApiBuzzer() {
    // Sound buzzer for 500ms
    digitalWrite(PIN_BUZZER, HIGH);
    delay(500);
    digitalWrite(PIN_BUZZER, LOW);
    
    server.send(200, "application/json", "{\"status\":\"success\"}");
}

// ==========================================
// WebSocket Client Event Handler
// ==========================================
void webSocketEvent(WStype_t type, uint8_t * payload, size_t length) {
    switch(type) {
        case WStype_DISCONNECTED:
            Serial.println("WebSocket Client: Disconnected from central server.");
            wsConnected = false;
            break;
        case WStype_CONNECTED:
            Serial.printf("WebSocket Client: Connected to host: %s\n", payload);
            wsConnected = true;
            // Send register message
            webSocket.sendTXT("{\"type\":\"register\",\"device\":\"esp32_energy_meter\"}");
            break;
        case WStype_TEXT:
            {
                Serial.printf("WebSocket Client: Received text: %s\n", payload);
                StaticJsonDocument<256> doc;
                DeserializationError error = deserializeJson(doc, payload, length);
                if (error) {
                    Serial.print("JSON Deserialization Error: ");
                    Serial.println(error.c_str());
                    return;
                }

                if (doc.containsKey("command")) {
                    String cmd = doc["command"].as<String>();
                    
                    if (cmd == "toggle_relay") {
                        bool state = doc["state"].as<bool>();
                        xSemaphoreTake(telemetryMutex, portMAX_DELAY);
                        relayState = state;
                        xSemaphoreGive(telemetryMutex);

                        if (relayState) {
                            digitalWrite(PIN_RELAY, RELAY_ACTIVE_LOW ? LOW : HIGH); // ON
                        } else {
                            digitalWrite(PIN_RELAY, RELAY_ACTIVE_LOW ? HIGH : LOW); // OFF
                        }
                        Serial.printf("WebSocket CMD: Relay toggled to %s\n", relayState ? "ON" : "OFF");
                    }
                    else if (cmd == "trigger_buzzer") {
                        Serial.println("WebSocket CMD: Buzzing");
                        // Buzz short dual pulse
                        digitalWrite(PIN_BUZZER, HIGH); delay(150);
                        digitalWrite(PIN_BUZZER, LOW);  delay(100);
                        digitalWrite(PIN_BUZZER, HIGH); delay(150);
                        digitalWrite(PIN_BUZZER, LOW);
                    }
                    else if (cmd == "trigger_ota") {
                        if (doc.containsKey("url")) {
                            pendingOtaUrl = doc["url"].as<String>();
                            triggerOtaFlag = true;
                            Serial.printf("WebSocket CMD: Queued OTA update from URL: %s\n", pendingOtaUrl.c_str());
                        }
                    }
                }
            }
            break;
        case WStype_BIN:
            Serial.println("WebSocket Client: Binary payload received (not supported).");
            break;
        default:
            break;
    }
}

// ==========================================
// Central Self Server OTA Pulling
// ==========================================
void performOtaUpdate(const String &url) {
    Serial.println("OTA: Connecting to server firmware endpoint...");
    
    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("OTA Update...");
    lcd.setCursor(0, 1);
    lcd.print("Downloading BIN");

    WiFiClient client;
    t_httpUpdate_return ret = httpUpdate.update(client, url);

    switch (ret) {
        case HTTP_UPDATE_FAILED:
            Serial.printf("OTA Error (%d): %s\n", httpUpdate.getLastError(), httpUpdate.getLastErrorString().c_str());
            lcd.clear();
            lcd.setCursor(0, 0);
            lcd.print("OTA Failed!");
            lcd.setCursor(0, 1);
            lcd.print(httpUpdate.getLastErrorString().substring(0, 16));
            delay(3000);
            break;
            
        case HTTP_UPDATE_NO_UPDATES:
            Serial.println("OTA: No firmware updates available.");
            lcd.clear();
            lcd.setCursor(0, 0);
            lcd.print("OTA: No Updates");
            delay(2000);
            break;
            
        case HTTP_UPDATE_OK:
            Serial.println("OTA: Update successful! Rebooting...");
            lcd.clear();
            lcd.setCursor(0, 0);
            lcd.print("OTA Success!");
            lcd.setCursor(0, 1);
            lcd.print("Rebooting...");
            delay(2000);
            ESP.restart();
            break;
    }
}

// ==========================================
// LCD Display Driver
// ==========================================
void updateLcdDisplay() {
    unsigned long now = millis();
    if (now - lastDisplaySwitch >= 4000) { // Switch page every 4 seconds
        lastDisplaySwitch = now;
        displayPage = (displayPage + 1) % 2;
        lcd.clear();
    }

    float v, i, p, e, pf, f;
    bool r_state;

    xSemaphoreTake(telemetryMutex, portMAX_DELAY);
    v = voltageRMS;
    i = currentRMS;
    p = activePower;
    e = energyConsumption;
    pf = powerFactor;
    f = frequency;
    r_state = relayState;
    xSemaphoreGive(telemetryMutex);

    // If alarms are active, overwrite the display with critical safety warnings
    if (alarmOverVoltage || alarmUnderVoltage || alarmOverCurrent) {
        lcd.setCursor(0, 0);
        lcd.print("** SAFETY TRIP **");
        lcd.setCursor(0, 1);
        if (alarmOverVoltage) lcd.print("Over Voltage!    ");
        else if (alarmUnderVoltage) lcd.print("Under Voltage!   ");
        else if (alarmOverCurrent) lcd.print("Over Current!    ");
        return;
    }

    if (displayPage == 0) {
        // Page 0: Voltage, Current, Power
        // Line 1: "V:230.5V  F:50.0"
        lcd.setCursor(0, 0);
        lcd.printf("V:%5.1fV F:%4.1f", v, f);
        
        // Line 2: "I: 1.25A  P: 287W"
        lcd.setCursor(0, 1);
        if (p >= 1000.0) {
            lcd.printf("I:%5.2fA P:%4.1fkW", i, p/1000.0);
        } else {
            lcd.printf("I:%5.2fA P:%4.0fW", i, p);
        }
    } else {
        // Page 1: Energy, PF, Relay State
        // Line 1: "E: 12.3456 kWh"
        lcd.setCursor(0, 0);
        lcd.printf("E:%8.4fkWh", e);
        
        // Line 2: "Relay:ON  PF:0.97"
        lcd.setCursor(0, 1);
        lcd.printf("Relay:%3s PF:%4.2f", r_state ? "ON" : "OFF", pf);
    }
}

// ==========================================
// EEPROM / Preferences Helpers
// ==========================================
void loadEnergyPreference() {
    preferences.begin("energy_meter", false); // Read/write mode
    energyConsumption = preferences.getFloat("energy", 0.0);
    preferences.end();
    Serial.printf("Preferences: Loaded persisted energy: %.4f kWh\n", energyConsumption);
}

void saveEnergyPreference() {
    preferences.begin("energy_meter", false);
    preferences.putFloat("energy", energyConsumption);
    preferences.end();
    Serial.printf("Preferences: Saved energy consumption: %.4f kWh\n", energyConsumption);
}
