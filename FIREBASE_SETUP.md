# Firebase Realtime Database 啟用指南（路線 B：前端直連即時同步）

本系統支援**雙模式自動切換**：
- **Firebase RTDB 模式**：設定 `.env.local`（或雲端建置環境變數）中的 `VITE_FIREBASE_*` 後自動啟用，老師端與家長看台（`?public=1`）均透過 WebSocket 毫秒級即時同步並支援運動場弱網離線暫存。
- **本機／區域網備援模式**：未設定 `VITE_FIREBASE_DATABASE_URL` 時，自動退回原本的 Express + 本機 JSON / PostgreSQL 模式（`啟動運動會系統.bat` 維持可用）。

---

## 1. 在 Firebase Console 建立專案與 Realtime Database

1. 前往 [Firebase Console](https://console.firebase.google.com/) 建立或選擇專案。
2. 左側選單 → **Build → Realtime Database → Create Database**。
   - 地區建議選 **Singapore (`asia-southeast1`)**（香港／台灣連線延遲最低）。
   - 初始規則先選 **Start in locked mode**。
3. 複製資料庫網址（例如 `https://your-project-default-rtdb.asia-southeast1.firebasedatabase.app`）。

## 2. 套用安全規則（嚴格隔離學生個資）

在 Firebase Console → **Realtime Database → Rules** 分頁，貼上專案根目錄的 `database.rules.json` 並按 **Publish**：

- `sportsday/public` 與 `sportsday/meta`：供家長看台（`?public=1`）免登入唯讀，**絕不包含**學生出生日期、密碼、永久學籍或管理密碼。
- `sportsday/private` 與 `sportsday/backups`：必須通過 Firebase Auth 登入才可讀寫。

## 3. 啟用老師登入驗證（Authentication）

1. 左側選單 → **Build → Authentication → Get started**。
2. 在 **Sign-in method** 啟用 **Email/Password**。
3. 在 **Users** 分頁新增老師帳號（例如共用帳號 `teacher@school.edu.hk` 或每位老師獨立帳號）。

## 4. 設定環境變數並建置

1. 複製 `.env.example` 為 `.env.local`，填入 Firebase 專案設定（位於 **Project Settings → Your apps → Web app**）。
2. 若希望老師登入畫面與舊版一樣「只需輸入姓名與密碼」，請設定 `VITE_FIREBASE_TEACHER_EMAIL=teacher@school.edu.hk`。
3. 開發測試或打包：
   ```bash
   npm run dev:client   # 本機開發
   npm run build        # 打包靜態檔至 dist/（可部署至 Firebase Hosting / Vercel / Render）
   ```

## 5. 運動會當天人數提醒

- Firebase Spark 免費方案的 RTDB **同時在線連線上限為 100 人**。
- 若家長看台（`?public=1`）當天會有超過 80 位家長同時掃 QR Code 觀看，建議在運動會前升級至 **Blaze 按量計費方案**（上限 20 萬同時連線，單次小學運動會流量費通常極低，且可設定預算警示）。
