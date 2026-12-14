<p align="center"><strong>繁體中文</strong>　·　<a href="README.en.md">English</a></p>

# 伴桌 · Agent Desktop Companion

**把自己的 Agent 帶到 Windows 桌面。** 用身分檔和設定圖製作專屬桌伴，讓角色跟著 AHC 與 Hermes 的進度動起來。

![伴桌以全身角色動畫呈現 AHC 與 Hermes 的工作狀態](docs/media/companion.gif)

<p align="center">
  <a href="#快速開始">快速開始</a>　·　
  <a href="https://github.com/phenomenoner/Agent-Desktop-Companion/archive/refs/heads/main.zip">下載原始碼 ZIP</a>　·　
  <a href="docs/connections.md">串接自己的 Agent</a>　·　
  <a href="LICENSE">MIT 授權</a>
</p>

## 用自己的 Agent 做一個桌伴

在工作面板點 **創作室**，從名字和一張設定圖開始。用「原圖對照」檢查臉型與比例，切換工作、揮手和說話等動作，滿意後再套用到 AHC 或 Hermes。

[![桌伴創作室的八格動作編輯與原圖對照](docs/media/studio.png)](docs/studio.md)

- **有圖就能開始。** 匯入身分檔或手填名稱。一張圖可以當靜態立繪，狀態會隨工作更新。
- **想讓角色動起來？** 載入八格範例、匯入自己的動作圖，或選用相容的圖片服務製作定稿，再逐格生成。生圖需自備服務，可能收費。
- **想帶到另一台電腦？** 將作品匯出成 `.companion` 角色包，保留原本的連線和對話在本機。

[打開創作指南，從第一張圖做到整套動作 →](docs/studio.md)

## 一眼看進度，點一下接手

讓 **AHC** 檢查測試結果，同時請 **Hermes** 整理會議筆記。你可以繼續寫程式，桌角的角色會在工作時低頭寫字、完成時揮手。看到「等你回覆」，點開面板就能核准操作或補充指示。

- **兩個服務，各有進度。** 可單獨連接 AHC MCP 或 Hermes Runs API，也能同時使用。切換分頁時，草稿會留在原本的對話。
- **想出聲，或想安靜都行。** 按住說話，放開後先改文字再送出。需要專心時，開啟勿擾，收起氣泡和朗讀。
- **自己安排桌面。** 拖曳角色到喜歡的位置，右鍵調整大小、置頂或滑鼠穿透。離線時保留原色，用狀態標籤提示。
- **每次遠端操作都由你確認。** 先以唯讀模式接上自己的服務。啟用操作後，送出前仍有確認視窗。回執不明時會暫停寫入。

## 快速開始

**先看看狀態動畫？** [下載 ZIP](https://github.com/phenomenoner/Agent-Desktop-Companion/archive/refs/heads/main.zip) 並完整解壓縮，用瀏覽器開啟 [preview/index.html](preview/index.html)。七種動作、全身與臉部特寫都能切換。這一頁不用安裝 Node.js，也不會連線到 Agent。

**準備在 Windows 上使用伴桌？** 準備 Git、Node.js 22.12 以上及 npm，在 PowerShell 執行下列指令。已解壓縮的讀者可在專案根目錄直接執行最後兩行。

```powershell
git clone https://github.com/phenomenoner/Agent-Desktop-Companion.git
cd Agent-Desktop-Companion
npm ci
npm start
```

首次安裝與啟動需要網路下載依賴和 Electron。第一次開啟預設為**離線示範**，使用內建腳本，不需要 API 金鑰、WSL 或模型額度。桌面介面使用繁體中文。

## 離線示範｜試試核准與追問

這段示範用作者的兩位 Agent **藍璃**（AHC）和 **何曦**（Hermes）呈現工作流程。連接自己的服務後，面板會顯示服務名稱和你的工作識別。

<img align="right" src="docs/media/demo.png" width="280" alt="AHC 離線示範中，工作面板顯示待核准的摘要請求">

### 01　AHC 等待核准

選擇 **AHC**，輸入「幫我檢查測試結果」。等面板詢問能否產生範例摘要，按「核准一次」。你可以先取消，再重新核准並確認。工作完成時，桌面角色會揮手。

### 02　Hermes 追問重點

切到 **Hermes**，輸入「整理筆記」。等面板詢問摘要重點，回答「待辦事項」。兩邊的進度都留在各自的分頁。

### 03　留一個乾淨的桌面

按面板的 × 就能收合。想找回角色，從系統匣選「復原兩個角色」，或按 **Ctrl + Alt + Shift + Space**。要完全離開，從系統匣選「結束伴桌」。

<br clear="right">

> 示範中的測試與筆記都是範例資料。要處理自己的工作，請到「設定」連接相容的 [AHC MCP 或 Hermes Runs API](docs/connections.md)。可用操作依服務版本與權限而定，實際工作可能產生費用。

## 動手改一改

| 想做什麼 | 從這裡開始 |
| --- | --- |
| 調整眨眼、書寫與揮手的節奏 | [角色動畫](desktop/art.js) |
| 設計一段新的離線互動 | [示範腳本](host/demo.cjs) |
| 了解 Agent 如何回報進度 | [AHC](host/ahc.cjs) · [Hermes](host/hermes.cjs) · [工作階段](host/session.cjs) |

在 Windows 執行 `npm test` 測試連接器、狀態與語音，`npm run smoke` 驗證雙角色互動，`npm run test:preview` 檢查雙語動畫頁。另執行 `npm run test:studio` 驗證角色包、換裝與本機模擬生圖流程。測試使用本機範例，無須正式帳號。語音功能需要 Windows PowerShell、System.Speech 與對應的語音資源。

## 分享你的桌面

歡迎在 [Issues](https://github.com/phenomenoner/Agent-Desktop-Companion/issues) 分享想看的下一個動作，或附上重現問題的步驟。分享截圖前請遮住對話、權杖和服務位置。

由 [phenomenoner](https://github.com/phenomenoner) 製作，以 [MIT License](LICENSE) 開放。全身角色插畫依角色設定以生成式 AI 製作。
