package com.nomercy.fps;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Enumeration;
import java.util.List;

@CapacitorPlugin(name = "LanHost")
public class LanHostPlugin extends Plugin {

    private LanRelayServer server;
    private int activePort = 8080;

    @PluginMethod
    public void startServer(PluginCall call) {
        int port = call.getInt("port", 8080);

        stopExistingServer();

        try {
            LanRelayServer nextServer = new LanRelayServer(port);
            nextServer.start();
            boolean started = nextServer.awaitStart(2500);
            if (!started || nextServer.getStartError() != null) {
                Exception err = nextServer.getStartError();
                nextServer.shutdown();
                call.reject(
                        err != null
                                ? "Failed to start LAN server: " + err.getMessage()
                                : "LAN server start timed out on port " + port
                );
                return;
            }

            this.server = nextServer;
            this.activePort = port;

            JSObject ret = new JSObject();
            ret.put("started", true);
            ret.put("port", activePort);
            appendIpInfo(ret);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Unable to start LAN server: " + e.getMessage());
        }
    }

    @PluginMethod
    public void stopServer(PluginCall call) {
        stopExistingServer();
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getLocalIpAddresses(PluginCall call) {
        JSObject ret = new JSObject();
        appendIpInfo(ret);
        call.resolve(ret);
    }

    @Override
    protected void handleOnDestroy() {
        stopExistingServer();
        super.handleOnDestroy();
    }

    private synchronized void stopExistingServer() {
        if (server != null) {
            server.shutdown();
            server = null;
        }
    }

    private static class IpCandidate {
        final String iface;
        final String address;
        final int priority;

        IpCandidate(String iface, String address, int priority) {
            this.iface = iface;
            this.address = address;
            this.priority = priority;
        }
    }

    private void appendIpInfo(JSObject target) {
        List<IpCandidate> candidates = enumerateLanIpv4();
        JSArray list = new JSArray();
        for (IpCandidate c : candidates) {
            JSObject row = new JSObject();
            row.put("iface", c.iface);
            row.put("address", c.address);
            list.put(row);
        }
        target.put("ips", list);
        target.put("primaryIp", candidates.isEmpty() ? "127.0.0.1" : candidates.get(0).address);
    }

    private List<IpCandidate> enumerateLanIpv4() {
        List<IpCandidate> out = new ArrayList<>();
        try {
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            if (interfaces == null) return out;

            for (NetworkInterface nif : Collections.list(interfaces)) {
                if (!nif.isUp() || nif.isLoopback() || nif.isVirtual()) continue;
                String name = nif.getName() != null ? nif.getName().toLowerCase() : "";

                Enumeration<InetAddress> addrs = nif.getInetAddresses();
                for (InetAddress addr : Collections.list(addrs)) {
                    if (!(addr instanceof Inet4Address) || addr.isLoopbackAddress()) continue;
                    String ip = addr.getHostAddress();
                    if (ip == null) continue;

                    int priority = scoreInterface(name, ip);
                    out.add(new IpCandidate(nif.getName(), ip, priority));
                }
            }
        } catch (Exception ignored) {}

        Collections.sort(out, Comparator.comparingInt(a -> a.priority));
        return out;
    }

    private int scoreInterface(String ifaceName, String ip) {
        // Prioritize Android Hotspot / Wi-Fi Direct / Wi-Fi STA interfaces first
        if (ifaceName.startsWith("ap") || ifaceName.startsWith("swlan")) return 0;
        if (ip.startsWith("192.168.43.") || ip.startsWith("192.168.49.")) return 1;
        if (ifaceName.startsWith("wlan")) return 2;
        if (ip.startsWith("192.168.")) return 3;
        if (ip.startsWith("10.")) return 4;
        if (ifaceName.startsWith("eth") || ifaceName.startsWith("rndis")) return 5;
        return 10;
    }
}
