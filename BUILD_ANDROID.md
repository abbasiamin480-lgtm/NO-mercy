# Building the NO MERCY Android APK (Capacitor)

NO MERCY is pre-configured with **Capacitor Android** (`com.nomercy.fps`, `sensorLandscape`, sticky fullscreen immersive mode, `#0a0a0c` splash/background, screen wake-lock, and cleartext LAN WebSocket support).

---

## Prerequisites

1. **Node.js 20+** and **npm**
2. **Java JDK 17** (`JAVA_HOME` set)
3. **Android Studio** (with Android SDK & Platform-Tools installed) or standalone **Android Command-Line Tools**

---

## Step 1: Build Web Bundle & Sync Capacitor

Run from the project root (`d:\game\no mercy`):

```bash
npm install
npm run build
npx cap sync android
```

Or using the shortcut script in `package.json`:

```bash
npm run cap:sync
```

> `vite.config.ts` uses `base: './'`, and `capacitor.config.ts` points `webDir` to `dist` with `androidScheme: 'http'` + `cleartext: true` so offline local LAN `ws://<HOST_IP>:8080` WebSockets work inside the Android WebView without internet.

---

## Step 2: Generate a Debug APK (Command Line)

### Windows (PowerShell / CMD)

```powershell
cd android
.\gradlew.bat assembleDebug
```

### macOS / Linux

```bash
cd android
chmod +x gradlew
./gradlew assembleDebug
```

Your generated APK will be output to:

```
android/app/build/outputs/apk/debug/app-debug.apk
```

---

## Step 3: Install Directly on Connected Android Phone (ADB)

Enable **USB Debugging** on your Android device, plug it in, and run:

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

*(Alternatively, copy `app-debug.apk` to your phone and tap to install.)*

---

## Step 4 (Optional): Build a Signed Release APK

1. Generate a release keystore (one-time):

```bash
keytool -genkey -v -keystore no-mercy-release.keystore -alias nomercy -keyalg RSA -keysize 2048 -validity 10000
```

2. Or open the Android project directly in Android Studio via:

```bash
npm run cap:open
```

3. Use **Build > Generate Signed Bundle / APK > APK**, choose your keystore, and select **release**.

Output path:
```
android/app/build/outputs/apk/release/app-release.apk
```
