import { describe, expect, it } from 'vitest';
import { isBlockedHost, rewriteHlsManifest, validateUpstreamUrl } from '../functions/_proxyHelpers';

describe('SSRF protection (isBlockedHost / validateUpstreamUrl)', () => {
  it('blocks localhost, private IPv4, link-local metadata, CGNAT, and IPv6 private ranges', () => {
    expect(isBlockedHost('localhost')).toBe(true);
    expect(isBlockedHost('service.internal')).toBe(true);
    expect(isBlockedHost('127.0.0.1')).toBe(true);
    expect(isBlockedHost('10.0.0.5')).toBe(true);
    expect(isBlockedHost('192.168.1.1')).toBe(true);
    expect(isBlockedHost('172.16.0.1')).toBe(true);
    expect(isBlockedHost('169.254.169.254')).toBe(true);
    expect(isBlockedHost('100.64.0.1')).toBe(true);
    expect(isBlockedHost('[::1]')).toBe(true);
    expect(isBlockedHost('fe80::1')).toBe(true);
    expect(isBlockedHost('::ffff:127.0.0.1')).toBe(true);
    expect(isBlockedHost('2130706433')).toBe(true);
  });

  it('allows public hosts with http/https only', () => {
    expect(isBlockedHost('iptv-org.github.io')).toBe(false);
    expect(validateUpstreamUrl('https://iptv-org.github.io/iptv/us.m3u')?.hostname).toBe('iptv-org.github.io');
    expect(validateUpstreamUrl('http://8.8.8.8:8080/live.ts')?.hostname).toBe('8.8.8.8');
    expect(validateUpstreamUrl('file:///etc/passwd')).toBeNull();
    expect(validateUpstreamUrl('http://127.0.0.1:8080/secret')).toBeNull();
  });
});

describe('rewriteHlsManifest', () => {
  it('rewrites relative segments, absolute playlists, EXT-X-KEY, and EXT-X-MAP URIs', () => {
    const manifest = `#EXTM3U
#EXT-X-MAP:URI="init.mp4"
#EXT-X-KEY:METHOD=AES-128,URI="https://keys.example.com/k.key"
#EXTINF:6.0,
seg001.ts
#EXTINF:6.0,
https://cdn2.example.com/sub/seg002.ts`;

    const rewritten = rewriteHlsManifest(
      manifest,
      'http://origin.example.com/live/ch1/index.m3u8',
      'https://app.pages.dev/api/proxy',
      'VLC/3.0',
      'https://ref.example.com',
    );

    const lines = rewritten.split('\n');
    expect(lines[1]).toContain('URI="https://app.pages.dev/api/proxy?url=http%3A%2F%2Forigin.example.com%2Flive%2Fch1%2Finit.mp4');
    expect(lines[2]).toContain('URI="https://app.pages.dev/api/proxy?url=https%3A%2F%2Fkeys.example.com%2Fk.key');
    expect(lines[4]).toContain('https://app.pages.dev/api/proxy?url=http%3A%2F%2Forigin.example.com%2Flive%2Fch1%2Fseg001.ts');
    expect(lines[4]).toContain('ua=VLC%2F3.0');
    expect(lines[6]).toContain('https://app.pages.dev/api/proxy?url=https%3A%2F%2Fcdn2.example.com%2Fsub%2Fseg002.ts');
  });
});
