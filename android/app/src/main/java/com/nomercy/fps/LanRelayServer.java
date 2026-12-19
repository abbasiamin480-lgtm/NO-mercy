package com.nomercy.fps;

import java.net.InetSocketAddress;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.java_websocket.WebSocket;
import org.java_websocket.handshake.ClientHandshake;
import org.java_websocket.server.WebSocketServer;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Lightweight 20Hz local WebSocket relay server matching /lan-server/server.js.
 * Runs directly on the Android Host device over Wi-Fi or Hotspot with zero internet.
 */
public class LanRelayServer extends WebSocketServer {

    private static final long TICK_MS = 50L; // 20Hz authoritative tick

    private static class PlayerState {
        final int id;
        final WebSocket conn;
        String name;
        String team; // "red" | "green"
        double x;
        double y;
        double z;
        double yaw;
        double pitch;
        String weapon = "rifle";
        boolean crouching = false;
        boolean sprinting = false;
        boolean alive = true;
        int hp = 100;
        int kills = 0;

        PlayerState(int id, WebSocket conn, String name, String team) {
            this.id = id;
            this.conn = conn;
            this.name = name;
            this.team = team;
            this.z = "green".equals(team) ? 20.0 : -20.0;
            this.yaw = "green".equals(team) ? 0.0 : Math.PI;
        }
    }

    private final Object roomLock = new Object();
    private final AtomicInteger nextPlayerId = new AtomicInteger(1);
    private final Map<Integer, PlayerState> players = new ConcurrentHashMap<>();
    private final Map<WebSocket, Integer> socketToId = new ConcurrentHashMap<>();

    private final CountDownLatch startLatch = new CountDownLatch(1);
    private volatile Exception startError = null;
    private ScheduledExecutorService tickExecutor;

    // Room & Match state
    private Integer hostId = null;
    private boolean matchStarted = false;
    private String mode = "team_battle";
    private String mapId = "sector_d2";
    private String weather = "night_sandstorm";
    private boolean fillBots = true;
    private JSONArray hostBots = new JSONArray();

    private int redScore = 0;
    private int greenScore = 0;
    private int sdRedRounds = 0;
    private int sdGreenRounds = 0;
    private int sdRoundNum = 1;
    private String sdAttackers = "green";
    private boolean sdBombPlanted = false;
    private String sdBombSite = "A";
    private double sdBombFuse = 40.0;
    private double aerialCycleElapsed = 0.0;

    public LanRelayServer(int port) {
        super(new InetSocketAddress("0.0.0.0", port));
        setReuseAddr(true);
        setTcpNoDelay(true);
        setConnectionLostTimeout(15);
    }

    public boolean awaitStart(long timeoutMs) throws InterruptedException {
        return startLatch.await(timeoutMs, TimeUnit.MILLISECONDS);
    }

    public Exception getStartError() {
        return startError;
    }

    @Override
    public void onStart() {
        startLatch.countDown();
        tickExecutor = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "NoMercy-LanTick");
            t.setDaemon(true);
            return t;
        });
        tickExecutor.scheduleAtFixedRate(this::runTickSafely, TICK_MS, TICK_MS, TimeUnit.MILLISECONDS);
    }

    @Override
    public void onOpen(WebSocket conn, ClientHandshake handshake) {
        // Player registers on "join" message
    }

    @Override
    public void onClose(WebSocket conn, int code, String reason, boolean remote) {
        Integer pid = socketToId.remove(conn);
        if (pid == null) return;

        synchronized (roomLock) {
            players.remove(pid);
            if (hostId != null && hostId.equals(pid)) {
                Iterator<Integer> it = players.keySet().iterator();
                hostId = it.hasNext() ? it.next() : null;
            }
            if (players.isEmpty()) {
                matchStarted = false;
                resetMatchCounters();
            } else {
                broadcastJson(buildLobbySnapshot(), -1);
            }
        }
    }

    @Override
    public void onError(WebSocket conn, Exception ex) {
        if (conn == null && startLatch.getCount() > 0) {
            startError = ex;
            startLatch.countDown();
        }
    }

    @Override
    public void onMessage(WebSocket conn, String message) {
        JSONObject msg;
        try {
            msg = new JSONObject(message);
        } catch (JSONException e) {
            return;
        }

        String type = msg.optString("type", "");
        if ("join".equals(type)) {
            handleJoin(conn, msg);
            return;
        }

        Integer pid = socketToId.get(conn);
        if (pid == null) return;

        synchronized (roomLock) {
            PlayerState player = players.get(pid);
            if (player == null) return;

            switch (type) {
                case "switch_team": {
                    player.team = "red".equals(msg.optString("team")) ? "red" : "green";
                    broadcastJson(buildLobbySnapshot(), -1);
                    break;
                }
                case "lobby_config": {
                    if (hostId == null || !hostId.equals(pid)) return;
                    JSONObject cfg = msg.optJSONObject("config");
                    if (cfg != null) {
                        String m = cfg.optString("mode", "");
                        if ("team_battle".equals(m) || "search_destroy".equals(m)) mode = m;
                        String map = cfg.optString("mapId", "");
                        if ("ruined_city".equals(map) || "sector_d2".equals(map)) mapId = map;
                        String w = cfg.optString("weather", "");
                        if ("dust_day".equals(w) || "night_sandstorm".equals(w)) weather = w;
                        if (cfg.has("fillBots")) fillBots = cfg.optBoolean("fillBots", true);
                        if ("search_destroy".equals(mode)) mapId = "sector_d2";
                    }
                    broadcastJson(buildLobbySnapshot(), -1);
                    break;
                }
                case "start_match": {
                    if (hostId == null || !hostId.equals(pid)) return;
                    resetMatchCounters();
                    matchStarted = true;
                    try {
                        JSONObject payload = new JSONObject();
                        payload.put("type", "match_started");
                        payload.put("hostId", hostId);
                        payload.put("config", buildConfigJson());
                        payload.put("players", buildLobbyPlayersArray());
                        broadcastJson(payload, -1);
                    } catch (JSONException ignored) {}
                    break;
                }
                case "return_lobby": {
                    if (hostId == null || !hostId.equals(pid)) return;
                    matchStarted = false;
                    broadcastJson(buildLobbySnapshot(), -1);
                    break;
                }
                case "state": {
                    player.x = msg.optDouble("x", player.x);
                    player.y = msg.optDouble("y", player.y);
                    player.z = msg.optDouble("z", player.z);
                    player.yaw = msg.optDouble("yaw", player.yaw);
                    player.pitch = msg.optDouble("pitch", player.pitch);
                    String w = msg.optString("weapon", "");
                    if (!w.isEmpty()) player.weapon = w;
                    player.crouching = msg.optBoolean("crouching", player.crouching);
                    player.sprinting = msg.optBoolean("sprinting", player.sprinting);
                    if (msg.has("alive")) player.alive = msg.optBoolean("alive", player.alive);
                    if (msg.has("hp")) player.hp = msg.optInt("hp", player.hp);
                    break;
                }
                case "bot_states": {
                    if (hostId == null || !hostId.equals(pid)) return;
                    JSONArray arr = msg.optJSONArray("bots");
                    if (arr != null) hostBots = arr;
                    break;
                }
                case "bot_kill_score": {
                    if (hostId == null || !hostId.equals(pid) || !matchStarted) return;
                    if ("team_battle".equals(mode)) {
                        String st = msg.optString("scoringTeam", "");
                        if ("red".equals(st)) redScore += 1;
                        else if ("green".equals(st)) greenScore += 1;
                        checkTeamBattleWin();
                    }
                    break;
                }
                case "shoot": {
                    try {
                        JSONObject relay = new JSONObject();
                        relay.put("type", "shoot");
                        relay.put("fromId", pid);
                        relay.put("muzzle", msg.optJSONArray("muzzle"));
                        relay.put("end", msg.optJSONArray("end"));
                        relay.put("weapon", msg.optString("weapon", player.weapon));
                        broadcastJson(relay, pid);
                    } catch (JSONException ignored) {}
                    break;
                }
                case "hit": {
                    int targetId = msg.optInt("targetPlayerId", -1);
                    PlayerState target = players.get(targetId);
                    if (target == null || !target.alive || target.team.equals(player.team)) return;
                    int dmg = Math.max(1, Math.min(250, msg.optInt("damage", 25)));
                    target.hp = Math.max(0, target.hp - dmg);
                    String weap = msg.optString("weapon", "CARBINE");
                    try {
                        JSONObject dmgEvt = new JSONObject();
                        dmgEvt.put("type", "damaged");
                        dmgEvt.put("damage", dmg);
                        dmgEvt.put("fromId", pid);
                        dmgEvt.put("fromName", player.name);
                        dmgEvt.put("weapon", weap);
                        dmgEvt.put("newHp", target.hp);
                        sendJson(target.conn, dmgEvt);
                    } catch (JSONException ignored) {}

                    if (target.hp <= 0) {
                        target.alive = false;
                        player.kills += 1;
                        handleAwardScore(
                                player.team,
                                target,
                                player.name,
                                weap,
                                msg.optBoolean("isHeadshot", false),
                                msg.optBoolean("isWallbang", false)
                        );
                    }
                    break;
                }
                case "respawn": {
                    player.hp = 100;
                    player.alive = true;
                    player.x = msg.optDouble("x", player.x);
                    player.y = msg.optDouble("y", player.y);
                    player.z = msg.optDouble("z", player.z);
                    player.yaw = msg.optDouble("yaw", player.yaw);
                    break;
                }
                case "throwable": {
                    try {
                        JSONObject relay = new JSONObject();
                        relay.put("type", "throwable");
                        relay.put("fromId", pid);
                        relay.put("kind", msg.optString("kind", "frag"));
                        relay.put("origin", msg.optJSONArray("origin"));
                        relay.put("dir", msg.optJSONArray("dir"));
                        relay.put("vel", msg.optJSONArray("vel"));
                        relay.put("team", player.team);
                        broadcastJson(relay, pid);
                    } catch (JSONException ignored) {}
                    break;
                }
                case "c4_plant": {
                    if (!matchStarted || !"search_destroy".equals(mode) || sdBombPlanted) return;
                    sdBombPlanted = true;
                    sdBombSite = "B".equals(msg.optString("siteLabel")) ? "B" : "A";
                    sdBombFuse = 40.0;
                    try {
                        JSONObject relay = new JSONObject();
                        relay.put("type", "c4_plant");
                        relay.put("siteLabel", sdBombSite);
                        relay.put("pos", msg.optJSONArray("pos"));
                        relay.put("by", player.name);
                        broadcastJson(relay, -1);
                    } catch (JSONException ignored) {}
                    break;
                }
                case "c4_defuse": {
                    if (!matchStarted || !"search_destroy".equals(mode) || !sdBombPlanted) return;
                    sdBombPlanted = false;
                    String defenderTeam = "red".equals(sdAttackers) ? "green" : "red";
                    try {
                        JSONObject relay = new JSONObject();
                        relay.put("type", "c4_defuse");
                        relay.put("by", player.name);
                        broadcastJson(relay, -1);
                    } catch (JSONException ignored) {}
                    awardSdRound(defenderTeam, "C4 DEFUSED");
                    break;
                }
                case "sd_round_win": {
                    if (hostId == null || !hostId.equals(pid) || !matchStarted) return;
                    String w = "red".equals(msg.optString("winner")) ? "red" : "green";
                    awardSdRound(w, msg.optString("reason", "ELIMINATION"));
                    break;
                }
                default:
                    break;
            }
        }
    }

    private void handleJoin(WebSocket conn, JSONObject msg) {
        synchronized (roomLock) {
            int pid = nextPlayerId.getAndIncrement();
            String rawName = msg.optString("name", "OP-" + pid).trim().toUpperCase();
            if (rawName.length() > 14) rawName = rawName.substring(0, 14);
            if (rawName.isEmpty()) rawName = "OP-" + pid;
            String team = "red".equals(msg.optString("team")) ? "red" : "green";

            if (hostId == null) hostId = pid;

            PlayerState player = new PlayerState(pid, conn, rawName, team);
            players.put(pid, player);
            socketToId.put(conn, pid);

            try {
                JSONObject welcome = new JSONObject();
                welcome.put("type", "welcome");
                welcome.put("playerId", pid);
                welcome.put("lobby", buildLobbySnapshot());
                sendJson(conn, welcome);
            } catch (JSONException ignored) {}

            broadcastJson(buildLobbySnapshot(), -1);
        }
    }

    private void handleAwardScore(
            String killerTeam,
            PlayerState victim,
            String killerName,
            String weapon,
            boolean isHeadshot,
            boolean isWallbang
    ) {
        if ("team_battle".equals(mode)) {
            if ("red".equals(killerTeam)) redScore += 1;
            else greenScore += 1;
        }
        try {
            JSONObject evt = new JSONObject();
            evt.put("type", "kill_event");
            evt.put("killer", killerName);
            evt.put("killerTeam", killerTeam);
            evt.put("victimId", victim.id);
            evt.put("victimName", victim.name);
            evt.put("victimTeam", victim.team);
            evt.put("weapon", weapon);
            evt.put("isHeadshot", isHeadshot);
            evt.put("isWallbang", isWallbang);
            evt.put("redScore", redScore);
            evt.put("greenScore", greenScore);
            broadcastJson(evt, -1);
        } catch (JSONException ignored) {}

        if ("team_battle".equals(mode)) {
            checkTeamBattleWin();
        }
    }

    private void checkTeamBattleWin() {
        if (redScore >= 40 || greenScore >= 40) {
            String winner = redScore >= 40 ? "red" : "green";
            matchStarted = false;
            try {
                JSONObject end = new JSONObject();
                end.put("type", "match_end");
                end.put("winner", winner);
                end.put("redScore", redScore);
                end.put("greenScore", greenScore);
                broadcastJson(end, -1);
            } catch (JSONException ignored) {}
        }
    }

    private void awardSdRound(String winner, String reason) {
        if ("red".equals(winner)) sdRedRounds += 1;
        else sdGreenRounds += 1;
        sdBombPlanted = false;

        if (sdRedRounds >= 5 || sdGreenRounds >= 5) {
            matchStarted = false;
            try {
                JSONObject end = new JSONObject();
                end.put("type", "sd_round_end");
                end.put("winner", winner);
                end.put("reason", reason);
                end.put("sdRedRounds", sdRedRounds);
                end.put("sdGreenRounds", sdGreenRounds);
                end.put("matchOver", true);
                broadcastJson(end, -1);
            } catch (JSONException ignored) {}
            return;
        }

        sdRoundNum += 1;
        sdAttackers = (sdRoundNum % 2 == 1) ? "green" : "red";
        sdBombFuse = 40.0;
        for (PlayerState p : players.values()) {
            p.hp = 100;
            p.alive = true;
        }
        try {
            JSONObject end = new JSONObject();
            end.put("type", "sd_round_end");
            end.put("winner", winner);
            end.put("reason", reason);
            end.put("sdRedRounds", sdRedRounds);
            end.put("sdGreenRounds", sdGreenRounds);
            end.put("sdRoundNum", sdRoundNum);
            end.put("sdAttackers", sdAttackers);
            end.put("matchOver", false);
            broadcastJson(end, -1);
        } catch (JSONException ignored) {}
    }

    private void runTickSafely() {
        try {
            synchronized (roomLock) {
                if (!matchStarted || players.isEmpty()) return;

                double dt = TICK_MS / 1000.0;
                aerialCycleElapsed = (aerialCycleElapsed + dt) % 15.0;

                if ("search_destroy".equals(mode) && sdBombPlanted) {
                    sdBombFuse -= dt;
                    if (sdBombFuse <= 0) {
                        sdBombPlanted = false;
                        try {
                            JSONObject boom = new JSONObject();
                            boom.put("type", "c4_explode");
                            broadcastJson(boom, -1);
                        } catch (JSONException ignored) {}
                        awardSdRound(sdAttackers, "C4 DETONATED");
                        return;
                    }
                }

                JSONArray arr = new JSONArray();
                for (PlayerState p : players.values()) {
                    JSONObject o = new JSONObject();
                    o.put("id", p.id);
                    o.put("name", p.name);
                    o.put("team", p.team);
                    o.put("x", p.x);
                    o.put("y", p.y);
                    o.put("z", p.z);
                    o.put("yaw", p.yaw);
                    o.put("pitch", p.pitch);
                    o.put("weapon", p.weapon);
                    o.put("crouching", p.crouching);
                    o.put("sprinting", p.sprinting);
                    o.put("alive", p.alive);
                    o.put("hp", p.hp);
                    o.put("kills", p.kills);
                    arr.put(o);
                }

                JSONObject tick = new JSONObject();
                tick.put("type", "world_tick");
                tick.put("players", arr);
                tick.put("bots", fillBots ? hostBots : new JSONArray());
                tick.put("redScore", redScore);
                tick.put("greenScore", greenScore);
                tick.put("sdRedRounds", sdRedRounds);
                tick.put("sdGreenRounds", sdGreenRounds);
                tick.put("sdRoundNum", sdRoundNum);
                tick.put("sdBombPlanted", sdBombPlanted);
                tick.put("sdBombFuse", sdBombFuse);
                tick.put("aerialCycleElapsed", aerialCycleElapsed);
                broadcastJson(tick, -1);
            }
        } catch (Exception ignored) {
        }
    }

    private void resetMatchCounters() {
        redScore = 0;
        greenScore = 0;
        sdRedRounds = 0;
        sdGreenRounds = 0;
        sdRoundNum = 1;
        sdAttackers = "green";
        sdBombPlanted = false;
        sdBombFuse = 40.0;
        aerialCycleElapsed = 0.0;
        hostBots = new JSONArray();
        for (PlayerState p : players.values()) {
            p.hp = 100;
            p.alive = true;
            p.kills = 0;
        }
    }

    private JSONObject buildConfigJson() throws JSONException {
        JSONObject cfg = new JSONObject();
        cfg.put("mode", mode);
        cfg.put("mapId", mapId);
        cfg.put("weather", weather);
        cfg.put("fillBots", fillBots);
        return cfg;
    }

    private JSONArray buildLobbyPlayersArray() throws JSONException {
        JSONArray arr = new JSONArray();
        for (PlayerState p : players.values()) {
            JSONObject o = new JSONObject();
            o.put("id", p.id);
            o.put("name", p.name);
            o.put("team", p.team);
            o.put("isHost", hostId != null && hostId.equals(p.id));
            o.put("kills", p.kills);
            arr.put(o);
        }
        return arr;
    }

    private JSONObject buildLobbySnapshot() {
        JSONObject obj = new JSONObject();
        try {
            obj.put("type", "lobby_state");
            obj.put("hostId", hostId != null ? hostId : JSONObject.NULL);
            obj.put("matchStarted", matchStarted);
            obj.put("config", buildConfigJson());
            obj.put("players", buildLobbyPlayersArray());
        } catch (JSONException ignored) {}
        return obj;
    }

    private void sendJson(WebSocket conn, JSONObject obj) {
        if (conn != null && conn.isOpen()) {
            conn.send(obj.toString());
        }
    }

    private void broadcastJson(JSONObject obj, int excludeId) {
        String encoded = obj.toString();
        for (PlayerState p : players.values()) {
            if (excludeId >= 0 && p.id == excludeId) continue;
            if (p.conn != null && p.conn.isOpen()) {
                p.conn.send(encoded);
            }
        }
    }

    public void shutdown() {
        if (tickExecutor != null) {
            tickExecutor.shutdownNow();
            tickExecutor = null;
        }
        try {
            stop(800);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        players.clear();
        socketToId.clear();
    }
}
