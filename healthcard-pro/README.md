# HealthCard Pro — Complete Setup Guide
## Hospital Health Card Management System with QR Code + Android APK

---

## 📁 Project Structure

```
healthcard-pro/
├── backend/
│   ├── server.js          ← Express API + SQLite database
│   ├── package.json
│   └── healthcard.db      ← Auto-created SQLite database
├── frontend/
│   ├── index.html         ← The full app (connects to API)
│   └── manifest.json      ← PWA manifest
├── android-config/
│   ├── MainActivity.java  ← Copy to android/ after init
│   └── network_security_config.xml  ← HTTP cleartext for local network
├── capacitor.config.json  ← Android APK configuration
├── package.json           ← Root deps for Capacitor
└── README.md
```

---

## 🚀 PART 1: Run the Backend API Server

### Prerequisites
- Node.js >= 18 (https://nodejs.org)

### Steps

```bash
# 1. Navigate to backend folder
cd backend

# 2. Install dependencies
npm install

# 3. Start the server
npm start
# Server runs at http://localhost:4000
# Database auto-created at: backend/healthcard.db
```

### Development mode (auto-restart)
```bash
npm run dev
```

### Backend API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | /api/cards | List all health cards |
| GET | /api/cards/:id | Get single card detail |
| POST | /api/cards | Create new card |
| PATCH | /api/cards/:id | Update card fields |
| DELETE | /api/cards/:id | Delete card |
| PATCH | /api/cards/:id/patients/:seq/uhid | Update UHID only |
| POST | /api/cards/:id/patients/:seq/photo | Upload patient photo |
| POST | /api/verify | Verify QR code scan |
| GET | /api/cards/:id/logs | Get usage history |
| POST | /api/cards/:id/use | Record OPD/USG use |
| POST | /api/bulk/generate | Generate bulk card IDs |
| POST | /api/bulk/activate/:id | Activate a bulk card |
| GET | /api/bulk/batches | List bulk batches |
| GET | /api/stats | Dashboard statistics |
| GET | /api/counter | Current card counter |

---

## 🌐 PART 2: Access as Web App

Once the backend is running:

1. Open browser → `http://localhost:4000`
2. The full app loads with API connectivity
3. For access from other devices on same WiFi:
   - Use `http://YOUR_COMPUTER_IP:4000`
   - Find your IP: `ipconfig` (Windows) or `ifconfig` (Mac/Linux)

---

## 📱 PART 3: Build Android APK

### Prerequisites
1. **Java JDK 17+** — https://adoptium.net
2. **Android Studio** — https://developer.android.com/studio
   - Install SDK: API 34 (Android 14)
   - Install Build Tools: 34.0.0
3. **Node.js 18+**

### Step-by-Step Build

#### Step 1: Install root dependencies
```bash
# From the healthcard-pro/ root folder
npm install
```

#### Step 2: Initialize Capacitor Android
```bash
npx cap add android
```
This creates the `android/` folder.

#### Step 3: Set your server IP in MainActivity.java
Open `android/app/src/main/java/com/healthcardpro/app/MainActivity.java`
and replace the generated file with the contents of `android-config/MainActivity.java`.

**IMPORTANT**: Change `192.168.1.100` to your actual server computer's IP address:
```java
private static final String API_SERVER = "http://YOUR_SERVER_IP:4000";
```

Find your server IP:
- Windows: `ipconfig` → look for IPv4 Address
- Mac/Linux: `ifconfig` or `ip addr`

#### Step 4: Add network security config
```bash
# Copy the XML file
cp android-config/network_security_config.xml android/app/src/main/res/xml/
```

Then in `android/app/src/main/AndroidManifest.xml`, add to the `<application>` tag:
```xml
android:networkSecurityConfig="@xml/network_security_config"
android:usesCleartextTraffic="true"
```

And ensure these permissions exist in the manifest:
```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.CAMERA" />
<uses-feature android:name="android.hardware.camera" android:required="false" />
```

#### Step 5: Sync web assets to Android
```bash
npx cap sync android
```

#### Step 6a: Open in Android Studio and build
```bash
npx cap open android
```
In Android Studio: **Build → Build Bundle(s)/APK(s) → Build APK(s)**

The APK will be at:
```
android/app/build/outputs/apk/debug/app-debug.apk
```

#### Step 6b: Build APK from command line (alternative)
```bash
cd android
./gradlew assembleDebug
# APK at: android/app/build/outputs/apk/debug/app-debug.apk
```

#### Step 7: Install APK on Android devices
```bash
# Via ADB (USB debugging on):
adb install android/app/build/outputs/apk/debug/app-debug.apk

# Or: Copy the APK file to the phone and install manually
# (Enable: Settings → Security → Install unknown apps)
```

---

## 🏥 PART 4: How the System Works

### User Roles

| Role | Access |
|------|--------|
| **Admin** | Full access — create cards, bulk QR, reports, delete |
| **Marketing** | Create cards, scan to fill bulk cards, view cards, edit UHID |
| **Counter** | Scan to verify cards, record OPD/USG usage |

### Card Types

| Feature | Gold Card 🥇 | Silver Card 🥈 |
|---------|-------------|----------------|
| Patients | Up to 4 | Up to 2 |
| OPD visits | 10 | 4 |
| USG scans | 4 | 4 |
| Validity | 1 year from creation | 1 year from creation |

### Workflow

#### Marketing Person Flow:
1. Open app → Switch role to **Marketing**
2. **Create New Card** → Fill Ayushman number, select Gold/Silver
3. Enter patient details (name, age, address, photo)
4. Save → QR code is generated and stored in database
5. Download or print the QR code
6. **UHID** field: Can be edited later once patient gets hospital registration

#### Counter Person Flow:
1. Open app → Switch role to **Counter**
2. Tap **Verify** → Camera opens to scan QR code
3. System shows ✅ VALID or ❌ INVALID with expiry status
4. If valid: shows remaining OPD/USG count
5. Tap **Record OPD/USG Use** → Select patient, service type, count
6. Confirm → usage is logged and limits decremented

#### Bulk QR Generation (Admin):
1. Open app → Switch to **Admin**
2. Go to **Bulk QR** tab
3. Enter count (up to 500), select type, name the batch
4. System generates card IDs in database (unactivated)
5. Download ZIP of QR code images for printing
6. Distribute physical cards with QR codes
7. When patient registers: Marketing scans the QR → fills patient details → activates card

#### Patient Self-Service (QR Scan):
- Patient scans QR with any QR reader app
- Gets link to card info: remaining OPD/USG, expiry date, Terms & Conditions PDF

---

## 🔧 Production Deployment

### For Hospital LAN Setup:
1. Run the server on a dedicated PC in the hospital network
2. All devices (tablets/phones) connect to same WiFi
3. Set the API_BASE in `frontend/index.html`:
   ```javascript
   const API_BASE = 'http://192.168.1.100:4000'; // Your server's LAN IP
   ```
4. Build APK with this IP in `MainActivity.java`
5. Install APK on all counter/marketing devices

### For Cloud/Internet Deployment:
1. Deploy backend to any VPS (DigitalOcean, AWS, etc.)
2. Use HTTPS with a domain name
3. Set `API_BASE = 'https://your-domain.com'` 
4. Remove cleartext HTTP permissions from network_security_config.xml

### Environment Variables (backend):
```bash
PORT=4000          # API port (default: 4000)
TERMS_URL=https://yourhospital.com/terms.pdf  # T&C PDF link for all cards
```

---

## 🗄️ Database Backup

The SQLite database is a single file: `backend/healthcard.db`

```bash
# Backup
cp backend/healthcard.db backup-$(date +%Y%m%d).db

# Restore
cp backup-20250101.db backend/healthcard.db
```

---

## 📞 Troubleshooting

**APK can't connect to server:**
- Confirm server is running: `http://SERVER_IP:4000/api/stats`
- Check firewall: allow port 4000
- Verify IP in MainActivity.java matches your server

**Camera not working on Android:**
- Check: Settings → Apps → HealthCard Pro → Permissions → Camera = Allow
- Ensure CAMERA permission in AndroidManifest.xml

**QR code not scanning:**
- Use the Manual Entry fallback (appears when camera fails)
- Ensure good lighting when scanning

**SQLite build error:**
- Run: `npm rebuild better-sqlite3` in the backend folder
- Requires Python 3 and build tools installed
