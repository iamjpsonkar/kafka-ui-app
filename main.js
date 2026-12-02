// main.js
const { app, BrowserWindow, Menu, dialog } = require("electron");
const { spawn } = require("child_process");
const net = require("net");

const URL = "http://localhost:8080/";

let win = null;
let paused = false; // avoid double-calling pause on multiple quit paths

// --- helpers ---
function waitForPort(host, port, tries = 60, delayMs = 250) {
    return new Promise((resolve, reject) => {
        const tryOnce = (n) => {
            const sock = net.connect(port, host, () => {
                sock.end(); resolve();
            });
            sock.on("error", () => {
                if (n <= 0) reject(new Error("Service not reachable"));
                else setTimeout(() => tryOnce(n - 1), delayMs);
            });
        };
        tryOnce(tries);
    });
}

function runZsh(snippet, { showErrors = true } = {}) {
    return new Promise((resolve, reject) => {
        // Ensure Homebrew paths for macOS; load user's zshrc to get functions
        const PATH = process.env.PATH || "";
        const env = { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:${PATH}`, SHELL: "/bin/zsh" };

        const cmd = `source ~/.zshrc >/dev/null 2>&1; ${snippet}`;
        const child = spawn("zsh", ["-lc", cmd], { env });

        child.stdout.on("data", d => process.stdout.write(d));
        child.stderr.on("data", d => process.stderr.write(d));
        child.on("exit", (code) => {
            if (code === 0) resolve();
            else {
                const err = new Error(`zsh snippet failed (exit ${code}): ${snippet}`);
                if (showErrors) dialog.showErrorBox("Command failed", err.message);
                reject(err);
            }
        });
    });
}

function createMenu() {
    const template = [
        ...(process.platform === "darwin" ? [{
            label: app.name,
            submenu: [
                { role: "about" }, { type: "separator" },
                { role: "services" }, { type: "separator" },
                { role: "hide" }, { role: "hideOthers" }, { role: "unhide" },
                { type: "separator" }, { role: "quit" }
            ]
        }] : []),
        { label: "Edit", submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
        { label: "View", submenu: [{ role: "reload" }, { role: "toggledevtools" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
        { label: "Window", submenu: [{ role: "minimize" }, { role: "close" }] }
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
    win = new BrowserWindow({ width: 1100, height: 800, title: "Kafka UI" });
    win.loadURL(URL);
    win.on("closed", () => { win = null; });
}

async function resumeKafka() {
    // Checks function exists, then runs it
    await runZsh('typeset -f kafka_resume >/dev/null || { echo "kafka_resume not found"; exit 127; }');
    await runZsh('kafka_resume', { showErrors: true });
}

async function pauseKafka() {
    if (paused) return;
    paused = true;
    // Run quietly on shutdown; don't nag if it fails
    try {
        await runZsh('typeset -f kafka_pause >/dev/null || exit 0; kafka_pause', { showErrors: false });
    } catch { }
}

// --- app lifecycle ---
app.whenReady().then(async () => {
    createMenu();
    try {
        await resumeKafka();
    } catch (e) {
        // continue anyway; the UI might still come up if the service is external
    }
    await waitForPort("127.0.0.1", 8080).catch(() => { }); // don't block forever
    createWindow();

    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

// On close/quit, pause Kafka
app.on("before-quit", () => { pauseKafka(); });
app.on("window-all-closed", () => {
    pauseKafka();
    // Unlike many mac apps, we do want to quit when last window closes
    app.quit();
});
