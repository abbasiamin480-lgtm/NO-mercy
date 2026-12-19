import http from 'node:http';
import os from 'node:os';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT || 8080);
const TICK_MS = 50; // 20Hz authoritative snapshot & timer sync

const server = http.createServer((req, res) => {
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(
    JSON.stringify({
      game: 'NO MERCY',
      mode: 'LOCAL_LAN_SERVER',
      players: room.players.size,
      matchStarted: room.matchStarted,
    })
  );
});

const wss = new WebSocketServer({ server });

let nextPlayerId = 1;

const room = {
  hostId: null,
  matchStarted: false,
  config: {
    mode: 'team_battle', // 'team_battle' | 'search_destroy'
    mapId: 'sector_d2', // 'ruined_city' | 'sector_d2'
    weather: 'night_sandstorm', // 'dust_day' | 'night_sandstorm'
    fillBots: true,
  },
  players: new Map(), // playerId -> player state
  hostBots: [], // optional fill-bots relayed by host
  redScore: 0,
  greenScore: 0,
  sdRedRounds: 0,
  sdGreenRounds: 0,
  sdRoundNum: 1,
  sdAttackers: 'green',
  sdBombPlanted: false,
  sdBombSite: 'A',
  sdBombPos: { x: 0, y: 0, z: 0 },
  sdBombFuse: 40,
  aerialCycleElapsed: 0, // 0..15s loop synced across all phones
};

function getLocalIPs() {
  const ips = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    const list = ifaces[name] || [];
    for (const info of list) {
      if (info.family === 'IPv4' && !info.internal) {
        ips.push({ iface: name, address: info.address });
      }
    }
  }
  return ips;
}

function sendTo(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcast(payload, excludeId = null) {
  const encoded = JSON.stringify(payload);
  for (const [id, p] of room.players.entries()) {
    if (excludeId !== null && id === excludeId) continue;
    if (p.ws && p.ws.readyState === 1) {
      p.ws.send(encoded);
    }
  }
}

function buildLobbySnapshot() {
  const players = [];
  for (const p of room.players.values()) {
    players.push({
      id: p.id,
      name: p.name,
      team: p.team,
      isHost: p.id === room.hostId,
      kills: p.kills,
    });
  }
  return {
    type: 'lobby_state',
    hostId: room.hostId,
    matchStarted: room.matchStarted,
    config: room.config,
    players,
  };
}

function resetMatchCounters() {
  room.redScore = 0;
  room.greenScore = 0;
  room.sdRedRounds = 0;
  room.sdGreenRounds = 0;
  room.sdRoundNum = 1;
  room.sdAttackers = 'green';
  room.sdBombPlanted = false;
  room.sdBombFuse = 40;
  room.aerialCycleElapsed = 0;
  room.hostBots = [];
  for (const p of room.players.values()) {
    p.hp = 100;
    p.armor = 0;
    p.alive = true;
    p.kills = 0;
  }
}

function handleAwardScore(killerTeam, victimId, killerName, weapon, isHeadshot, isWallbang) {
  if (room.config.mode === 'team_battle') {
    if (killerTeam === 'red') room.redScore += 1;
    else if (killerTeam === 'green') room.greenScore += 1;
  }

  broadcast({
    type: 'kill_event',
    killer: killerName,
    killerTeam,
    victimId,
    victimName: room.players.get(victimId)?.name || 'PLAYER',
    victimTeam: room.players.get(victimId)?.team || 'red',
    weapon,
    isHeadshot: Boolean(isHeadshot),
    isWallbang: Boolean(isWallbang),
    redScore: room.redScore,
    greenScore: room.greenScore,
  });

  if (room.config.mode === 'team_battle' && (room.redScore >= 40 || room.greenScore >= 40)) {
    const winner = room.redScore >= 40 ? 'red' : 'green';
    room.matchStarted = false;
    broadcast({ type: 'match_end', winner, redScore: room.redScore, greenScore: room.greenScore });
  }
}

wss.on('connection', (ws) => {
  const playerId = nextPlayerId++;
  let registered = false;

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'join') {
      const cleanName = String(msg.name || `OP-${playerId}`)
        .trim()
        .slice(0, 14)
        .toUpperCase() || `OP-${playerId}`;
      const team = msg.team === 'red' ? 'red' : 'green';

      if (room.hostId === null) {
        room.hostId = playerId;
      }

      const player = {
        id: playerId,
        ws,
        name: cleanName,
        team,
        x: 0,
        y: 0,
        z: team === 'green' ? 20 : -20,
        yaw: team === 'green' ? 0 : Math.PI,
        pitch: 0,
        weapon: 'rifle',
        crouching: false,
        sprinting: false,
        alive: true,
        hp: 100,
        armor: 0,
        kills: 0,
      };
      room.players.set(playerId, player);
      registered = true;

      sendTo(ws, {
        type: 'welcome',
        playerId,
        lobby: buildLobbySnapshot(),
      });
      broadcast(buildLobbySnapshot());
      console.log(`[LAN] + ${cleanName} (#${playerId}, ${team.toUpperCase()}) joined. Total: ${room.players.size}`);
      return;
    }

    const player = room.players.get(playerId);
    if (!registered || !player) return;

    switch (msg.type) {
      case 'switch_team': {
        player.team = msg.team === 'red' ? 'red' : 'green';
        broadcast(buildLobbySnapshot());
        break;
      }
      case 'lobby_config': {
        if (playerId !== room.hostId) return;
        const cfg = msg.config || {};
        if (cfg.mode === 'team_battle' || cfg.mode === 'search_destroy') {
          room.config.mode = cfg.mode;
        }
        if (cfg.mapId === 'ruined_city' || cfg.mapId === 'sector_d2') {
          room.config.mapId = cfg.mapId;
        }
        if (cfg.weather === 'dust_day' || cfg.weather === 'night_sandstorm') {
          room.config.weather = cfg.weather;
        }
        if (typeof cfg.fillBots === 'boolean') {
          room.config.fillBots = cfg.fillBots;
        }
        if (room.config.mode === 'search_destroy') {
          room.config.mapId = 'sector_d2';
        }
        broadcast(buildLobbySnapshot());
        break;
      }
      case 'start_match': {
        if (playerId !== room.hostId) return;
        resetMatchCounters();
        room.matchStarted = true;
        broadcast({
          type: 'match_started',
          hostId: room.hostId,
          config: room.config,
          players: buildLobbySnapshot().players,
        });
        console.log(`[LAN] Match started by ${player.name}: ${room.config.mode} on ${room.config.mapId}`);
        break;
      }
      case 'return_lobby': {
        if (playerId !== room.hostId) return;
        room.matchStarted = false;
        broadcast(buildLobbySnapshot());
        break;
      }
      case 'state': {
        player.x = Number(msg.x) || 0;
        player.y = Number(msg.y) || 0;
        player.z = Number(msg.z) || 0;
        player.yaw = Number(msg.yaw) || 0;
        player.pitch = Number(msg.pitch) || 0;
        player.weapon = typeof msg.weapon === 'string' ? msg.weapon : 'rifle';
        player.crouching = Boolean(msg.crouching);
        player.sprinting = Boolean(msg.sprinting);
        player.alive = typeof msg.alive === 'boolean' ? msg.alive : player.alive;
        if (typeof msg.hp === 'number') player.hp = msg.hp;
        break;
      }
      case 'bot_states': {
        if (playerId !== room.hostId || !Array.isArray(msg.bots)) return;
        room.hostBots = msg.bots.slice(0, 12);
        break;
      }
      case 'bot_kill_score': {
        if (playerId !== room.hostId || !room.matchStarted) return;
        if (room.config.mode === 'team_battle') {
          if (msg.scoringTeam === 'red') room.redScore += 1;
          else if (msg.scoringTeam === 'green') room.greenScore += 1;
          if (room.redScore >= 40 || room.greenScore >= 40) {
            const winner = room.redScore >= 40 ? 'red' : 'green';
            room.matchStarted = false;
            broadcast({ type: 'match_end', winner, redScore: room.redScore, greenScore: room.greenScore });
          }
        }
        break;
      }
      case 'shoot': {
        broadcast(
          {
            type: 'shoot',
            fromId: playerId,
            muzzle: msg.muzzle,
            end: msg.end,
            weapon: msg.weapon || player.weapon,
          },
          playerId
        );
        break;
      }
      case 'hit': {
        const target = room.players.get(Number(msg.targetPlayerId));
        if (!target || !target.alive || target.team === player.team) return;
        const dmg = Math.max(1, Math.min(250, Math.round(Number(msg.damage) || 25)));
        target.hp = Math.max(0, target.hp - dmg);
        sendTo(target.ws, {
          type: 'damaged',
          damage: dmg,
          fromId: playerId,
          fromName: player.name,
          weapon: msg.weapon || 'CARBINE',
          newHp: target.hp,
        });
        if (target.hp <= 0) {
          target.alive = false;
          player.kills += 1;
          handleAwardScore(
            player.team,
            target.id,
            player.name,
            msg.weapon || 'CARBINE',
            msg.isHeadshot,
            msg.isWallbang
          );
        }
        break;
      }
      case 'respawn': {
        player.hp = 100;
        player.alive = true;
        player.x = Number(msg.x) || 0;
        player.y = Number(msg.y) || 0;
        player.z = Number(msg.z) || 0;
        player.yaw = Number(msg.yaw) || 0;
        break;
      }
      case 'throwable': {
        broadcast(
          {
            type: 'throwable',
            fromId: playerId,
            kind: msg.kind,
            origin: msg.origin,
            dir: msg.dir,
            vel: msg.vel,
            team: player.team,
          },
          playerId
        );
        break;
      }
      case 'c4_plant': {
        if (!room.matchStarted || room.config.mode !== 'search_destroy' || room.sdBombPlanted) return;
        room.sdBombPlanted = true;
        room.sdBombSite = msg.siteLabel === 'B' ? 'B' : 'A';
        room.sdBombPos = msg.pos || { x: player.x, y: player.y, z: player.z };
        room.sdBombFuse = 40;
        broadcast({
          type: 'c4_plant',
          siteLabel: room.sdBombSite,
          pos: room.sdBombPos,
          by: player.name,
        });
        break;
      }
      case 'c4_defuse': {
        if (!room.matchStarted || room.config.mode !== 'search_destroy' || !room.sdBombPlanted) return;
        room.sdBombPlanted = false;
        const defenderTeam = room.sdAttackers === 'red' ? 'green' : 'red';
        broadcast({ type: 'c4_defuse', by: player.name });
        awardSdRound(defenderTeam, 'C4 DEFUSED');
        break;
      }
      case 'sd_round_win': {
        if (playerId !== room.hostId || !room.matchStarted) return;
        awardSdRound(msg.winner === 'red' ? 'red' : 'green', String(msg.reason || 'ELIMINATION'));
        break;
      }
      default:
        break;
    }
  });

  ws.on('close', () => {
    if (!registered) return;
    const old = room.players.get(playerId);
    room.players.delete(playerId);
    if (room.hostId === playerId) {
      const next = room.players.keys().next();
      room.hostId = next.done ? null : next.value;
    }
    if (room.players.size === 0) {
      room.matchStarted = false;
      resetMatchCounters();
    } else {
      broadcast(buildLobbySnapshot());
    }
    console.log(`[LAN] - ${old?.name || playerId} disconnected. Remaining: ${room.players.size}`);
  });
});

function awardSdRound(winner, reason) {
  if (winner === 'red') room.sdRedRounds += 1;
  else room.sdGreenRounds += 1;
  room.sdBombPlanted = false;

  if (room.sdRedRounds >= 5 || room.sdGreenRounds >= 5) {
    room.matchStarted = false;
    broadcast({
      type: 'sd_round_end',
      winner,
      reason,
      sdRedRounds: room.sdRedRounds,
      sdGreenRounds: room.sdGreenRounds,
      matchOver: true,
    });
    return;
  }

  room.sdRoundNum += 1;
  room.sdAttackers = room.sdRoundNum % 2 === 1 ? 'green' : 'red';
  room.sdBombFuse = 40;
  for (const p of room.players.values()) {
    p.hp = 100;
    p.alive = true;
  }
  broadcast({
    type: 'sd_round_end',
    winner,
    reason,
    sdRedRounds: room.sdRedRounds,
    sdGreenRounds: room.sdGreenRounds,
    sdRoundNum: room.sdRoundNum,
    sdAttackers: room.sdAttackers,
    matchOver: false,
  });
}

// Authoritative 20Hz LAN Broadcast Tick
setInterval(() => {
  if (!room.matchStarted || room.players.size === 0) return;

  const dt = TICK_MS / 1000;
  room.aerialCycleElapsed = (room.aerialCycleElapsed + dt) % 15.0;

  if (room.config.mode === 'search_destroy' && room.sdBombPlanted) {
    room.sdBombFuse -= dt;
    if (room.sdBombFuse <= 0) {
      room.sdBombPlanted = false;
      broadcast({ type: 'c4_explode' });
      awardSdRound(room.sdAttackers, 'C4 DETONATED');
      return;
    }
  }

  const players = [];
  for (const p of room.players.values()) {
    players.push({
      id: p.id,
      name: p.name,
      team: p.team,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      pitch: p.pitch,
      weapon: p.weapon,
      crouching: p.crouching,
      sprinting: p.sprinting,
      alive: p.alive,
      hp: p.hp,
      kills: p.kills,
    });
  }

  broadcast({
    type: 'world_tick',
    players,
    bots: room.config.fillBots ? room.hostBots : [],
    redScore: room.redScore,
    greenScore: room.greenScore,
    sdRedRounds: room.sdRedRounds,
    sdGreenRounds: room.sdGreenRounds,
    sdRoundNum: room.sdRoundNum,
    sdBombPlanted: room.sdBombPlanted,
    sdBombFuse: room.sdBombFuse,
    aerialCycleElapsed: room.aerialCycleElapsed,
  });
}, TICK_MS);

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n======================================================');
  console.log('  NO MERCY // OFFLINE LOCAL LAN SERVER (20Hz TICK)');
  console.log('======================================================');
  console.log(`  Port: ${PORT} (Zero Internet Required)`);
  const ips = getLocalIPs();
  if (ips.length === 0) {
    console.log(`  Connect via: 127.0.0.1:${PORT}`);
  } else {
    console.log('  Enter one of these Host IPs in NO MERCY -> LAN PARTY:');
    for (const item of ips) {
      console.log(`    [${item.iface}]  ->  ${item.address}:${PORT}`);
    }
  }
  console.log('======================================================\n');
});
