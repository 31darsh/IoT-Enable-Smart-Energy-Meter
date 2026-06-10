#ifndef CONFIG_H
#define CONFIG_H

#include <Arduino.h>

// ==========================================
// 1. Wi-Fi & Central Server Settings
// ==========================================
// Replace with your local Wi-Fi credentials
#define WIFI_SSID     "YOUR_SSID"
#define WIFI_PASSWORD "YOUR_PASSWORD"

// Central backend server IP and port
// For local testing on Windows, use the server machine's IP (e.g., "192.168.1.10")
//CHANGE THIS IP TO THE YOUR LAPTOP IPV4
#define SERVER_HOST   "192.168.31.101"
#define SERVER_PORT   8000

// ==========================================
// 2. Hardware Pin Definitions
// ==========================================
// Analog inputs for AC waveform sampling (Use ADC1 pins to avoid conflicts with Wi-Fi)
#define PIN_VOLTAGE_SENSOR   34  // GPIO 34 (ADC1_CH6) - ZMPT101B OUT
#define PIN_CURRENT_SENSOR   35  // GPIO 35 (ADC1_CH7) - ACS712 OUT

// Digital outputs
#define PIN_RELAY            26  // GPIO 26 - Controls 5V Relay
#define PIN_BUZZER           27  // GPIO 27 - Active buzzer control pin

// I2C LCD Configuration
#define LCD_I2C_ADDR         0x27 // Typically 0x27 or 0x3F
#define LCD_COLS             16   // 16 columns (compatible with 16x2 and 20x4)
#define LCD_ROWS             2    // 2 rows

// ==========================================
// 3. Electrical & Sampling Parameters
// ==========================================
#define GRID_FREQUENCY       50.0 // 50 Hz grid (20ms cycle period)
#define SAMPLING_RATE_HZ     1000 // 1 kHz sampling rate (1 sample every 1 ms)

// Duration of sampling window (200 ms covers exactly 10 cycles of 50 Hz)
#define SAMPLING_WINDOW_MS   200  
#define TOTAL_SAMPLES        ((SAMPLING_RATE_HZ * SAMPLING_WINDOW_MS) / 1000)

// ==========================================
// 4. Calibration Parameters
// ==========================================
// Zero-point offset for ESP32 ADC (12-bit = 0 to 4095). 
// Theoretically centered around 1.65V (ADC value ~2048) or VCC/2.
// Note: We track this offset dynamically during the sampling loop, 
// but these are the starting baseline values.
#define ADC_OFFSET_V_START   2048.0
#define ADC_OFFSET_I_START   2048.0

// Calibration factors (Empirical multipliers to get actual Volts and Amps)
// Users can adjust these to calibrate the readings against a Multimeter
#define VOLTAGE_CAL_FACTOR   0.4253  // Calibrated multiplier for ZMPT101B sensor
#define CURRENT_CAL_FACTOR   0.0152  // Tune this so I_RMS matches the load (e.g. 1.0A for a 230W bulb)

// Safety thresholds
#define OVER_VOLTAGE_THRESHOLD   265.0  // Volts RMS
#define UNDER_VOLTAGE_THRESHOLD  180.0  // Volts RMS
#define OVER_CURRENT_THRESHOLD   5.0    // Amps RMS (5A is the sensor limit)

// Relay config
#define RELAY_ACTIVE_LOW     false   // Set to true if relay triggers on LOW voltage

#endif // CONFIG_H
