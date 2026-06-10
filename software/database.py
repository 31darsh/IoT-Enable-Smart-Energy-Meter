import os
import sqlite3
import threading
from datetime import datetime
from openpyxl import Workbook, load_workbook

class DatabaseManager:
    def __init__(self, data_dir="data"):
        self.data_dir = data_dir
        os.makedirs(self.data_dir, exist_ok=True)
        
        self.db_path = os.path.join(self.data_dir, "energy_data.db")
        self.xlsx_path = os.path.join(self.data_dir, "energy_log.xlsx")
        
        self.buffer = []
        self.buffer_limit = 10  # Write to file when 10 readings accumulate (approx. every 10 seconds)
        self.lock = threading.Lock()
        
        self.init_sqlite()
        self.init_excel()

    def init_sqlite(self):
        """Initialize SQLite database and create historical logging table if it doesn't exist."""
        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS telemetry_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT,
                voltage REAL,
                current REAL,
                active_power REAL,
                apparent_power REAL,
                power_factor REAL,
                frequency REAL,
                energy REAL,
                relay_state INTEGER,
                alarm_ov INTEGER,
                alarm_uv INTEGER,
                alarm_oc INTEGER
            )
        """)
        conn.commit()
        conn.close()
        print(f"SQLite: Database initialized at {self.db_path}")

    def init_excel(self):
        """Create the Excel file database and write headers if it doesn't exist yet, or repair if corrupted."""
        need_recreate = False
        if not os.path.exists(self.xlsx_path):
            need_recreate = True
        else:
            # Validate if it is a readable zip workbook
            try:
                wb = load_workbook(self.xlsx_path)
                wb.close()
            except Exception:
                print("Excel: File is corrupted. Re-creating and syncing from SQLite...")
                need_recreate = True
        
        if need_recreate:
            self.recreate_excel_from_db()

    def recreate_excel_from_db(self):
        """Recreates the Excel workbook and populates it with all rows from SQLite telemetry_history."""
        with self.lock:
            if os.path.exists(self.xlsx_path):
                try:
                    os.remove(self.xlsx_path)
                except Exception as e:
                    print(f"Error removing corrupted Excel file: {e}")
            
            wb = Workbook()
            ws = wb.active
            ws.title = "Energy Log"
            
            headers = [
                "Timestamp", 
                "Voltage (V)", 
                "Current (A)", 
                "Active Power (W)", 
                "Apparent Power (VA)", 
                "Power Factor", 
                "Frequency (Hz)", 
                "Cumulative Energy (kWh)", 
                "Relay State", 
                "Alarms"
            ]
            ws.append(headers)
            
            # Style headers
            for col in range(1, len(headers) + 1):
                ws.cell(row=1, column=col).font = ws.cell(row=1, column=col).font.copy(bold=True)
                
            # Query SQLite for all historical logs
            try:
                conn = sqlite3.connect(self.db_path)
                cursor = conn.cursor()
                cursor.execute("""
                    SELECT timestamp, voltage, current, active_power, apparent_power, power_factor, frequency, energy, relay_state, alarm_ov, alarm_uv, alarm_oc
                    FROM telemetry_history 
                    ORDER BY id ASC
                """)
                rows = cursor.fetchall()
                conn.close()
                
                for row in rows:
                    alarms = []
                    if row[9]: alarms.append("OverVoltage")
                    if row[10]: alarms.append("UnderVoltage")
                    if row[11]: alarms.append("OverCurrent")
                    alarms_str = ", ".join(alarms) if alarms else "Normal"
                    
                    row_data = [
                        row[0],
                        row[1],
                        row[2],
                        row[3],
                        row[4],
                        row[5],
                        row[6],
                        row[7],
                        "ON" if row[8] else "OFF",
                        alarms_str
                    ]
                    ws.append(row_data)
            except Exception as e:
                print(f"Error loading historical logs to Excel: {e}")
                
            try:
                wb.save(self.xlsx_path)
                print(f"Excel: Successfully recreated and populated workbook from SQLite database.")
            except Exception as e:
                print(f"Error saving recreated Excel workbook: {e}")

    def log_telemetry(self, data: dict):
        """Buffers the telemetry packet. Flushes to disk if buffer limit is met."""
        with self.lock:
            # Add timestamp to the packet
            data['timestamp'] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            self.buffer.append(data)
            
        # Flush if buffer reaches limit
        if len(self.buffer) >= self.buffer_limit:
            self.flush()

    def flush(self):
        """Flushes the memory buffer by writing rows to SQLite and Excel in a thread-safe way."""
        with self.lock:
            if not self.buffer:
                return
            
            # Copy and clear buffer immediately to minimize lock duration
            logs_to_write = list(self.buffer)
            self.buffer.clear()

        # 1. Write to SQLite
        try:
            conn = sqlite3.connect(self.db_path)
            cursor = conn.cursor()
            for log in logs_to_write:
                cursor.execute("""
                    INSERT INTO telemetry_history 
                    (timestamp, voltage, current, active_power, apparent_power, power_factor, frequency, energy, relay_state, alarm_ov, alarm_uv, alarm_oc)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    log['timestamp'],
                    log.get('voltage', 0.0),
                    log.get('current', 0.0),
                    log.get('active_power', 0.0),
                    log.get('apparent_power', 0.0),
                    log.get('power_factor', 1.0),
                    log.get('frequency', 0.0),
                    log.get('energy', 0.0),
                    1 if log.get('relay_state', True) else 0,
                    1 if log.get('alarm_ov', False) else 0,
                    1 if log.get('alarm_uv', False) else 0,
                    1 if log.get('alarm_oc', False) else 0
                ))
            conn.commit()
            conn.close()
            # print(f"SQLite: Wrote {len(logs_to_write)} rows successfully.")
        except Exception as e:
            print(f"Error writing to SQLite: {e}")

        # 2. Write to Excel (.xlsx)
        try:
            wb = load_workbook(self.xlsx_path)
            ws = wb.active
            
            for log in logs_to_write:
                # Format alarms string
                alarms = []
                if log.get('alarm_ov', False): alarms.append("OverVoltage")
                if log.get('alarm_uv', False): alarms.append("UnderVoltage")
                if log.get('alarm_oc', False): alarms.append("OverCurrent")
                alarms_str = ", ".join(alarms) if alarms else "Normal"

                row_data = [
                    log['timestamp'],
                    log.get('voltage', 0.0),
                    log.get('current', 0.0),
                    log.get('active_power', 0.0),
                    log.get('apparent_power', 0.0),
                    log.get('power_factor', 1.0),
                    log.get('frequency', 0.0),
                    log.get('energy', 0.0),
                    "ON" if log.get('relay_state', True) else "OFF",
                    alarms_str
                ]
                ws.append(row_data)
                
            wb.save(self.xlsx_path)
            # print(f"Excel: Appended {len(logs_to_write)} rows to sheet.")
        except Exception as e:
            print(f"Error writing to Excel: {e}")

    def get_latest_logs(self, limit=50):
        """Retrieve the last N records from SQLite database for display on the front-end."""
        try:
            conn = sqlite3.connect(self.db_path)
            conn.row_factory = sqlite3.Row
            cursor = conn.cursor()
            cursor.execute("""
                SELECT timestamp, voltage, current, active_power, apparent_power, power_factor, frequency, energy, relay_state, alarm_ov, alarm_uv, alarm_oc
                FROM telemetry_history 
                ORDER BY id DESC 
                LIMIT ?
            """, (limit,))
            rows = cursor.fetchall()
            conn.close()
            
            # Convert to list of dicts
            return [dict(row) for row in rows]
        except Exception as e:
            print(f"Error reading historical logs: {e}")
            return []
