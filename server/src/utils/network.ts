import os from 'node:os';
import type { IncomingHttpHeaders } from 'node:http';

const CLIENT_PORT = Number(process.env.CLIENT_PORT || 5173);
const SERVER_PORT = Number(process.env.PORT || 3001);

let detectedPublicBaseUrl: string | null = null;

/**
 * 同一Wi-Fi上のスマートフォンからアクセス可能なローカルIPv4アドレスを推定して返す。
 */
export function getLocalIpv4Address(): string {
  const interfaces = os.networkInterfaces();
  const candidates: { name: string; address: string; priority: number }[] = [];

  for (const [name, infos] of Object.entries(interfaces)) {
    if (!infos) continue;
    for (const info of infos) {
      if (info.family !== 'IPv4' || info.internal) continue;

      const lowerName = name.toLowerCase();
      let priority = 2;
      if (
        lowerName.includes('vethernet') ||
        lowerName.includes('virtual') ||
        lowerName.includes('wsl') ||
        lowerName.includes('docker') ||
        lowerName.includes('vmware') ||
        lowerName.includes('loopback')
      ) {
        priority = 10;
      } else if (lowerName.includes('wi-fi') || lowerName.includes('wifi') || lowerName.includes('wlan')) {
        priority = 0;
      } else if (lowerName.includes('ethernet') || lowerName.includes('en0')) {
        priority = 1;
      }

      candidates.push({ name, address: info.address, priority });
    }
  }

  candidates.sort((a, b) => a.priority - b.priority);
  return candidates[0]?.address ?? 'localhost';
}

function getConfiguredPublicBaseUrl(): string | null {
  const explicit = process.env.PUBLIC_CLIENT_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, '');

  const renderUrl = process.env.RENDER_EXTERNAL_URL?.trim();
  if (renderUrl) return renderUrl.replace(/\/$/, '');

  const railwayDomain = process.env.RAILWAY_PUBLIC_DOMAIN?.trim();
  if (railwayDomain) {
    const withScheme = railwayDomain.startsWith('http')
      ? railwayDomain
      : `https://${railwayDomain}`;
    return withScheme.replace(/\/$/, '');
  }

  const flyApp = process.env.FLY_APP_NAME?.trim();
  if (flyApp) return `https://${flyApp}.fly.dev`;

  return null;
}

/**
 * 本番環境でアクセス元リクエストヘッダーから公開URL（https://xxx.onrender.com 等）を自動学習する。
 */
export function rememberPublicBaseUrlFromHeaders(headers: IncomingHttpHeaders): void {
  if (getConfiguredPublicBaseUrl()) return;

  const origin = typeof headers.origin === 'string' ? headers.origin.trim() : '';
  if (origin && /^https?:\/\//i.test(origin) && !/localhost|127\.0\.0\.1/i.test(origin)) {
    detectedPublicBaseUrl = origin.replace(/\/$/, '');
    return;
  }

  const forwardedHost =
    typeof headers['x-forwarded-host'] === 'string'
      ? headers['x-forwarded-host'].split(',')[0].trim()
      : '';
  const host = forwardedHost || (typeof headers.host === 'string' ? headers.host.trim() : '');
  if (!host || /localhost|127\.0\.0\.1/i.test(host)) return;

  const forwardedProto =
    typeof headers['x-forwarded-proto'] === 'string'
      ? headers['x-forwarded-proto'].split(',')[0].trim()
      : '';
  const proto = forwardedProto || (process.env.NODE_ENV === 'production' ? 'https' : 'http');
  detectedPublicBaseUrl = `${proto}://${host}`;
}

export function buildRoomNetworkUrls(roomId: string) {
  const configured = getConfiguredPublicBaseUrl();
  const isProd = process.env.NODE_ENV === 'production';
  const fallbackPort = isProd ? SERVER_PORT : CLIENT_PORT;
  const baseUrl =
    configured || detectedPublicBaseUrl || `http://${getLocalIpv4Address()}:${fallbackPort}`;
  const encodedId = encodeURIComponent(roomId);

  return {
    baseUrl,
    playUrl: `${baseUrl}/play/${encodedId}`,
    monitorUrl: `${baseUrl}/monitor/${encodedId}`,
    hostUrl: `${baseUrl}/host/${encodedId}`,
  };
}
