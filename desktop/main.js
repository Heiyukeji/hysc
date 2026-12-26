const { app, BrowserWindow, session, dialog } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');

let server;
let mainWindow;
let port;

function availablePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const selected = probe.address().port;
      probe.close(error => error ? reject(error) : resolve(selected));
    });
  });
}

function waitForServer(tries = 60) {
  return new Promise((resolve, reject) => {
    const ping = () => {
      const req = http.get(`http://127.0.0.1:${port}/api/health`, res => {
        res.resume();
        if (res.statusCode < 500) resolve(); else retry();
      });
      req.on('error', retry);
      req.setTimeout(800, () => req.destroy());
      function retry() {
        if (--tries <= 0) reject(new Error('客服服务启动超时'));
        else setTimeout(ping, 250);
      }
    };
    ping();
  });
}

async function createWindow() {
  port = await availablePort();
  const appRoot = path.join(process.resourcesPath, 'app');
  server = spawn(process.execPath, [path.join(appRoot, 'server.js')], {
    env: { ...process.env, NODE_ENV: 'development', ELECTRON_RUN_AS_NODE: '1', PORT: String(port), HOST: '127.0.0.1', CLOUDFOX_DATA_DIR: app.getPath('userData') },
    windowsHide: true,
    stdio: 'ignore'
  });
  server.on('error', error => dialog.showErrorBox('客服服务启动失败', error.message));
  try {
    await waitForServer();
    mainWindow = new BrowserWindow({ width: 1280, height: 850, minWidth: 900, minHeight: 640, title: '云杉客服', backgroundColor: '#f4f7f7', webPreferences: { contextIsolation: true, nodeIntegration: false } });
    mainWindow.loadURL(`http://127.0.0.1:${port}`);
    mainWindow.on('closed', () => { mainWindow = null; });
  } catch (error) {
    dialog.showErrorBox('云杉客服', `${error.message}\n请关闭占用 4173 端口的程序后重试。`);
    app.quit();
  }
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => callback(['media', 'notifications'].includes(permission)));
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('before-quit', () => { if (server && !server.killed) server.kill(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
