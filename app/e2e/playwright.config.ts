import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

process.env.NO_PROXY = '127.0.0.1,localhost';
process.env.no_proxy = '127.0.0.1,localhost';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..');

const systemChromeWin = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const useSystemChrome =
  process.platform === 'win32' && !process.env.CI && existsSync(systemChromeWin);

const serverEnv = Object.fromEntries(
  Object.entries(process.env).filter((pair): pair is [string, string] => typeof pair[1] === 'string')
);

export default defineConfig({
  testDir: __dirname,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    ...(useSystemChrome ? { channel: 'chrome' } : {}),
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
    launchOptions: {
      args: ['--no-proxy-server']
    }
  },
  webServer: {
    command: 'node e2e/test-server.mjs',
    port: 4173,
    cwd: appRoot,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      ...serverEnv,
      HTTP_PROXY: '',
      HTTPS_PROXY: '',
      http_proxy: '',
      https_proxy: '',
      NO_PROXY: '127.0.0.1,localhost',
      no_proxy: '127.0.0.1,localhost'
    }
  }
});
