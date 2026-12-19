import { Capacitor, registerPlugin } from '@capacitor/core';

export interface LanIpEntry {
  iface: string;
  address: string;
}

export interface StartLanServerResult {
  started: boolean;
  port: number;
  primaryIp: string;
  ips: LanIpEntry[];
}

export interface GetLocalIpsResult {
  primaryIp: string;
  ips: LanIpEntry[];
}

interface LanHostPluginInterface {
  startServer(options: { port?: number }): Promise<StartLanServerResult>;
  stopServer(): Promise<{ stopped: boolean }>;
  getLocalIpAddresses(): Promise<GetLocalIpsResult>;
}

const LanHostNative = registerPlugin<LanHostPluginInterface>('LanHost');

export type HostRoomAttempt =
  | { ok: true; port: number; primaryIp: string; ips: LanIpEntry[] }
  | { ok: false; isDesktopFallback: boolean; error: string };

export class LanHostBridge {
  private static serverRunning = false;

  public static isHostingLocally(): boolean {
    return this.serverRunning;
  }

  public static async startHostRoom(port = 8080): Promise<HostRoomAttempt> {
    if (!Capacitor.isNativePlatform()) {
      return {
        ok: false,
        isDesktopFallback: true,
        error:
          'IN-APP PHONE HOSTING REQUIRES THE ANDROID APK. ON PC/BROWSER, RUN "node lan-server/server.js" AND JOIN WITH 127.0.0.1:8080.',
      };
    }

    try {
      const res = await LanHostNative.startServer({ port });
      this.serverRunning = Boolean(res.started);
      return {
        ok: true,
        port: res.port || port,
        primaryIp: res.primaryIp || '127.0.0.1',
        ips: res.ips || [],
      };
    } catch (err) {
      this.serverRunning = false;
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        isDesktopFallback: false,
        error: `FAILED TO START PHONE HOST: ${msg}`,
      };
    }
  }

  public static async stopHostRoom(): Promise<void> {
    if (!Capacitor.isNativePlatform() || !this.serverRunning) {
      this.serverRunning = false;
      return;
    }
    try {
      await LanHostNative.stopServer();
    } catch {
      // Ignore shutdown error
    } finally {
      this.serverRunning = false;
    }
  }

  public static async getLocalIpAddresses(): Promise<GetLocalIpsResult | null> {
    if (!Capacitor.isNativePlatform()) return null;
    try {
      return await LanHostNative.getLocalIpAddresses();
    } catch {
      return null;
    }
  }
}
