# NO MERCY // Local Wi-Fi & Phone-Only Hotspot LAN Guide (Zero Internet)

NO MERCY supports **100% offline local LAN multiplayer** — either **Phone-to-Phone directly** inside the Android APK (`LanHostPlugin`) OR with a PC running `/lan-server/server.js`.

---

## Option A: Phone-Only Host (Zero PC / Zero Router / Mobile Hotspot)

1. On **Player 1's Android phone**, turn ON **Mobile Hotspot** (Mobile Data can stay **OFF**).
2. Connect all friends' Android phones to Player 1's Hotspot Wi-Fi.
3. On **Player 1's phone**, open **NO MERCY APK**:
   - Go to **MULTIPLAYER -> LAN PARTY (WI-FI)**.
   - Enter a **Callsign**, choose **RED** or **GREEN**, and tap **HOST ROOM**.
   - The app launches the embedded native WebSocket server (`LanHostPlugin` on port `8080`) and displays the **Share Host IP** banner (commonly `192.168.43.1:8080` or `192.168.49.1:8080`).
4. On **each friend's phone**, open **NO MERCY APK**:
   - Go to **MULTIPLAYER -> LAN PARTY (WI-FI)**.
   - Enter the **Host IP:Port** shown on Player 1's screen (port `:8080` is added automatically if omitted).
   - Pick **Callsign** + **Team**, and tap **JOIN ROOM**.
5. **Host** picks Mode (`TEAM BATTLE` / `SEARCH & DESTROY`), Map, Weather, optionally toggles **FILL EMPTY SLOTS WITH BOTS**, and taps **START LAN MATCH**!

---

## Option B: Shared Wi-Fi Router (Phones Only)

1. Connect all Android phones to the same local Wi-Fi router (internet access not required).
2. Player 1 taps **HOST ROOM** inside the APK and shares the displayed Wi-Fi IP (`192.168.x.x:8080`).
3. Friends enter that IP and tap **JOIN ROOM**.

---

## Option C: PC / Browser Host (`/lan-server/server.js`)

If hosting from a desktop browser or dedicated PC:

```bash
cd lan-server
npm install
npm start
```

The server binds to `0.0.0.0:8080` and prints your local IPv4 address(es). All phones & browsers tap **JOIN ROOM** using that printed `IP:8080` (or `127.0.0.1:8080` on the host PC).

*(If Windows blocks incoming connections, allow inbound TCP port `8080` in Windows Defender Firewall.)*
