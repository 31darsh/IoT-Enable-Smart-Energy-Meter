#ifndef DASHBOARD_H
#define DASHBOARD_H

#include <Arduino.h>

const char LOCAL_DASHBOARD_HTML[] PROGMEM = R"rawhtml(
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>ESP32 Smart Energy Meter (Local)</title>
    <style>
        :root {
            --primary: #6366f1;
            --success: #10b981;
            --danger: #ef4444;
            --warning: #f59e0b;
            --bg: #0f172a;
            --card-bg: rgba(30, 41, 59, 0.7);
            --text: #f8fafc;
            --text-muted: #94a3b8;
        }

        * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
            font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
        }

        body {
            background-color: var(--bg);
            color: var(--text);
            min-height: 100vh;
            display: flex;
            flex-direction: column;
            align-items: center;
            padding: 2rem 1rem;
            background-image: radial-gradient(circle at top right, rgba(99, 102, 241, 0.15), transparent),
                              radial-gradient(circle at bottom left, rgba(16, 185, 129, 0.1), transparent);
            background-attachment: fixed;
        }

        header {
            text-align: center;
            margin-bottom: 2rem;
            width: 100%;
            max-width: 800px;
        }

        header h1 {
            font-size: 2.2rem;
            font-weight: 700;
            background: linear-gradient(to right, #818cf8, #34d399);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
            margin-bottom: 0.5rem;
        }

        header p {
            color: var(--text-muted);
            font-size: 1rem;
        }

        .container {
            width: 100%;
            max-width: 800px;
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
            gap: 1.5rem;
            margin-bottom: 2rem;
        }

        .card {
            background: var(--card-bg);
            backdrop-filter: blur(10px);
            border: 1px solid rgba(255, 255, 255, 0.05);
            border-radius: 16px;
            padding: 1.5rem;
            display: flex;
            flex-direction: column;
            position: relative;
            overflow: hidden;
            transition: transform 0.2s ease, box-shadow 0.2s ease;
        }

        .card::before {
            content: '';
            position: absolute;
            top: 0;
            left: 0;
            width: 4px;
            height: 100%;
            background: var(--primary);
        }

        .card.success::before { background: var(--success); }
        .card.danger::before { background: var(--danger); }
        .card.warning::before { background: var(--warning); }

        .card:hover {
            transform: translateY(-2px);
            box-shadow: 0 10px 20px rgba(0, 0, 0, 0.2);
        }

        .card-title {
            color: var(--text-muted);
            font-size: 0.85rem;
            text-transform: uppercase;
            letter-spacing: 1px;
            margin-bottom: 0.5rem;
        }

        .card-value {
            font-size: 2rem;
            font-weight: 700;
            display: flex;
            align-items: baseline;
            gap: 0.2rem;
        }

        .card-unit {
            font-size: 1rem;
            color: var(--text-muted);
            font-weight: 500;
        }

        .control-panel {
            width: 100%;
            max-width: 800px;
            background: var(--card-bg);
            backdrop-filter: blur(10px);
            border: 1px solid rgba(255, 255, 255, 0.05);
            border-radius: 16px;
            padding: 1.5rem;
            margin-bottom: 2rem;
            display: flex;
            flex-wrap: wrap;
            gap: 1.5rem;
            justify-content: space-between;
            align-items: center;
        }

        .control-group {
            display: flex;
            align-items: center;
            gap: 1rem;
        }

        .btn {
            background: var(--primary);
            color: var(--text);
            border: none;
            padding: 0.75rem 1.5rem;
            font-size: 1rem;
            font-weight: 600;
            border-radius: 8px;
            cursor: pointer;
            transition: background 0.2s;
        }

        .btn:hover {
            opacity: 0.9;
        }

        .btn-danger {
            background: var(--danger);
        }

        .switch-btn {
            position: relative;
            display: inline-block;
            width: 60px;
            height: 34px;
        }

        .switch-btn input {
            opacity: 0;
            width: 0;
            height: 0;
        }

        .slider {
            position: absolute;
            cursor: pointer;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background-color: #475569;
            transition: .4s;
            border-radius: 34px;
        }

        .slider:before {
            position: absolute;
            content: "";
            height: 26px;
            width: 26px;
            left: 4px;
            bottom: 4px;
            background-color: white;
            transition: .4s;
            border-radius: 50%;
        }

        input:checked + .slider {
            background-color: var(--success);
        }

        input:focus + .slider {
            box-shadow: 0 0 1px var(--success);
        }

        input:checked + .slider:before {
            transform: translateX(26px);
        }

        .ota-panel {
            width: 100%;
            max-width: 800px;
            background: rgba(30, 41, 59, 0.4);
            border: 1px dashed rgba(255, 255, 255, 0.1);
            border-radius: 16px;
            padding: 1.5rem;
            text-align: center;
        }

        .ota-panel h3 {
            margin-bottom: 1rem;
            color: var(--text);
        }

        .file-input-wrapper {
            margin-bottom: 1rem;
        }

        .progress-bar-container {
            width: 100%;
            background-color: #334155;
            height: 10px;
            border-radius: 5px;
            margin-top: 1rem;
            display: none;
            overflow: hidden;
        }

        .progress-bar {
            height: 100%;
            width: 0%;
            background-color: var(--primary);
            transition: width 0.1s;
        }

        .status-badge {
            font-size: 0.8rem;
            padding: 0.25rem 0.5rem;
            border-radius: 4px;
            font-weight: 600;
        }
        .status-connected { background: rgba(16, 185, 129, 0.2); color: var(--success); }
        .status-disconnected { background: rgba(239, 68, 68, 0.2); color: var(--danger); }

        @media (max-width: 480px) {
            header h1 { font-size: 1.8rem; }
            .control-panel { flex-direction: column; align-items: stretch; }
            .control-group { justify-content: space-between; }
        }
    </style>
</head>
<body>

    <header>
        <h1>Smart Energy Meter</h1>
        <p>Local Hardware Dashboard &bull; <span id="conn-status" class="status-badge status-disconnected">DISCONNECTED</span></p>
    </header>

    <div class="container">
        <div class="card">
            <div class="card-title">Voltage</div>
            <div class="card-value" id="val-voltage">0.0<span class="card-unit">V</span></div>
        </div>
        <div class="card success">
            <div class="card-title">Current</div>
            <div class="card-value" id="val-current">0.000<span class="card-unit">A</span></div>
        </div>
        <div class="card primary">
            <div class="card-title">Active Power</div>
            <div class="card-value" id="val-power">0.0<span class="card-unit">W</span></div>
        </div>
        <div class="card warning">
            <div class="card-title">Frequency</div>
            <div class="card-value" id="val-frequency">0.0<span class="card-unit">Hz</span></div>
        </div>
        <div class="card info">
            <div class="card-title">Energy Consumed</div>
            <div class="card-value" id="val-energy">0.000<span class="card-unit">kWh</span></div>
        </div>
        <div class="card danger">
            <div class="card-title">Power Factor</div>
            <div class="card-value" id="val-pf">0.00</div>
        </div>
    </div>

    <div class="control-panel">
        <div class="control-group">
            <h3>Load Relay Control</h3>
            <label class="switch-btn">
                <input type="checkbox" id="relay-toggle" onchange="toggleRelay(this)">
                <span class="slider"></span>
            </label>
        </div>
        <div class="control-group">
            <h3>Buzzer Alarm</h3>
            <button class="btn" onclick="triggerBuzzer()">Beep Buzzer</button>
        </div>
    </div>

    <div class="ota-panel">
        <h3>Local Firmware OTA Update</h3>
        <form id="upload_form" enctype="multipart/form-data" method="POST" action="/update">
            <div class="file-input-wrapper">
                <input type="file" name="update" id="file_input" accept=".bin" style="color: var(--text-muted)">
            </div>
            <button type="button" class="btn btn-danger" onclick="uploadFirmware()">Flash Firmware</button>
        </form>
        <div class="progress-bar-container" id="prg-container">
            <div class="progress-bar" id="prg-bar"></div>
        </div>
        <p id="upload-status" style="margin-top: 0.5rem; color: var(--text-muted)"></p>
    </div>

    <script>
        function updateData() {
            fetch('/api/data')
                .then(response => response.json())
                .then(data => {
                    document.getElementById('val-voltage').innerHTML = data.voltage.toFixed(1) + '<span class="card-unit">V</span>';
                    document.getElementById('val-current').innerHTML = data.current.toFixed(3) + '<span class="card-unit">A</span>';
                    document.getElementById('val-power').innerHTML = data.active_power.toFixed(1) + '<span class="card-unit">W</span>';
                    document.getElementById('val-frequency').innerHTML = data.frequency.toFixed(2) + '<span class="card-unit">Hz</span>';
                    document.getElementById('val-energy').innerHTML = data.energy.toFixed(4) + '<span class="card-unit">kWh</span>';
                    document.getElementById('val-pf').innerHTML = data.power_factor.toFixed(2);
                    
                    document.getElementById('relay-toggle').checked = data.relay_state;
                    
                    const conn = document.getElementById('conn-status');
                    conn.className = "status-badge status-connected";
                    conn.textContent = "LIVE";
                })
                .catch(err => {
                    console.error('Error fetching data:', err);
                    const conn = document.getElementById('conn-status');
                    conn.className = "status-badge status-disconnected";
                    conn.textContent = "OFFLINE";
                });
        }

        function toggleRelay(element) {
            const state = element.checked ? 1 : 0;
            fetch(`/api/relay?state=${state}`, { method: 'POST' })
                .then(response => response.json())
                .then(data => {
                    console.log('Relay state updated:', data);
                })
                .catch(err => console.error('Error toggling relay:', err));
        }

        function triggerBuzzer() {
            fetch('/api/buzzer', { method: 'POST' })
                .then(response => response.json())
                .then(data => console.log('Buzzer beeped'))
                .catch(err => console.error('Error triggering buzzer:', err));
        }

        function uploadFirmware() {
            const fileInput = document.getElementById('file_input');
            if (fileInput.files.length === 0) {
                alert('Please select a firmware .bin file first.');
                return;
            }

            const file = fileInput.files[0];
            const formData = new FormData();
            formData.append('update', file);

            const xhr = new XMLHttpRequest();
            xhr.open('POST', '/update', true);

            document.getElementById('prg-container').style.display = 'block';
            document.getElementById('upload-status').textContent = 'Uploading firmware...';

            xhr.upload.onprogress = function(e) {
                if (e.lengthComputable) {
                    const percentComplete = (e.loaded / e.total) * 100;
                    document.getElementById('prg-bar').style.width = percentComplete + '%';
                }
            };

            xhr.onload = function() {
                if (xhr.status === 200) {
                    document.getElementById('upload-status').style.color = '#10b981';
                    document.getElementById('upload-status').textContent = 'Update Success! Device is rebooting...';
                    setTimeout(() => {
                        window.location.reload();
                    }, 5000);
                } else {
                    document.getElementById('upload-status').style.color = '#ef4444';
                    document.getElementById('upload-status').textContent = 'Update Failed. Server returned: ' + xhr.responseText;
                }
            };

            xhr.onerror = function() {
                document.getElementById('upload-status').style.color = '#ef4444';
                document.getElementById('upload-status').textContent = 'Error uploading file.';
            };

            xhr.send(formData);
        }

        // Poll data every 1 second
        setInterval(updateData, 1000);
        updateData();
    </script>
</body>
</html>
)rawhtml";

#endif // DASHBOARD_H
