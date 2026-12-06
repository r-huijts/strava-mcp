import http from 'http';
import { URL } from 'url';
import { randomBytes, timingSafeEqual } from 'crypto';
import axios from 'axios';
import { setupPage, successPage, errorPage, credentialsExistPage } from './pages.js';
import { saveConfig, loadConfig, saveClientCredentials, hasClientCredentials, clearClientCredentials } from '../config.js';
import { describeError } from '../errorLog.js';

const PORT = 8111;
// Listen on the loopback interface only, so other devices on the network
// cannot reach the setup form. Browsers resolve "localhost" to this address.
const HOST = '127.0.0.1';
// Host headers this server answers to. Any other value means the request did
// not come from this computer's browser for this server (for example DNS
// rebinding), so it is refused.
const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const ALLOWED_ORIGINS = new Set([`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`]);
const MAX_FORM_BYTES = 10 * 1024;
const REDIRECT_URI = `http://localhost:${PORT}/callback`;
const REQUIRED_SCOPES = 'profile:read_all,activity:read_all,activity:read,profile:write';

export interface AuthResult {
    success: boolean;
    message: string;
    athleteName?: string;
}

/**
 * Starts the OAuth flow and returns when complete
 */
export function startAuthServer(): Promise<AuthResult> {
    // New random values for every auth session:
    // - csrfToken goes into the setup form and the reset link, so another web
    //   page cannot submit the form or clear the credentials;
    // - oauthState goes to Strava and must come back unchanged in the callback,
    //   so a callback that this session did not start is refused.
    const csrfToken = randomToken();
    const oauthState = randomToken();

    return new Promise((resolve) => {
        // eslint-disable-next-line prefer-const
        let server: http.Server;
        let resolved = false;
        
        // Timeout after 5 minutes
        const timeout = setTimeout(() => {
            if (!resolved) {
                resolved = true;
                server?.close();
                resolve({
                    success: false,
                    message: 'Authentication timed out. Please try again.',
                });
            }
        }, 5 * 60 * 1000);
        
        const finish = (result: AuthResult) => {
            if (!resolved) {
                resolved = true;
                clearTimeout(timeout);
                // Give the browser time to render the response before closing
                setTimeout(() => {
                    server?.close();
                }, 1000);
                resolve(result);
            }
        };

        server = http.createServer(async (req, res) => {
            if (!ALLOWED_HOSTS.has(req.headers.host ?? '')) {
                res.writeHead(403, { 'Content-Type': 'text/plain' });
                res.end('Forbidden');
                return;
            }

            const url = new URL(req.url || '/', `http://localhost:${PORT}`);
            
            try {
                if (url.pathname === '/setup' && req.method === 'GET') {
                    // Handle reset parameter. It needs this session's token, so
                    // another web page cannot clear the credentials.
                    if (url.searchParams.get('reset') === 'true'
                        && tokensMatch(url.searchParams.get('token'), csrfToken)) {
                        await clearClientCredentials();
                    }
                    // Show setup form
                    const config = await loadConfig();
                    if (hasClientCredentials(config)) {
                        // Already have credentials, show intermediate page
                        res.writeHead(200, { 'Content-Type': 'text/html' });
                        res.end(credentialsExistPage(config.clientId!, csrfToken));
                    } else {
                        res.writeHead(200, { 'Content-Type': 'text/html' });
                        res.end(setupPage(csrfToken));
                    }
                }
                else if (url.pathname === '/setup' && req.method === 'POST') {
                    const origin = req.headers.origin;
                    if (origin !== undefined && !ALLOWED_ORIGINS.has(origin)) {
                        res.writeHead(403, { 'Content-Type': 'text/plain' });
                        res.end('Forbidden');
                        return;
                    }

                    const body = await readBody(req, MAX_FORM_BYTES);
                    if (body === undefined) {
                        res.writeHead(413, { 'Content-Type': 'text/plain' });
                        res.end('Request too large');
                        return;
                    }

                    const params = new URLSearchParams(body);
                    if (!tokensMatch(params.get('csrfToken'), csrfToken)) {
                        res.writeHead(403, { 'Content-Type': 'text/html' });
                        res.end(errorPage('This form has expired', 'Open the setup page again from Claude and try once more.'));
                        return;
                    }

                    const clientId = params.get('clientId')?.trim();
                    const clientSecret = params.get('clientSecret')?.trim();
                    
                    if (!clientId || !clientSecret) {
                        res.writeHead(200, { 'Content-Type': 'text/html' });
                        res.end(setupPage(csrfToken, 'Please enter both Client ID and Client Secret.'));
                        return;
                    }
                    
                    // Save credentials
                    await saveClientCredentials(clientId, clientSecret);
                    
                    // Redirect to Strava OAuth
                    const authUrl = buildAuthUrl(clientId, oauthState);
                    res.writeHead(302, { Location: authUrl });
                    res.end();
                }
                else if (url.pathname === '/auth') {
                    // Redirect to Strava OAuth
                    const config = await loadConfig();
                    if (!hasClientCredentials(config)) {
                        res.writeHead(302, { Location: '/setup' });
                        res.end();
                        return;
                    }
                    
                    const authUrl = buildAuthUrl(config.clientId!, oauthState);
                    res.writeHead(302, { Location: authUrl });
                    res.end();
                }
                else if (url.pathname === '/callback') {
                    // Handle OAuth callback. Check the state first: a callback
                    // that this session did not start changes nothing and does
                    // not end the session.
                    if (!tokensMatch(url.searchParams.get('state'), oauthState)) {
                        res.writeHead(400, { 'Content-Type': 'text/html' });
                        res.end(errorPage('Unexpected response from Strava', 'This sign-in was not started from this setup page. Open the setup page again from Claude and try once more.'));
                        return;
                    }

                    const code = url.searchParams.get('code');
                    const error = url.searchParams.get('error');
                    
                    if (error) {
                        await clearClientCredentials();
                        res.writeHead(200, { 'Content-Type': 'text/html' });
                        res.end(errorPage('Authorization denied', error, csrfToken));
                        finish({
                            success: false,
                            message: `Authorization denied: ${error}`,
                        });
                        return;
                    }
                    
                    if (!code) {
                        res.writeHead(200, { 'Content-Type': 'text/html' });
                        res.end(errorPage('No authorization code received', undefined, csrfToken));
                        finish({
                            success: false,
                            message: 'No authorization code received from Strava.',
                        });
                        return;
                    }
                    
                    // Exchange code for tokens
                    try {
                        const config = await loadConfig();
                        const tokenResponse = await axios.post('https://www.strava.com/oauth/token', {
                            client_id: config.clientId,
                            client_secret: config.clientSecret,
                            code: code,
                            grant_type: 'authorization_code',
                        });
                        
                        const { access_token, refresh_token, expires_at, athlete } = tokenResponse.data;
                        
                        // Save tokens
                        await saveConfig({
                            accessToken: access_token,
                            refreshToken: refresh_token,
                            expiresAt: expires_at,
                        });
                        
                        // Update process.env for immediate use
                        process.env.STRAVA_ACCESS_TOKEN = access_token;
                        process.env.STRAVA_REFRESH_TOKEN = refresh_token;
                        
                        const athleteName = athlete ? `${athlete.firstname} ${athlete.lastname}` : undefined;
                        
                        res.writeHead(200, { 'Content-Type': 'text/html' });
                        res.end(successPage(athleteName));
                        
                        finish({
                            success: true,
                            message: 'Successfully connected to Strava!',
                            athleteName,
                        });
                    } catch (err: any) {
                        await clearClientCredentials();
                        const errorMsg = err.response?.data?.message || err.message || 'Unknown error';
                        res.writeHead(200, { 'Content-Type': 'text/html' });
                        res.end(errorPage('Failed to exchange authorization code', errorMsg, csrfToken));
                        finish({
                            success: false,
                            message: `Failed to complete authentication: ${errorMsg}`,
                        });
                    }
                }
                else if (url.pathname === '/') {
                    // Root redirects to setup
                    res.writeHead(302, { Location: '/setup' });
                    res.end();
                }
                else {
                    // 404
                    res.writeHead(404, { 'Content-Type': 'text/plain' });
                    res.end('Not Found');
                }
            } catch (err: any) {
                console.error('Auth server error:', describeError(err));
                if (!res.headersSent) {
                    res.writeHead(500, { 'Content-Type': 'text/html' });
                }
                res.end(errorPage('Server error', err.message, csrfToken));
            }
        });
        
        server.listen(PORT, HOST, () => {
            console.error(`Auth server listening on http://localhost:${PORT} (${HOST} only)`);
        });
        
        server.on('error', (err: any) => {
            if (err.code === 'EADDRINUSE') {
                finish({
                    success: false,
                    message: `Port ${PORT} is already in use. Please close any other applications using this port and try again.`,
                });
            } else {
                finish({
                    success: false,
                    message: `Failed to start auth server: ${err.message}`,
                });
            }
        });
    });
}

/**
 * Builds the Strava OAuth authorization URL
 */
function buildAuthUrl(clientId: string, state: string): string {
    const params = new URLSearchParams({
        client_id: clientId,
        response_type: 'code',
        redirect_uri: REDIRECT_URI,
        approval_prompt: 'force',
        scope: REQUIRED_SCOPES,
        state,
    });
    return `https://www.strava.com/oauth/authorize?${params.toString()}`;
}

function randomToken(): string {
    return randomBytes(32).toString('hex');
}

/**
 * Compares a received token with the expected one in constant time.
 */
function tokensMatch(received: string | null, expected: string): boolean {
    if (!received) return false;
    const a = Buffer.from(received);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Reads a request body as text. Returns undefined when it is larger than
 * maxBytes, so a large request cannot fill the memory.
 */
function readBody(req: http.IncomingMessage, maxBytes: number): Promise<string | undefined> {
    return new Promise((resolve, reject) => {
        let body = '';
        let tooLarge = false;
        req.on('data', (chunk: Buffer) => {
            if (tooLarge) return;
            body += chunk.toString('utf8');
            if (Buffer.byteLength(body) > maxBytes) {
                tooLarge = true;
                body = '';
            }
        });
        req.on('end', () => resolve(tooLarge ? undefined : body));
        req.on('error', reject);
    });
}

/**
 * Gets the URL to open for the auth flow
 */
export function getAuthUrl(): string {
    return `http://localhost:${PORT}/setup`;
}

/**
 * Gets the port the auth server runs on
 */
export function getAuthPort(): number {
    return PORT;
}
