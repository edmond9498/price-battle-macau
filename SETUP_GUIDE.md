# 澳門超市格價王 · 零元架構（$0）完整部署指南

全程 **完全免費（$0）、免綁定信用卡、無需在電腦安裝 Git 或 Node.js**，只需瀏覽器依序完成以下 5 個步驟（約 10–15 分鐘）即可在 iPhone 主畫面全螢幕使用！

---

## Step 1：建立 Google Sheets 與部署 Google Apps Script 後端（$0）

1. 開啟 [Google Sheets](https://sheets.google.com)，按「空白試算表」，命名為 **`澳門超市格價總本`**。
2. 點選上方選單：**`擴充功能` → `Apps Script`**。
3. 刪除編輯器中原本的 `function myFunction() {}`，打開本專案的 **`gas/Code.gs`**，將全部程式碼複製貼上並按 `Ctrl + S` 儲存。
4. 在工具列上方函式下拉選單選擇 **`setupWorkbook`**，點擊 **`執行`**（首次執行會跳出 Google 授權視窗，點「審查權限」→ 選你的 Gmail →「進階」→「前往未命名的專案」→「允許」）。
5. 回到試算表查看：你會看到系統已自動建立並排好顏色的 4 張工作表：
   - **`物品總本`**
   - **`各超市橫向比價表`**（自動綠底標示最平超市！）
   - **`價格歷史流水帳`**
   - **`優惠日報`**

---

## Step 2：免費取得 Gemini API Key（拍貨架 Label 與每日 DM 海報辨識，$0）

1. 前往 [Google AI Studio](https://aistudio.google.com/apikey) 並以你的 Google 帳號登入。
2. 點擊 **`Create API key`**，建立一組免費的 Gemini API Key 並複製保存（個人每日格價拍照與每日一次優惠日報完全在免費額度內）。

---

## Step 3：免費建立 Google OAuth Client ID（白名單登入，$0 免綁卡）

1. 前往 [Google Cloud Console](https://console.cloud.google.com/)，建立一個新專案（例如 `Price-Battle-Macau`）。
2. 在左側選單進入 **`API 和服務` → `OAuth 同意畫面`（或 Google Auth Platform）**：
   - 使用者類型選 **`外部（External）`**。
   - 填寫應用程式名稱（如 `澳門超市格價王`）與你的 Gmail 聯絡信箱。
   - 在 **測試使用者（Test users）** 中，加入你自己的 Gmail（以及想共用的家人 Gmail）。
3. 進入 **`憑證（Credentials）` → `+ 建立憑證` → `OAuth 用戶端 ID`**：
   - 應用程式類型選 **`網頁應用程式（Web application）`**。
   - **已授權的 JavaScript 來源（Authorized JavaScript origins）** 填入你等一下的 GitHub Pages 網域（例如 `https://你的GitHub帳號.github.io`；若想本機測試也可順便加 `http://localhost:8000`）。
   - 按建立後，複製產生的 **用戶端 ID（結尾為 `.apps.googleusercontent.com`）**。

---

## Step 4：填入 GAS 機密設定並發布為 Web App

1. 回到 Step 1 的 **Apps Script** 頁面，點左側齒輪 **`專案設定`**，往下滑到 **`指令碼屬性（Script Properties）`**，點 **`新增指令碼屬性`**，加入這 4 筆：

   | 屬性名稱 | 填入內容 |
   | --- | --- |
   | `GOOGLE_CLIENT_ID` | Step 3 複製的 `xxxx.apps.googleusercontent.com` |
   | `ALLOWED_EMAILS` | 允許登入的 Gmail 白名單（多人用英文逗號隔開，例：`me@gmail.com,wife@gmail.com`） |
   | `GEMINI_API_KEY` | Step 2 複製的免費 Gemini API Key |
   | `AUTOMATION_SECRET` | 你自訂的一串隨機長密碼（例如 `MacauBattle2026!xK9pQ2mZ`），供每日爬蟲認證使用 |

2. 按右上角藍色 **`部署` → `新增部署作業`**：
   - 類型選 **`網頁應用程式`**
   - **執行身分**：`我（你的 Gmail）`
   - **誰可以存取**：`所有人`（放心！我們程式碼內部有強制 Google OAuth 白名單驗證，外人無法讀寫）
3. 點擊 **`部署`**，複製產生的 **`網頁應用程式網址（Web App URL，結尾為 /exec）`**。

> **小提示**：日後若修改 `Code.gs`，必須按「部署 → 管理部署作業 → 編輯 → 版本選『建立新版本』→ 部署」才會生效。

---

## Step 5：零元上架 GitHub Pages ＋ 啟動每日早上 8 點優惠日報

完全不需要在電腦安裝 Git！直接用網頁上傳即可：

1. 登入 [GitHub](https://github.com)，點右上角 `+` → **`New repository`**，命名為例如 `price-battle-macau`，設為 **`Public`**（公開倉庫可永久免費使用 GitHub Pages 與無上限 GitHub Actions！你的私人網址、白名單、API Key 都不會寫在程式碼裡，完全安全）。
2. 在新建的倉庫頁面點擊 **`uploading an existing file`**，將本資料夾所有檔案與子資料夾（`index.html`, `manifest.webmanifest`, `sw.js`, `.nojekyll`, `assets/`, `css/`, `js/`, `scraper/`, `.github/`）拖拉上傳並按 **`Commit changes`**。
   - **提醒**：如果使用網頁拖拉，請確認 `.github/workflows/daily-macau-promos.yml` 也成功上傳至該路徑。
3. **開啟免費 iPhone 網頁託管（GitHub Pages）**：
   - 進入倉庫上方 **`Settings` → 左側 `Pages`**。
   - Source 選 **`Deploy from a branch`**，Branch 選 **`main`**、資料夾選 **`/ (root)`**，按 `Save`。
   - 等待約 1 分鐘，畫面上方會出現你的專屬網址：`https://你的GitHub帳號.github.io/price-battle-macau/`。
   - （記得確認 Step 3 的 Google OAuth 已授權來源已填上 `https://你的GitHub帳號.github.io`，**不要**包含後面的路徑斜線！）
4. **設定每日早上 8 點澳門優惠爬蟲（GitHub Secrets）**：
   - 進入倉庫 **`Settings` → `Secrets and variables` → `Actions` → `New repository secret`**，新增 3 個機密：
     - `GAS_WEBAPP_URL`：貼上 Step 4 的 `/exec` 網址
     - `AUTOMATION_SECRET`：貼上 Step 4 自訂的隨機長密碼
     - `GEMINI_API_KEY`：貼上 Step 2 的免費 Gemini API Key
   - 進入上方 **`Actions`** 分頁，點選 **`澳門超市每日優惠日報與總本核對`** → 按 **`Run workflow`** 立即手動試跑一次，約 1–2 分鐘後即可在 Google Sheets 的「優惠日報」與 PWA 的「📰 日報」看到結果！

---

## Step 6：在 iPhone 變身全螢幕原生感 App

1. 用 iPhone 的 **Safari** 瀏覽器打開你的 GitHub Pages 網址。
2. 首次開啟時：
   - 貼上你的 **`GAS Web App URL`** 與 **`Google OAuth Client ID`**，按「儲存連線設定並載入 Google 登入」。
   - 點擊 **`使用 Google 帳戶登入`**，選擇你在白名單內的 Gmail（登入後自動記住 30 天，不用每次逛超市都重登）。
3. 點擊 Safari 底部中間的 **「分享」圖示（方格向上箭頭）** → 往下滑點選 **「加入主畫面（Add to Home Screen）」** → 按右上角「新增」。
4. 之後從 iPhone 桌面圖示打開，即為 **無網址列、全螢幕、支援地庫離線秒查** 的澳門專屬超市格價工具！

---

## 常見問題排解

- **登入時顯示 `OAuth Client ID 不吻合` 或按鈕無法點擊**：檢查 Google Cloud OAuth 的「已授權的 JavaScript 來源」是否精準填寫 `https://你的帳號.github.io`（不含尾端 `/` 與 repo 名稱），並確認已把自己的 Gmail 加進 OAuth 同意畫面的「測試使用者」。
- **拍貨架牌後提示辨識失敗**：檢查 GAS 指令碼屬性是否已正確填入 `GEMINI_API_KEY`，以及是否已重新建立新版本部署。
- **想讓屋企人一齊用**：只要把家人的 Gmail 加到 Google Cloud「測試使用者」與 GAS 的 `ALLOWED_EMAILS`（逗號隔開），再把你的 GitHub Pages 網址、GAS 網址與 Client ID 分享給他們登入即可共用同一份 Google Sheets！
