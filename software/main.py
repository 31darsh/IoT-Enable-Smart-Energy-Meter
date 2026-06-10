import os
import shutil
import socket
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, UploadFile, File, Request, HTTPException
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from database import DatabaseManager
import json
import asyncio

# Setup storage directories
os.makedirs("data", exist_ok=True)
os.makedirs("firmware_bin", exist_ok=True)
os.makedirs("static", exist_ok=True)

from contextlib import asynccontextmanager

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Start background task to flush excel logging buffer every 10 seconds
    async def periodic_flush():
        while True:
            await asyncio.sleep(10)
            db_manager.flush()
    flush_task = asyncio.create_task(periodic_flush())
    
    yield
    
    # Clean up on shutdown
    flush_task.cancel()
    try:
        await flush_task
    except asyncio.CancelledError:
        pass
    db_manager.flush()  # Final flush

app = FastAPI(title="Smart Energy Meter Dashboard Server", lifespan=lifespan)


# Allow CORS for easier testing
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize Database & Excel Logger
db_manager = DatabaseManager()

# WebSocket connections tracking
device_ws: WebSocket = None
client_wss = set()

# Simulation state
simulation_active = False

# Helper: Get Server Local IP Address
def get_local_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        # Doesn't even need to be reachable
        s.connect(('10.255.255.255', 1))
        IP = s.getsockname()[0]
    except Exception:
        IP = '127.0.0.1'
    finally:
        s.close()
    return IP

# Helper: Broadcast device status to all web clients
async def broadcast_device_status(online: bool):
    if client_wss:
        status_data = {"type": "device_status", "online": online}
        broadcast_tasks = [
            client.send_text(json.dumps(status_data)) 
            for client in client_wss
        ]
        await asyncio.gather(*broadcast_tasks, return_exceptions=True)



# ==========================================
# 1. HTTP Endpoint Routing
# ==========================================

@app.get("/api/history")
async def get_history():
    """Returns the last 50 telemetry logs for initializing the GUI data table."""
    return db_manager.get_latest_logs(limit=50)

@app.get("/api/download")
async def download_excel():
    """Forces buffer write and downloads the current Excel log database."""
    db_manager.flush()  # Ensure buffer is written to Excel file
    file_path = db_manager.xlsx_path
    if os.path.exists(file_path):
        return FileResponse(
            path=file_path, 
            filename="energy_log.xlsx", 
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        )
    raise HTTPException(status_code=404, detail="Excel database log not found yet.")

@app.post("/api/ota/upload")
async def upload_firmware(request: Request, file: UploadFile = File(...)):
    """Handles admin uploading a firmware binary and triggers OTA update to the ESP32."""
    global device_ws
    
    if not file.filename.endswith(".bin"):
        raise HTTPException(status_code=400, detail="Only compiled firmware .bin files are accepted.")
    
    # Save firmware binary file locally
    dest_path = os.path.join("firmware_bin", "firmware.bin")
    with open(dest_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)
    
    print(f"OTA: Firmware uploaded successfully. Saved to {dest_path}")
    
    # Check if the ESP32 device is currently connected
    if device_ws is not None:
        # Determine server's address to point the ESP32 where to download the binary
        # If host is localhost/loopback, substitute it with the network IP so the ESP32 can connect
        host_port = request.url.netloc
        host_parts = host_port.split(":")
        host = host_parts[0]
        port = host_parts[1] if len(host_parts) > 1 else "80"
        if host in ("localhost", "127.0.0.1", "::1"):
            host = get_local_ip()
            host_port = f"{host}:{port}"
        ota_url = f"http://{host_port}/static_firmware/firmware.bin"
        
        # Trigger OTA command over WebSocket
        ota_cmd = {
            "command": "trigger_ota",
            "url": ota_url
        }
        try:
            await device_ws.send_text(json.dumps(ota_cmd))
            print(f"OTA: Triggered ESP32 update command. URL: {ota_url}")
            return {"status": "success", "message": "Firmware uploaded. OTA command sent to device."}
        except Exception as e:
            print(f"OTA Error sending command: {e}")
            return {"status": "error", "message": "Failed to transmit update command to device."}
    else:
        return {
            "status": "warning", 
            "message": f"Firmware uploaded, but ESP32 device is offline. The ESP32 can download the update from http://{get_local_ip()}:8000/static_firmware/firmware.bin when online."
        }

# ==========================================
# 2. WebSocket Router Logic
# ==========================================

@app.websocket("/ws/device")
async def websocket_device(websocket: WebSocket):
    """Endpoint for ESP32 hardware client connection."""
    global device_ws
    await websocket.accept()
    device_ws = websocket
    print("WebSocket: ESP32 device connected successfully.")
    
    # Broadcast online status to dashboard clients
    asyncio.create_task(broadcast_device_status(True))
    
    try:
        while True:
            # Receive real-time telemetry from ESP32
            data_str = await websocket.receive_text()
            try:
                data = json.loads(data_str)
                
                # Squelch device registration messages, log actual telemetry
                if data.get("type") == "register":
                    print("WebSocket: Registered device name:", data.get("device"))
                    continue
                
                # If simulation mode is active, discard real hardware telemetry packets
                if simulation_active:
                    continue
                
                # Log telemetry to buffer database (SQLite & Excel)
                db_manager.log_telemetry(data)
                
                # Broadcast data in real-time to all web client dashboards
                if client_wss:
                    # Inject current timestamp for client visualization synchronization
                    import datetime
                    data["timestamp"] = datetime.datetime.now().strftime("%H:%M:%S")
                    
                    broadcast_tasks = [
                        client.send_text(json.dumps(data)) 
                        for client in client_wss
                    ]
                    await asyncio.gather(*broadcast_tasks, return_exceptions=True)
            except json.JSONDecodeError:
                print("WebSocket: Invalid JSON string received from ESP32.")
    except WebSocketDisconnect:
        print("WebSocket: ESP32 device disconnected.")
    finally:
        device_ws = None
        # Broadcast offline status to dashboard clients
        loop = asyncio.get_event_loop()
        if loop.is_running():
            loop.create_task(broadcast_device_status(False))

@app.websocket("/ws/client")
async def websocket_client(websocket: WebSocket):
    """Endpoint for client dashboards (web users)."""
    await websocket.accept()
    client_wss.add(websocket)
    print(f"WebSocket: Dashboard client connected. Active clients: {len(client_wss)}")
    
    # Send current device status to the newly connected client immediately
    try:
        await websocket.send_text(json.dumps({
            "type": "device_status", 
            "online": (device_ws is not None)
        }))
    except Exception as e:
        print(f"Error sending initial status: {e}")
    
    try:
        while True:
            # Listen for command packets from client dashboards (Relay toggles / Buzzer beeps)
            cmd_str = await websocket.receive_text()
            cmd_data = json.loads(cmd_str)
            print("WebSocket Client CMD:", cmd_data)
            
            # Forward command to ESP32 device if online
            if device_ws is not None:
                await device_ws.send_text(json.dumps(cmd_data))
            else:
                # Notify client that hardware is offline
                await websocket.send_text(json.dumps({
                    "type": "error",
                    "message": "Cannot perform operation: Hardware Device is Offline."
                }))
    except WebSocketDisconnect:
        client_wss.remove(websocket)
        print(f"WebSocket: Dashboard client disconnected. Active clients: {len(client_wss)}")
    except Exception as e:
        print(f"WebSocket Client error: {e}")
        if websocket in client_wss:
            client_wss.remove(websocket)

# ==========================================
# 2.5 Simulation Controls REST API
# ==========================================

@app.get("/api/simulation/status")
async def get_simulation_status():
    global simulation_active
    return {"simulation_active": simulation_active}

@app.post("/api/simulation/toggle")
async def toggle_simulation(request: Request):
    global simulation_active
    try:
        body = await request.json()
        state = body.get("active", False)
        simulation_active = bool(state)
        print(f"Simulation Mode: {'ENABLED' if simulation_active else 'DISABLED'}")
        return {"status": "success", "simulation_active": simulation_active}
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid payload: {str(e)}")

@app.post("/api/simulate")
async def simulate_data(data: dict):
    global simulation_active, client_wss
    if not simulation_active:
        raise HTTPException(status_code=400, detail="Simulation mode is not active.")
    
    # Log simulated telemetry to SQLite & Excel
    db_manager.log_telemetry(data)
    
    # Broadcast to all client dashboards in real-time
    if client_wss:
        import datetime
        data["timestamp"] = datetime.datetime.now().strftime("%H:%M:%S")
        broadcast_tasks = [
            client.send_text(json.dumps(data)) 
            for client in client_wss
        ]
        await asyncio.gather(*broadcast_tasks, return_exceptions=True)
        
    return {"status": "success"}

# ==========================================
# 3. Static Files & Frontend Mounts
# ==========================================
# Serve static firmware files for OTA updates
app.mount("/static_firmware", StaticFiles(directory="firmware_bin"), name="static_firmware")

# Serve the static user interface files
app.mount("/", StaticFiles(directory="static", html=True), name="static")

if __name__ == "__main__":
    import uvicorn
    server_ip = get_local_ip()
    print("======================================================")
    print(f"Smart Energy Meter Central Server starting...")
    print(f"Local Server Web Dashboard: http://localhost:8000")
    print(f"Access within Local Network: http://{server_ip}:8000")
    print(f"ESP32 firmware config host:  \"{server_ip}\"")
    print("======================================================")
    uvicorn.run(app, host="0.0.0.0", port=8000)
