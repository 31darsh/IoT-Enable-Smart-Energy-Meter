// ==========================================
// 0. Smart IoT Secure Gateway Login & Boot
// ==========================================
window.addEventListener('DOMContentLoaded', () => {
    const loginScreen = document.getElementById('login-screen');
    const bootScreen = document.getElementById('boot-screen');
    
    // Check if already authenticated in this browser session
    if (sessionStorage.getItem('gridsync_auth') === 'true') {
        loginScreen.style.display = 'none';
        bootScreen.style.display = 'flex';
        startBootSequence();
    } else {
        loginScreen.style.display = 'flex';
        bootScreen.style.display = 'none';
    }
    
    // Sync simulation mode status from backend
    fetch('/api/simulation/status')
        .then(res => res.json())
        .then(data => {
            const toggleBtn = document.getElementById('simulation-toggle-btn');
            if (toggleBtn) {
                toggleBtn.checked = data.simulation_active;
                updateSimulationUI(data.simulation_active);
            }
        })
        .catch(err => console.error("Error fetching simulation status:", err));

    // Restore sidebar collapse state from localStorage
    if (localStorage.getItem('sidebar_collapsed') === 'true') {
        collapseSidebar();
    } else {
        expandSidebar();
    }
});

function handleLogin(event) {
    event.preventDefault();
    const usernameInput = document.getElementById('login-username').value;
    const passwordInput = document.getElementById('login-password').value;
    const errorMsg = document.getElementById('login-error');
    
    // Default Gateway Credentials
    if (usernameInput === 'admin' && passwordInput === 'admin123') {
        errorMsg.style.display = 'none';
        sessionStorage.setItem('gridsync_auth', 'true');
        
        // Fade out login box smoothly
        const loginScreen = document.getElementById('login-screen');
        const bootScreen = document.getElementById('boot-screen');
        
        loginScreen.style.opacity = '0';
        loginScreen.style.transform = 'scale(0.96)';
        
        setTimeout(() => {
            loginScreen.style.display = 'none';
            bootScreen.style.display = 'flex';
            startBootSequence();
        }, 500);
    } else {
        errorMsg.textContent = "ACCESS DENIED: INVALID CREDENTIALS";
        errorMsg.style.display = 'block';
        document.getElementById('login-password').value = '';
    }
}

function startBootSequence() {
    const bootScreen = document.getElementById('boot-screen');
    const bootProgressBar = document.getElementById('boot-progress-bar');
    const bootStatusText = document.getElementById('boot-status');
    const appLayout = document.querySelector('.app-layout');
    
    const statusMessages = [
        { progress: 0, text: "INITIALIZING GRID SYNC ENGINE..." },
        { progress: 15, text: "LINKING LOCAL WEBSOCKET GATEWAY..." },
        { progress: 35, text: "POLLING HARDWARE DIRECT TERMINALS..." },
        { progress: 55, text: "LOADING HISTORY BUFFER FROM SQLITE..." },
        { progress: 75, text: "COMPUTING INDIAN SLAB TARIFF RATES..." },
        { progress: 90, text: "CALIBRATION ENGINES VERIFIED..." },
        { progress: 100, text: "SYSTEM ONLINE. WELCOME!" }
    ];

    let currentProgress = 0;
    const bootDuration = 2200; // 2.2 seconds total boot time
    const intervalTime = 20;   // Update every 20ms
    const step = 100 / (bootDuration / intervalTime);

    const loaderInterval = setInterval(() => {
        currentProgress += step;
        if (currentProgress >= 100) {
            currentProgress = 100;
            clearInterval(loaderInterval);
            
            // Fade out boot screen and fade in dashboard
            setTimeout(() => {
                bootScreen.style.opacity = '0';
                bootScreen.style.transform = 'scale(1.04)';
                
                setTimeout(() => {
                    bootScreen.style.display = 'none';
                    appLayout.style.opacity = '1';
                    appLayout.style.transition = 'opacity 0.6s ease';
                }, 500);
            }, 300);
        }

        // Update progress bar width
        bootProgressBar.style.width = currentProgress + '%';

        // Update status text messages based on progress
        const activeMessage = statusMessages.reduce((prev, curr) => {
            return (currentProgress >= curr.progress) ? curr : prev;
        });
        bootStatusText.textContent = activeMessage.text;
    }, intervalTime);
}

// ==========================================
// 1. Navigation & Tab Switching
// ==========================================
const navItems = document.querySelectorAll('.nav-item');
const tabViews = document.querySelectorAll('.tab-view');
const logsPanel = document.getElementById('logs-panel');



navItems.forEach(item => {
    item.addEventListener('click', () => {
        // Toggle active button
        navItems.forEach(nav => nav.classList.remove('active'));
        item.classList.add('active');

        // Toggle active view panel
        const targetViewId = item.getAttribute('data-target');
        tabViews.forEach(view => {
            view.classList.remove('active');
            if (view.id === targetViewId) {
                view.classList.add('active');
            }
        });

        // Hide logs table on settings, load control, and emissions to keep them clean
        // Show logs table only on Dashboard and Billing Cost tabs
        if (targetViewId === 'view-dashboard' || targetViewId === 'view-billing') {
            logsPanel.style.display = 'block';
        } else {
            logsPanel.style.display = 'none';
        }

        // Auto-collapse sidebar on option selection for full screen viewing
        collapseSidebar();
    });
});

// ==========================================
// 2. Global Calculation Variables & Settings
// ==========================================
let startTimestamp = null; // Track session start time for cost run-rate

// Configuration Settings (Editable via UI)
let tariffBudget = 1500.0; // Monthly budget target in INR
let slabRates = {
    slab1: 4.15, // 0-50 kWh
    slab2: 5.60, // 51-100 kWh
    slab3: 7.15, // 101-200 kWh
    slab4: 8.20  // > 200 kWh
};
const fixedCharge = 110.00;
const electricityDutyPercent = 0.09; // 9% tax

// Historical Energy Categories Accumulator (for Load Disaggregation)
let energyStandbyWh = 0.0;
let energyNormalWh = 0.0;
let energyHeavyWh = 0.0;

// Dial Toggle Settings
let dialMode = 'budget'; // 'budget' or 'usage'
let latestEnergyKwh = 0.0; // Cache latest energy value

// Relay Active Time Tracker Variables
let relayStartTime = null;
let relayAccumulatedTimeMs = 0;
let relayTimerInterval = null;


// ==========================================
// 3. Chart.js Graphs Initializations
// ==========================================

// Chart 1: Dashboard Real-time Trend Graph
const ctxDash = document.getElementById('dashboardChart').getContext('2d');
const maxDashPoints = 30;
const dashLabels = [];
const dashVoltage = [];
const dashCurrent = [];
const dashPower = [];

const gradVoltage = ctxDash.createLinearGradient(0, 0, 0, 300);
gradVoltage.addColorStop(0, 'rgba(99, 102, 241, 0.14)');
gradVoltage.addColorStop(1, 'rgba(99, 102, 241, 0.0)');

const gradCurrent = ctxDash.createLinearGradient(0, 0, 0, 300);
gradCurrent.addColorStop(0, 'rgba(16, 185, 129, 0.10)');
gradCurrent.addColorStop(1, 'rgba(16, 185, 129, 0.0)');

const gradPower = ctxDash.createLinearGradient(0, 0, 0, 300);
gradPower.addColorStop(0, 'rgba(192, 132, 252, 0.08)');
gradPower.addColorStop(1, 'rgba(192, 132, 252, 0.0)');

const dashboardChart = new Chart(ctxDash, {
    type: 'line',
    data: {
        labels: dashLabels,
        datasets: [
            {
                label: 'Voltage (V)',
                data: dashVoltage,
                borderColor: '#6366f1',
                backgroundColor: gradVoltage,
                yAxisID: 'y-voltage',
                borderWidth: 2.5,
                pointRadius: 1,
                tension: 0.3,
                fill: true
            },
            {
                label: 'Current (A)',
                data: dashCurrent,
                borderColor: '#10b981',
                backgroundColor: gradCurrent,
                yAxisID: 'y-current',
                borderWidth: 2,
                pointRadius: 1,
                tension: 0.3,
                fill: true
            },
            {
                label: 'Power (W)',
                data: dashPower,
                borderColor: '#c084fc',
                backgroundColor: gradPower,
                yAxisID: 'y-power',
                borderWidth: 2,
                pointRadius: 1,
                tension: 0.3,
                fill: true
            }
        ]
    },
    options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: {
                position: 'top',
                labels: { color: '#94a3b8', font: { family: 'Outfit', size: 11 } }
            }
        },
        scales: {
            x: {
                grid: { color: 'rgba(255, 255, 255, 0.03)' },
                ticks: { color: '#94a3b8', font: { family: 'Outfit' } }
            },
            'y-voltage': {
                type: 'linear',
                display: true,
                position: 'left',
                title: { display: true, text: 'Voltage (Volts)', color: '#6366f1' },
                grid: { color: 'rgba(255, 255, 255, 0.03)' },
                ticks: { color: '#94a3b8' },
                min: 0,
                max: 300
            },
            'y-current': {
                type: 'linear',
                display: true,
                position: 'right',
                title: { display: true, text: 'Current (Amps)', color: '#10b981' },
                grid: { drawOnChartArea: false },
                ticks: { color: '#94a3b8' },
                min: 0,
                max: 6
            },
            'y-power': {
                type: 'linear',
                display: false,
                min: 0,
                max: 1500
            }
        }
    }
});

// Chart 2: Billing Slab Cost Breakdown Donut Chart
const ctxSlab = document.getElementById('slabDonutChart').getContext('2d');
const slabDonutChart = new Chart(ctxSlab, {
    type: 'doughnut',
    data: {
        labels: ['Slab 1 (0-50)', 'Slab 2 (51-100)', 'Slab 3 (101-200)', 'Slab 4 (>200)'],
        datasets: [{
            data: [0, 0, 0, 0],
            backgroundColor: ['#60a5fa', '#34d399', '#f59e0b', '#ef4444'],
            borderWidth: 1,
            borderColor: '#0f172a'
        }]
    },
    options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: {
                position: 'bottom',
                labels: { 
                    color: '#94a3b8', 
                    font: { family: 'Outfit', size: 10 },
                    boxWidth: 10,
                    padding: 8
                }
            }
        },
        cutout: '65%'
    }
});

// Chart 3: Real-Time Appliance Load Categories Horizontal Bar Chart
const ctxLoad = document.getElementById('loadCategoryChart').getContext('2d');
const loadCategoryChart = new Chart(ctxLoad, {
    type: 'bar',
    data: {
        labels: ['Standby (<50W)', 'Appliances (50-500W)', 'Heavy Load (>500W)'],
        datasets: [{
            label: 'Total Energy Shared (Wh)',
            data: [0, 0, 0],
            backgroundColor: ['#38bdf8', '#a78bfa', '#f43f5e'],
            borderRadius: 6,
            borderWidth: 0
        }]
    },
    options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: { display: false }
        },
        scales: {
            x: {
                grid: { color: 'rgba(255, 255, 255, 0.03)' },
                ticks: { color: '#94a3b8' }
            },
            y: {
                grid: { display: false },
                ticks: { color: '#94a3b8', font: { family: 'Outfit', size: 11 } }
            }
        }
    }
});

// Helper: Push data to telemetry Chart
function updateDashChart(time, v, i, p) {
    if (dashLabels.length >= maxDashPoints) {
        dashLabels.shift();
        dashVoltage.shift();
        dashCurrent.shift();
        dashPower.shift();
    }
    dashLabels.push(time);
    dashVoltage.push(v);
    dashCurrent.push(i);
    dashPower.push(p);
    dashboardChart.update('none');
}

// ==========================================
// 4. WebSocket Client Connection
// ==========================================
let socket;
const wsScheme = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
const wsUrl = wsScheme + window.location.host + '/ws/client';

function connectWebSocket() {
    console.log("WebSocket Client: Connecting to server:", wsUrl);
    socket = new WebSocket(wsUrl);

    socket.onopen = function() {
        console.log("WebSocket Client: Connected successfully.");
        const srvDot = document.getElementById('server-status');
        const srvText = document.getElementById('server-status-text');
        srvDot.className = "status-dot dot-online";
        srvText.textContent = "Online";
        
        // Load logs table
        loadHistoryTable();
    };

    socket.onmessage = function(event) {
        const data = JSON.parse(event.target.data || event.data);
        
        if (data.type === 'error') {
            alert(data.message);
            return;
        }

        if (data.type === 'device_status') {
            const devDot = document.getElementById('device-status');
            const devText = document.getElementById('device-status-text');
            if (devDot && devText) {
                if (data.online) {
                    devDot.className = "status-dot dot-online";
                    devText.textContent = "Online";
                } else {
                    devDot.className = "status-dot dot-offline";
                    devText.textContent = "Offline";
                }
            }
            return;
        }

        // Set registration baseline time
        if (startTimestamp === null) {
            startTimestamp = Date.now();
        }

        // 1. Update device status badges
        const devDot = document.getElementById('device-status');
        const devText = document.getElementById('device-status-text');
        devDot.className = "status-dot dot-online";
        devText.textContent = "Online";

        // 2. Load Dashboard numerical cards
        document.getElementById('live-voltage').textContent = data.voltage.toFixed(1);
        document.getElementById('live-current').textContent = data.current.toFixed(3);
        document.getElementById('live-power').textContent = data.active_power.toFixed(1);
        document.getElementById('live-energy').textContent = data.energy.toFixed(4);
        
        document.getElementById('live-apparent').textContent = data.apparent_power.toFixed(1) + ' VA';
        document.getElementById('live-pf').textContent = data.power_factor.toFixed(2);
        document.getElementById('live-frequency').textContent = data.frequency.toFixed(2) + ' Hz';

        // 3. Process alarms & protection
        const safetyBadge = document.getElementById('live-protection');
        const alertBar = document.getElementById('safety-alert-bar');
        const alertText = document.getElementById('safety-alert-text');
        
        let activeAlarms = [];
        if (data.alarm_ov) activeAlarms.push("OVER VOLTAGE");
        if (data.alarm_uv) activeAlarms.push("UNDER VOLTAGE");
        if (data.alarm_oc) activeAlarms.push("OVER CURRENT");

        if (activeAlarms.length > 0) {
            safetyBadge.className = "badge-status-alarm";
            safetyBadge.textContent = "TRIPPED";
            alertText.textContent = `CRITICAL PROTECTION TRIP: ${activeAlarms.join(" & ")} limit breached! Relay opened to protect load.`;
            alertBar.style.display = 'flex';
        } else {
            safetyBadge.className = "badge-status-ok";
            safetyBadge.textContent = "SECURE";
        }

        // 4. Update relay control toggle representation
        const relaySwitch = document.getElementById('relay-toggle-btn');
        const relayBanner = document.getElementById('relay-status-banner');
        
        relaySwitch.checked = data.relay_state;
        if (data.relay_state) {
            relayBanner.className = "status-banner banner-on";
            relayBanner.textContent = "Relay Active: Load Receiving Power";
        } else {
            relayBanner.className = "status-banner banner-off";
            relayBanner.textContent = "Relay Disconnected: Load Power Cut!";
        }

        // 4b. Relay active runtime tracker
        if (data.relay_state) {
            if (relayStartTime === null) {
                relayStartTime = Date.now();
            }
            if (relayTimerInterval === null) {
                relayTimerInterval = setInterval(() => {
                    if (relayStartTime) {
                        let currentSessionMs = Date.now() - relayStartTime;
                        let totalMs = relayAccumulatedTimeMs + currentSessionMs;
                        updateRelayTimerDisplay(totalMs);
                    }
                }, 1000);
            }
        } else {
            if (relayStartTime !== null) {
                relayAccumulatedTimeMs += (Date.now() - relayStartTime);
                relayStartTime = null;
            }
            if (relayTimerInterval !== null) {
                clearInterval(relayTimerInterval);
                relayTimerInterval = null;
            }
            updateRelayTimerDisplay(relayAccumulatedTimeMs);
        }

        // Cache energy value for dial mode toggles
        latestEnergyKwh = data.energy;

        // 5. Run math estimations (Tariff cost, categories disaggregation, carbon footprint)
        runBillingCalculations(data.energy);
        runLoadDisaggregation(data.active_power);
        runEcologicalCalculations(data.energy);

        // 6. Update dashboard trends
        updateDashChart(data.timestamp, data.voltage, data.current, data.active_power);

        // 7. Push row to table
        appendRowToLogTable(data);
    };

    socket.onclose = function() {
        console.log("WebSocket Client: Disconnected. Reconnecting in 3s...");
        
        const srvDot = document.getElementById('server-status');
        const srvText = document.getElementById('server-status-text');
        srvDot.className = "status-dot dot-offline";
        srvText.textContent = "Offline";

        const devDot = document.getElementById('device-status');
        const devText = document.getElementById('device-status-text');
        devDot.className = "status-dot dot-offline";
        devText.textContent = "Offline";

        setTimeout(connectWebSocket, 3000);
    };

    socket.onerror = function(err) {
        console.error("WebSocket Client: Connection error:", err);
        socket.close();
    };
}

// ==========================================
// 5. Cost & Billing Indian Slab Calculators
// ==========================================
function runBillingCalculations(energyKwh) {
    const e = energyKwh;
    
    // Calculate charges based on progressive Indian Slab Rates
    let slab1Cost = Math.min(e, 50) * slabRates.slab1;
    let slab2Cost = Math.max(0, Math.min(e - 50, 50)) * slabRates.slab2;
    let slab3Cost = Math.max(0, Math.min(e - 100, 100)) * slabRates.slab3;
    let slab4Cost = Math.max(0, e - 200) * slabRates.slab4;
    
    let totalEnergyCharge = slab1Cost + slab2Cost + slab3Cost + slab4Cost;
    let taxAmount = totalEnergyCharge * electricityDutyPercent;
    let totalCost = totalEnergyCharge + fixedCharge + taxAmount;
    
    // Update live cost card
    document.getElementById('bill-current-cost').textContent = totalCost.toFixed(2);

    // Update SVG Budget / Usage Dial gauge ring
    const dialFill = document.getElementById('budget-dial-fill');
    const dialPercentText = document.getElementById('budget-dial-percent');
    const dialLabelText = document.getElementById('budget-dial-label');

    if (dialFill) {
        if (dialMode === 'budget') {
            let budgetPercentage = (totalCost / tariffBudget) * 100;
            if (budgetPercentage > 100) budgetPercentage = 100;
            let offset = 264 - (budgetPercentage / 100) * 264;
            
            dialFill.style.strokeDashoffset = offset;
            dialPercentText.textContent = Math.round(budgetPercentage) + '%';
            dialLabelText.textContent = "Used";
            
            // Change dial color dynamically based on budget threshold
            if (budgetPercentage < 75) {
                dialFill.style.stroke = '#10b981'; // Green
            } else if (budgetPercentage < 90) {
                dialFill.style.stroke = '#f59e0b'; // Amber
            } else {
                dialFill.style.stroke = '#ef4444'; // Red
            }
        } else {
            // Usage Mode: Target daily energy limit is 10.0 kWh
            const dailyTargetKwh = 10.0;
            let usagePercentage = (e / dailyTargetKwh) * 100;
            if (usagePercentage > 100) usagePercentage = 100;
            let offset = 264 - (usagePercentage / 100) * 264;
            
            dialFill.style.strokeDashoffset = offset;
            dialPercentText.textContent = e.toFixed(3);
            dialLabelText.textContent = "kWh Consumed";
            dialFill.style.stroke = '#06b6d4'; // Cyan for ecological usage
        }
    }

    // Update active slab highlight visual in the table
    updateTariffTableHighlight(e);

    // Update Slab Cost Donut Chart
    slabDonutChart.data.datasets[0].data = [
        slab1Cost.toFixed(2), 
        slab2Cost.toFixed(2), 
        slab3Cost.toFixed(2), 
        slab4Cost.toFixed(2)
    ];
    slabDonutChart.update('none');

    // Run monthly budget forecasts
    if (startTimestamp !== null) {
        let elapsedMs = Date.now() - startTimestamp;
        let elapsedHours = elapsedMs / 3600000.0;
        
        // Calculate average consumption runrate
        let runRateKwhHour = 0.0;
        if (elapsedHours > 0.005) { // Needs at least ~18 seconds of run time
            runRateKwhHour = e / elapsedHours;
        } else {
            // Default baseline using current wattage
            const currentWattage = parseFloat(document.getElementById('live-power').textContent) || 0.0;
            runRateKwhHour = currentWattage / 1000.0;
        }

        // Project consumption for a 30-day month
        let projectedMonthKwh = runRateKwhHour * 24.0 * 30.0;
        
        // Calculate projected monthly cost using slabs
        let pSlab1 = Math.min(projectedMonthKwh, 50) * slabRates.slab1;
        let pSlab2 = Math.max(0, Math.min(projectedMonthKwh - 50, 50)) * slabRates.slab2;
        let pSlab3 = Math.max(0, Math.min(projectedMonthKwh - 100, 100)) * slabRates.slab3;
        let pSlab4 = Math.max(0, projectedMonthKwh - 200) * slabRates.slab4;
        
        let pEnergyCost = pSlab1 + pSlab2 + pSlab3 + pSlab4;
        let pTax = pEnergyCost * electricityDutyPercent;
        let projectedMonthlyCost = pEnergyCost + fixedCharge + pTax;

        // Display forecasts
        document.getElementById('bill-projected-cost').textContent = projectedMonthlyCost.toFixed(2);
        document.getElementById('bill-projection-formula').textContent = 
            `Forecast: ${projectedMonthKwh.toFixed(1)} kWh/month (@ ${runRateKwhHour.toFixed(4)} kWh/h)`;

        // Calculate budget balance remaining
        let budgetRemaining = tariffBudget - totalCost;
        document.getElementById('bill-budget-remaining').textContent = 
            budgetRemaining >= 0 ? `Remaining Balance: ₹${budgetRemaining.toFixed(2)}` : `Budget Overdraft: -₹${Math.abs(budgetRemaining).toFixed(2)}`;
    }
}

function updateTariffTableHighlight(kwh) {
    // Clear all rows active styles
    for(let i=1; i<=4; i++) {
        document.getElementById(`slab-row-${i}`).className = "";
        document.getElementById(`slab-badge-${i}`).className = "badge-status-idle";
        document.getElementById(`slab-badge-${i}`).textContent = "Idle";
    }

    // Determine active slab and update representation
    if (kwh <= 50) {
        document.getElementById('slab-row-1').className = "active-slab";
        document.getElementById('slab-badge-1').className = "badge-status-active";
        document.getElementById('slab-badge-1').textContent = "Active";
    } else if (kwh <= 100) {
        document.getElementById('slab-row-2').className = "active-slab";
        document.getElementById('slab-badge-2').className = "badge-status-active";
        document.getElementById('slab-badge-2').textContent = "Active";
    } else if (kwh <= 200) {
        document.getElementById('slab-row-3').className = "active-slab";
        document.getElementById('slab-badge-3').className = "badge-status-active";
        document.getElementById('slab-badge-3').textContent = "Active";
    } else {
        document.getElementById('slab-row-4').className = "active-slab";
        document.getElementById('slab-badge-4').className = "badge-status-active";
        document.getElementById('slab-badge-4').textContent = "Active";
    }
}

// ==========================================
// 6. Real-Time Appliance Load Disaggregation
// ==========================================
function runLoadDisaggregation(activePowerWatts) {
    const p = activePowerWatts;
    
    // Accumulate energy share in Wh (updates every second = 1 / 3600 hour)
    const timeDeltaHour = 1.0 / 3600.0;
    
    if (p < 50.0) {
        energyStandbyWh += p * timeDeltaHour;
    } else if (p <= 500.0) {
        energyNormalWh += p * timeDeltaHour;
    } else {
        energyHeavyWh += p * timeDeltaHour;
    }

    // Update horizontal bar chart
    loadCategoryChart.data.datasets[0].data = [
        energyStandbyWh.toFixed(3), 
        energyNormalWh.toFixed(3), 
        energyHeavyWh.toFixed(3)
    ];
    loadCategoryChart.update('none');

    // --- Active Appliance Estimator Feed ---
    const statusRouter = document.getElementById('status-router');
    const statusLighting = document.getElementById('status-lighting');
    const statusFridge = document.getElementById('status-fridge');
    const statusHeavy = document.getElementById('status-heavy');

    const barLighting = document.getElementById('bar-lighting');
    const barFridge = document.getElementById('bar-fridge');
    const barHeavy = document.getElementById('bar-heavy');

    // 1. Router (Always Active, Standby, takes 8W)
    let pRouter = 8.0;

    // 2. Lighting (Active if total power > 15W, estimated share up to 35W)
    let lightingActive = (p > 15.0);
    let pLighting = lightingActive ? Math.min(p - pRouter, 35.0) : 0.0;

    // 3. Fridge & TV (Active if total power > 75W, estimated share up to 150W)
    let fridgeActive = (p > 75.0);
    let pFridge = fridgeActive ? Math.min(p - pRouter - pLighting, 140.0) : 0.0;

    // 4. Heavy Load (Active if total power > 450W, takes the rest)
    let heavyActive = (p > 450.0);
    let pHeavy = heavyActive ? Math.max(0.0, p - pRouter - pLighting - pFridge) : 0.0;

    let totalEstimate = pRouter + pLighting + pFridge + pHeavy;
    if (totalEstimate === 0) totalEstimate = 1.0;

    // Update LED lighting array UI representation
    if (lightingActive) {
        if (statusLighting) {
            statusLighting.className = "badge-appliance badge-on";
            statusLighting.textContent = "ACTIVE";
            barLighting.style.width = (pLighting / totalEstimate * 100) + "%";
        }
    } else {
        if (statusLighting) {
            statusLighting.className = "badge-appliance badge-off";
            statusLighting.textContent = "STANDBY";
            barLighting.style.width = "0%";
        }
    }

    // Update Fridge/TV UI
    if (fridgeActive) {
        if (statusFridge) {
            statusFridge.className = "badge-appliance badge-on";
            statusFridge.textContent = "ACTIVE";
            barFridge.style.width = (pFridge / totalEstimate * 100) + "%";
        }
    } else {
        if (statusFridge) {
            statusFridge.className = "badge-appliance badge-off";
            statusFridge.textContent = "OFF";
            barFridge.style.width = "0%";
        }
    }

    // Update Heavy load UI
    if (heavyActive) {
        if (statusHeavy) {
            statusHeavy.className = "badge-appliance badge-on";
            statusHeavy.textContent = "ACTIVE";
            barHeavy.style.width = (pHeavy / totalEstimate * 100) + "%";
        }
    } else {
        if (statusHeavy) {
            statusHeavy.className = "badge-appliance badge-off";
            statusHeavy.textContent = "OFF";
            barHeavy.style.width = "0%";
        }
    }

    // Update router bar share
    const barRouter = document.querySelector('#appliance-router .app-power-bar');
    if (barRouter) {
        barRouter.style.width = (pRouter / totalEstimate * 100) + "%";
    }
}

// ==========================================
// 7. Carbon & Ecological calculations
// ==========================================
function runEcologicalCalculations(energyKwh) {
    const e = energyKwh;
    
    // Indian Grid Factor: 0.82 kg CO2 / kWh
    let co2Kg = e * 0.82;
    document.getElementById('emissions-co2-val').textContent = co2Kg.toFixed(3);

    // Equivalent Coal: ~0.45 kg of coal burned per kWh
    let coalKg = e * 0.45;
    document.getElementById('emissions-coal-val').textContent = coalKg.toFixed(3);

    // Tree Absorption Offset: 1 mature tree absorbs ~22kg of CO2 per year = ~0.06 kg / day
    let treeDaysRequired = co2Kg / 0.06027;
    document.getElementById('emissions-tree-val').textContent = treeDaysRequired.toFixed(1);

    // Weekly CO2 Budget Tracker (Budget target limit: 20kg CO2)
    let percentReached = (co2Kg / 20.0) * 100.0;
    if (percentReached > 100.0) percentReached = 100.0;
    
    document.getElementById('co2-budget-progress').style.width = percentReached + '%';
    document.getElementById('co2-progress-txt').textContent = `${percentReached.toFixed(1)}% of weekly carbon budget reached`;
}

// ==========================================
// 8. Settings Controllers
// ==========================================
function updateBudgetSetting(element) {
    const value = parseFloat(element.value);
    if (!isNaN(value) && value > 0) {
        tariffBudget = value;
        document.getElementById('bill-target-display').textContent = tariffBudget;
        console.log("Settings: Monthly Budget Target updated to ₹", tariffBudget);
        // Force refresh calculations
        const currentEnergy = parseFloat(document.getElementById('live-energy').textContent) || 0.0;
        runBillingCalculations(currentEnergy);
    }
}

function updateSlabRates() {
    slabRates.slab1 = parseFloat(document.getElementById('rate-slab-1').value) || 4.15;
    slabRates.slab2 = parseFloat(document.getElementById('rate-slab-2').value) || 5.60;
    slabRates.slab3 = parseFloat(document.getElementById('rate-slab-3').value) || 7.15;
    slabRates.slab4 = parseFloat(document.getElementById('rate-slab-4').value) || 8.20;
    
    // Update Tariff rates displays in the table
    document.querySelector('#slab-row-1 td:nth-child(2)').textContent = `₹${slabRates.slab1.toFixed(2)}`;
    document.querySelector('#slab-row-2 td:nth-child(2)').textContent = `₹${slabRates.slab2.toFixed(2)}`;
    document.querySelector('#slab-row-3 td:nth-child(2)').textContent = `₹${slabRates.slab3.toFixed(2)}`;
    document.querySelector('#slab-row-4 td:nth-child(2)').textContent = `₹${slabRates.slab4.toFixed(2)}`;
    
    console.log("Settings: Tariff Slabs updated:", slabRates);
    // Force refresh calculations
    const currentEnergy = parseFloat(document.getElementById('live-energy').textContent) || 0.0;
    runBillingCalculations(currentEnergy);
}

// ==========================================
// 9. Hardware Controls API Links
// ==========================================
function toggleRelay(element) {
    if (socket && socket.readyState === WebSocket.OPEN) {
        const state = element.checked;
        const payload = {
            "command": "toggle_relay",
            "state": state
        };
        socket.send(JSON.stringify(payload));
        console.log("WebSocket Sent Toggle Relay CMD:", state);
    } else {
        alert("Websocket server is offline. Unable to send relay commands.");
        element.checked = !element.checked; // Revert change
    }
}

function triggerBuzzer() {
    if (socket && socket.readyState === WebSocket.OPEN) {
        const payload = {
            "command": "trigger_buzzer"
        };
        socket.send(JSON.stringify(payload));
        console.log("WebSocket Sent Trigger Buzzer CMD");
    } else {
        alert("Websocket server is offline. Unable to trigger buzzer.");
    }
}

function dismissAlert() {
    document.getElementById('safety-alert-bar').style.display = 'none';
}

// ==========================================
// 10. Database Table Sync
// ==========================================
function createRowHtml(log) {
    const alarms = [];
    if (log.alarm_ov) alarms.push("OverVoltage");
    if (log.alarm_uv) alarms.push("UnderVoltage");
    if (log.alarm_oc) alarms.push("OverCurrent");
    
    const alarmClass = alarms.length > 0 ? "badge-status-alarm" : "badge-status-ok";
    const alarmText = alarms.length > 0 ? alarms.join(", ") : "Normal";
    const relayText = log.relay_state ? "ON" : "OFF";
    const relayBadgeClass = log.relay_state ? "badge-active-on" : "badge-active-off";

    return `
        <td>${log.timestamp || 'N/A'}</td>
        <td>${log.voltage.toFixed(1)} V</td>
        <td>${log.current.toFixed(3)} A</td>
        <td>${log.active_power.toFixed(1)} W</td>
        <td>${log.apparent_power.toFixed(1)} VA</td>
        <td>${log.power_factor.toFixed(2)}</td>
        <td>${log.frequency.toFixed(2)} Hz</td>
        <td>${log.energy.toFixed(4)} kWh</td>
        <td><span class="table-badge ${relayBadgeClass}">${relayText}</span></td>
        <td><span class="table-badge ${alarmClass}">${alarmText}</span></td>
    `;
}

function loadHistoryTable() {
    fetch('/api/history')
        .then(res => res.json())
        .then(logs => {
            const tbody = document.getElementById('data-log-tbody');
            if (logs.length === 0) {
                tbody.innerHTML = `<tr class="empty-row"><td colspan="10">No logs found in database. Waiting for device...</td></tr>`;
                return;
            }
            
            tbody.innerHTML = '';
            logs.forEach(log => {
                const tr = document.createElement('tr');
                tr.innerHTML = createRowHtml(log);
                tbody.appendChild(tr);
            });
            
            // Populate charts historically
            const reversedLogs = [...logs].reverse();
            dashLabels.length = 0;
            dashVoltage.length = 0;
            dashCurrent.length = 0;
            dashPower.length = 0;
            
            reversedLogs.slice(-maxDashPoints).forEach(log => {
                let timeLabel = log.timestamp;
                if (timeLabel && timeLabel.includes(" ")) {
                    timeLabel = timeLabel.split(" ")[1];
                }
                dashLabels.push(timeLabel);
                dashVoltage.push(log.voltage);
                dashCurrent.push(log.current);
                dashPower.push(log.active_power);
            });
            dashboardChart.update();

            // Populate accumulated energy category shares historically from logs
            if (logs.length > 0) {
                const latestLog = logs[0];
                const totalEnergy = latestLog.energy; // Latest total energy
                
                // Classify historically based on total energy draw
                // (Since we don't store disaggregated energy in SQLite, we estimate historical shares)
                energyStandbyWh = (totalEnergy * 0.15) * 1000.0; // Estimate 15% standby share
                energyNormalWh = (totalEnergy * 0.50) * 1000.0;  // Estimate 50% normal appliance share
                energyHeavyWh = (totalEnergy * 0.35) * 1000.0;   // Estimate 35% heavy load share
                
                loadCategoryChart.data.datasets[0].data = [
                    energyStandbyWh.toFixed(3),
                    energyNormalWh.toFixed(3),
                    energyHeavyWh.toFixed(3)
                ];
                loadCategoryChart.update();
            }
        })
        .catch(err => console.error("History fetch error:", err));
}

function appendRowToLogTable(log) {
    const tbody = document.getElementById('data-log-tbody');
    
    const emptyRow = tbody.querySelector('.empty-row');
    if (emptyRow) {
        tbody.removeChild(emptyRow);
    }
    
    const tr = document.createElement('tr');
    tr.style.backgroundColor = 'rgba(99, 102, 241, 0.08)';
    tr.innerHTML = createRowHtml(log);
    
    tbody.insertBefore(tr, tbody.firstChild);
    
    setTimeout(() => {
        tr.style.backgroundColor = 'transparent';
    }, 1000);
    
    if (tbody.children.length > 50) {
        tbody.removeChild(tbody.lastChild);
    }
}

// ==========================================
// 11. OTA Upload Handler
// ==========================================
function uploadOtaFirmware() {
    const fileInput = document.getElementById('ota-file-input');
    const statusDiv = document.getElementById('ota-status-message');
    const progContainer = document.getElementById('ota-progress-container');
    const progBar = document.getElementById('ota-progress-bar');
    const progText = document.getElementById('ota-progress-text');

    if (fileInput.files.length === 0) {
        alert("Please select a compiled firmware .bin file first.");
        return;
    }

    const file = fileInput.files[0];
    const formData = new FormData();
    formData.append("file", file);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/ota/upload", true);

    progContainer.style.display = 'block';
    statusDiv.style.color = '#94a3b8';
    statusDiv.textContent = 'Uploading binary file to server...';

    xhr.upload.onprogress = function(e) {
        if (e.lengthComputable) {
            const percent = Math.round((e.loaded / e.total) * 100);
            progBar.style.width = percent + '%';
            progText.textContent = `Uploading: ${percent}%`;
        }
    };

    xhr.onload = function() {
        if (xhr.status === 200) {
            const res = JSON.parse(xhr.responseText);
            if (res.status === "success") {
                statusDiv.style.color = '#10b981';
                statusDiv.textContent = 'Firmware uploaded. Sending OTA update package to ESP32...';
            } else if (res.status === "warning") {
                statusDiv.style.color = '#fbbf24';
                statusDiv.textContent = 'Firmware saved. Note: ESP32 is offline, OTA will update next time device connects.';
            } else {
                statusDiv.style.color = '#ef4444';
                statusDiv.textContent = 'Upload succeeded, but device command failed: ' + res.message;
            }
        } else {
            statusDiv.style.color = '#ef4444';
            statusDiv.textContent = 'Upload failed with status: ' + xhr.status;
        }
    };

    xhr.onerror = function() {
        statusDiv.style.color = '#ef4444';
        statusDiv.textContent = 'Network error during upload.';
    };

    xhr.send(formData);
}

// Drag & drop decorators
const fileDrop = document.querySelector('.file-drop-area');
const fileInput = document.querySelector('.file-input');

fileInput.addEventListener('change', () => {
    if (fileInput.files.length > 0) {
        fileDrop.querySelector('.file-msg').textContent = fileInput.files[0].name;
    }
});

['dragenter', 'dragover'].forEach(eventName => {
    fileDrop.addEventListener(eventName, (e) => {
        e.preventDefault();
        fileDrop.style.borderColor = '#6366f1';
        fileDrop.style.background = 'rgba(99, 102, 241, 0.04)';
    }, false);
});

['dragleave', 'drop'].forEach(eventName => {
    fileDrop.addEventListener(eventName, (e) => {
        e.preventDefault();
        fileDrop.style.borderColor = 'rgba(255, 255, 255, 0.15)';
        fileDrop.style.background = 'rgba(15, 23, 42, 0.15)';
    }, false);
});

// ==========================================
// 12. Helper UI & Toggle Handlers
// ==========================================
function toggleDialMode() {
    dialMode = (dialMode === 'budget') ? 'usage' : 'budget';
    
    const titleEl = document.getElementById('dial-title-mode');
    const subtitleEl = document.getElementById('dial-subtitle-mode');
    
    if (dialMode === 'budget') {
        if (titleEl) titleEl.textContent = "Budget Consumption Dial";
        if (subtitleEl) subtitleEl.textContent = "Click dial to toggle: Budget / Usage";
    } else {
        if (titleEl) titleEl.textContent = "Daily Energy Consumption";
        if (subtitleEl) subtitleEl.textContent = "Click dial to toggle: Budget / Usage";
    }
    
    // Refresh dial drawing immediately using cached energy
    runBillingCalculations(latestEnergyKwh);
}

function updateRelayTimerDisplay(ms) {
    const counterEl = document.getElementById('relay-runtime-counter');
    if (!counterEl) return;
    
    let totalSec = Math.floor(ms / 1000);
    let h = Math.floor(totalSec / 3600);
    let m = Math.floor((totalSec % 3600) / 60);
    let s = totalSec % 60;
    
    const pad = (num) => num.toString().padStart(2, '0');
    counterEl.textContent = `${pad(h)}h ${pad(m)}m ${pad(s)}s`;
}

// ==========================================
// 13. Telemetry Simulator Client Scripts
// ==========================================
let simulationInterval = null;

function toggleSimulationMode(element) {
    const active = element.checked;
    fetch('/api/simulation/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: active })
    })
    .then(res => res.json())
    .then(data => {
        updateSimulationUI(data.simulation_active);
    })
    .catch(err => {
        console.error("Error toggling simulation mode:", err);
        element.checked = !element.checked; // Revert
    });
}

function updateSimulationUI(isActive) {
    const banner = document.getElementById('simulation-status-banner');
    const inputsPanel = document.getElementById('simulation-inputs-panel');
    
    if (isActive) {
        if (banner) {
            banner.className = "status-banner banner-on";
            banner.textContent = "Mode: SIMULATION ACTIVE (Ignoring ESP32 Sensors)";
        }
        if (inputsPanel) {
            inputsPanel.style.opacity = "1";
            inputsPanel.style.pointerEvents = "auto";
        }
        startSimulationLoop();
    } else {
        if (banner) {
            banner.className = "status-banner banner-off";
            banner.textContent = "Mode: ACTUAL (Streaming ESP32 Sensors)";
        }
        if (inputsPanel) {
            inputsPanel.style.opacity = "0.4";
            inputsPanel.style.pointerEvents = "none";
        }
        stopSimulationLoop();
    }
}

function calculateSimulatedPower() {
    const v = parseFloat(document.getElementById('sim-voltage').value) || 0.0;
    const i = parseFloat(document.getElementById('sim-current').value) || 0.0;
    const pf = parseFloat(document.getElementById('sim-pf').value) || 1.0;
    
    const power = v * i * pf;
    document.getElementById('sim-power').value = power.toFixed(1);
}

function startSimulationLoop() {
    if (simulationInterval) clearInterval(simulationInterval);
    
    // Perform initial calculations
    calculateSimulatedPower();
    
    simulationInterval = setInterval(() => {
        const v = parseFloat(document.getElementById('sim-voltage').value) || 0.0;
        const i = parseFloat(document.getElementById('sim-current').value) || 0.0;
        const pf = parseFloat(document.getElementById('sim-pf').value) || 1.0;
        const freq = parseFloat(document.getElementById('sim-frequency').value) || 50.0;
        
        // Calculate power
        const active_power = v * i * pf;
        document.getElementById('sim-power').value = active_power.toFixed(1);
        
        // Auto-accumulate simulated energy: Watts * 1 second / 3,600,000.0 Wh to kWh
        const energyInput = document.getElementById('sim-energy');
        let currentEnergy = parseFloat(energyInput.value) || 0.0;
        const energyIncrement = (active_power * 1.0) / 3600000.0;
        const newEnergy = currentEnergy + energyIncrement;
        energyInput.value = newEnergy.toFixed(6);

        // Fetch safety alarm triggers based on simulated thresholds
        const alarm_ov = v > 250.0;
        const alarm_uv = v > 50.0 && v < 180.0;
        const alarm_oc = i > 5.0;
        
        // Relay state is linked to the dashboard load control relay state button
        const relayBtn = document.getElementById('relay-toggle-btn');
        const relay_state = relayBtn ? relayBtn.checked : true;

        // Build mock telemetry packet
        const packet = {
            "voltage": v,
            "current": i,
            "active_power": active_power,
            "apparent_power": v * i,
            "power_factor": pf,
            "frequency": freq,
            "energy": newEnergy,
            "relay_state": relay_state,
            "buzzer_state": alarm_ov || alarm_uv || alarm_oc,
            "alarm_ov": alarm_ov,
            "alarm_uv": alarm_uv,
            "alarm_oc": alarm_oc
        };

        // Post to mock telemetry API
        fetch('/api/simulate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(packet)
        })
        .catch(err => console.error("Simulator: failed to transmit packet:", err));
    }, 1000);
}

function stopSimulationLoop() {
    if (simulationInterval) {
        clearInterval(simulationInterval);
        simulationInterval = null;
    }
}

function toggleSidebar(event) {
    if (event) event.stopPropagation();
    const appLayout = document.querySelector('.app-layout');
    if (appLayout.classList.contains('sidebar-collapsed')) {
        expandSidebar();
    } else {
        collapseSidebar();
    }
}

function collapseSidebar() {
    const appLayout = document.querySelector('.app-layout');
    if (appLayout) {
        appLayout.classList.add('sidebar-collapsed');
        localStorage.setItem('sidebar_collapsed', 'true');
    }
}

function expandSidebar() {
    const appLayout = document.querySelector('.app-layout');
    if (appLayout) {
        appLayout.classList.remove('sidebar-collapsed');
        localStorage.setItem('sidebar_collapsed', 'false');
    }
}

// ==========================================
// Start Dashboard Core
// ==========================================
connectWebSocket();
