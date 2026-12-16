# 澳門超市格價王 · Price Battle Macau

專為 **iPhone 主畫面全螢幕（PWA）** 設計、**100% 零元架構（$0）** 的澳門超級市場與藥房格價工具。

## 核心亮點

1. **Google Sheets 三表完整矩陣 ＋ 優惠日報**：
   - **物品總本**：自動紀錄每件貨品的「實測最低價（MOP）」、「最低價店舖」、「優惠條件（如買 2 件計）」、「每 100g / 100ml 標準單位價」及「⭐ 常買收藏」。
   - **各超市橫向比價表**：同一列橫向對比澳門 **主流超市（來來、新苗、百佳/TASTE）＋ 本地連鎖（泰豐、宏基、大昌食品、成昌）＋ 藥房護理（非凡藥房、便民藥房、萬寧、屈臣氏）＋ 其他店舖**，自動綠底標示全場最平。
   - **價格歷史流水帳**：完整紀錄每次報價與報價人。
   - **雙軌並存網上特價提示**：每日爬蟲核對出更低價時，只寫入「最新網上特價提示」欄位，絕不弄髒你親手實測的最低價；到店核實後亦可一鍵轉為實測最低價。
2. **拍貨架 Label 自動辨識 ＋ 即場紅綠燈**：
   - 進店一鍵鎖定「📍 目前逛緊邊間店」，連續拍多張價錢牌免重選。
   - 前端自動壓縮 iPhone 相片，經 Google Apps Script 呼叫 **Gemini API 免費層** 讀取繁體中文品名、規格、多件折算入手價。
   - 即時亮出 **🔥 破歷史新低 / ✅ 追平最低 / ⚠️ 買唔過（偏貴 $X）** 紅綠燈號。
3. **每日 08:00 澳門零售優惠日報**：
   - 由 **GitHub Actions（免費）** 每日早上 8 點自動抓取澳門消委會物價情報、來來/新苗 DM 海報圖、百佳、萬寧、屈臣氏及本地連鎖/藥房公開優惠，與總本比對後呈現在 PWA 的 **📰 日報** 分頁。
4. **Google 帳號白名單登入（OAuth 2.0）**：
   - 僅允許白名單內的 Gmail 登入讀寫，登入一次自動簽發 30 天工作階段憑證，在 iPhone 主畫面獨立 PWA 模式使用流暢免重覆彈窗。

## 專案結構

```text
├── index.html                           # iPhone PWA 入口（內建 Demo 預覽與正式模式）
├── manifest.webmanifest                 # iOS / PWA 應用程式清單
├── sw.js                                # 離線快取 Service Worker（超市地庫秒開）
├── css/styles.css                       # 極簡高對比三頁樣式
├── js/
│   ├── config.js                        # 澳門零售點與分類設定
│   ├── price-utils.js                   # 多件折算、單位價、模糊配對與紅綠燈計算
│   ├── image-utils.js                   # iPhone 相片端側壓縮器
│   ├── demo-data.js                     # 澳門物價 Demo 範例數據
│   ├── api.js                           # Google Apps Script 通訊層（免 CORS Preflight）
│   ├── auth.js                          # Google Identity Services 白名單登入
│   └── app.js                           # 三頁介面主控制器
├── gas/
│   ├── Code.gs                          # Google Apps Script 完整後端（含一鍵建表）
│   └── appsscript.json                  # GAS 時區與權限設定
├── scraper/
│   ├── sources.py                       # 澳門超市/藥房網頁與 DM 海報擷取器
│   ├── analyzer.py                      # Gemini 視覺解析＋確定性破底價二次數學核對
│   ├── run_daily.py                     # 每日日報排程主腳本（支援 --dry-run）
│   └── requirements.txt                 # GitHub Actions Python 依賴
├── .github/workflows/
│   └── daily-macau-promos.yml           # 每日澳門時間 08:00 自動排程工作流
└── SETUP_GUIDE.md                       # 零元部署與 Google OAuth 逐步圖文教學
```

## 快速開始

- **馬上本機預覽 Demo 模式**（只需 Python）：
  ```powershell
  python -m http.server 8000
  ```
  瀏覽器打開 `http://localhost:8000` 點擊「✨ 免設定先試用 Demo 澳門格價範例」即可體驗。
- **完整零元上線與 iPhone 安裝**：請參閱 [SETUP_GUIDE.md](./SETUP_GUIDE.md)。
