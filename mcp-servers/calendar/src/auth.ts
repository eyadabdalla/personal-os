import { google } from 'googleapis';
import { OAuth2Client } from 'google-auth-library';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { createServer } from 'http';
import { URL } from 'url';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Paths for credentials and token
const CREDENTIALS_PATH = process.env.GOOGLE_CREDENTIALS_PATH ||
  resolve(__dirname, '../../../google-credentials.json');
const TOKEN_PATH = process.env.GOOGLE_TOKEN_PATH ||
  resolve(__dirname, '../../../data/google-token.json');

// Scopes for calendar access (read-only for now, will add write later)
const SCOPES = [
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/calendar.events',
];

export async function getAuthClient(): Promise<OAuth2Client> {
  // Load credentials
  if (!existsSync(CREDENTIALS_PATH)) {
    throw new Error(`Credentials file not found at ${CREDENTIALS_PATH}`);
  }

  const credentials = JSON.parse(readFileSync(CREDENTIALS_PATH, 'utf-8'));
  const { client_id, client_secret } = credentials.installed || credentials.web;

  const oauth2Client = new google.auth.OAuth2(
    client_id,
    client_secret,
    'http://localhost:3333/oauth2callback'
  );

  // Check for existing token
  if (existsSync(TOKEN_PATH)) {
    const token = JSON.parse(readFileSync(TOKEN_PATH, 'utf-8'));
    oauth2Client.setCredentials(token);

    // Check if token is expired and refresh if needed
    if (token.expiry_date && token.expiry_date < Date.now()) {
      try {
        const { credentials: newToken } = await oauth2Client.refreshAccessToken();
        oauth2Client.setCredentials(newToken);
        saveToken(newToken);
      } catch (error) {
        console.error('Failed to refresh token, need to re-authenticate');
        return await authenticate(oauth2Client);
      }
    }

    return oauth2Client;
  }

  // No token, need to authenticate
  return await authenticate(oauth2Client);
}

async function authenticate(oauth2Client: OAuth2Client): Promise<OAuth2Client> {
  return new Promise((resolve, reject) => {
    const authUrl = oauth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: SCOPES,
      prompt: 'consent',
    });

    console.log('\n===========================================');
    console.log('Google Calendar Authorization Required');
    console.log('===========================================\n');
    console.log('Opening browser for authorization...\n');
    console.log('If browser does not open, visit this URL:\n');
    console.log(authUrl);
    console.log('\n');

    // Open browser
    const open = (url: string) => {
      const start = process.platform === 'darwin' ? 'open' :
        process.platform === 'win32' ? 'start' : 'xdg-open';
      require('child_process').exec(`${start} "${url}"`);
    };

    try {
      open(authUrl);
    } catch {
      // Browser open failed, user will need to copy URL
    }

    // Start local server to receive callback
    const server = createServer(async (req, res) => {
      try {
        const url = new URL(req.url || '', 'http://localhost:3333');

        if (url.pathname === '/oauth2callback') {
          const code = url.searchParams.get('code');

          if (!code) {
            res.writeHead(400);
            res.end('No authorization code received');
            return;
          }

          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(`
            <html>
              <body style="font-family: system-ui; padding: 40px; text-align: center;">
                <h1>Authorization successful!</h1>
                <p>You can close this window and return to the terminal.</p>
              </body>
            </html>
          `);

          server.close();

          // Exchange code for tokens
          const { tokens } = await oauth2Client.getToken(code);
          oauth2Client.setCredentials(tokens);
          saveToken(tokens);

          console.log('Authorization successful! Token saved.\n');
          resolve(oauth2Client);
        }
      } catch (error) {
        reject(error);
      }
    });

    server.listen(3333, () => {
      console.log('Waiting for authorization...\n');
    });

    // Timeout after 5 minutes
    setTimeout(() => {
      server.close();
      reject(new Error('Authorization timed out'));
    }, 5 * 60 * 1000);
  });
}

function saveToken(token: any): void {
  writeFileSync(TOKEN_PATH, JSON.stringify(token, null, 2));
  console.log(`Token saved to ${TOKEN_PATH}`);
}

// If run directly, perform authentication
const isMainModule = import.meta.url === `file://${process.argv[1]}`;
if (isMainModule) {
  getAuthClient()
    .then(() => {
      console.log('Authentication complete!');
      process.exit(0);
    })
    .catch((error) => {
      console.error('Authentication failed:', error);
      process.exit(1);
    });
}
