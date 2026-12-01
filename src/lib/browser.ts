import puppeteer, { Browser } from 'puppeteer-core';
import chromium from '@sparticuz/chromium';
import fs from 'fs';
import path from 'path';
import os from 'os';

export async function getBrowser(): Promise<Browser> {
  const isVercel = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || (process.platform === 'linux' && !process.env.LOCAL_CHROME));

  if (isVercel) {
    const executablePath = await chromium.executablePath();
    return puppeteer.launch({
      args: [...chromium.args, '--no-sandbox', '--disable-setuid-sandbox'],
      defaultViewport: { width: 1280, height: 800 },
      executablePath,
      headless: true,
    });
  }

  // Local development (Windows / macOS)
  const candidatePaths = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
  ];

  let executablePath = '';
  for (const p of candidatePaths) {
    try {
      if (fs.existsSync(p)) {
        executablePath = p;
        break;
      }
    } catch {
      // ignore
    }
  }

  if (!executablePath) {
    executablePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  }

  const customProfileDir = path.join(os.tmpdir(), `upshift_browser_${Date.now()}_${Math.random().toString(36).substring(7)}`);
  try {
    fs.mkdirSync(customProfileDir, { recursive: true });
  } catch {
    // ignore
  }

  return puppeteer.launch({
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${customProfileDir}`
    ],
    executablePath,
    headless: true,
  });
}
