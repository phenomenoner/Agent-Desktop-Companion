<p align="center"><strong>繁體中文</strong>　·　<a href="README.en.md">English</a></p>

# 伴桌 · Agent Desktop Companion

**讓 AI 助理走出對話框。** 璃璃低頭寫筆記，何曦抬手打招呼。餘光瞄一眼，就知道誰還在忙、誰已經收工。

![伴桌的兩位全身角色在桌面待命、寫筆記，完成時輪流揮手](docs/media/companion.gif)

<p align="center">
  <a href="#第一次見面">快速開始</a>　·　
  <a href="https://github.com/phenomenoner/Agent-Desktop-Companion/archive/refs/heads/main.zip">下載原始碼 ZIP</a>　·　
  <a href="docs/connections.md">串接自己的 Agent</a>　·　
  <a href="LICENSE">MIT 授權</a>
</p>

## 把工作交給她們，留住自己的專注力

寫程式到一半，把測試結果交給 **璃璃 Lyria（AHC）**，再請 **何曦 Lady H（Hermes）** 整理會議筆記。繼續寫你的程式。等桌角的狀態變成「等你回覆」，點一下角色，直接在工作面板做決定。

- **一人一份工作。** 兩個獨立桌面角色，各自顯示進度。切換分頁時，草稿會留在原本的對話。
- **想出聲，或想安靜都行。** 按住說話，放開後先改文字再送出。需要專心時，開啟勿擾，收起氣泡和朗讀。
- **自己安排桌面。** 拖曳角色到喜歡的位置，右鍵調整大小、置頂或滑鼠穿透。離線時保留原色，用狀態標籤提示。
- **每次遠端操作都由你確認。** 先以唯讀模式接上自己的服務。啟用操作後，送出前仍有確認視窗。回執不明時會暫停寫入。

## 第一次見面

**只想看看她們怎麼動？** [下載 ZIP](https://github.com/phenomenoner/Agent-Desktop-Companion/archive/refs/heads/main.zip) 並完整解壓縮，用瀏覽器開啟 [preview/index.html](preview/index.html)。七種動作、全身與臉部特寫都能切換。這一頁不用安裝 Node.js，也不會連線到 Agent。

**想讓她們住進 Windows 桌面？** 準備 Git、Node.js 22.12 以上及 npm，在 PowerShell 執行下列指令。已解壓縮的讀者可在專案根目錄直接執行最後兩行。

```powershell
git clone https://github.com/phenomenoner/Agent-Desktop-Companion.git
cd Agent-Desktop-Companion
npm ci
npm start
```

首次安裝與啟動需要網路下載依賴和 Electron。第一次開啟預設為**離線示範**，使用內建腳本，不需要 API 金鑰、WSL 或模型額度。桌面介面使用繁體中文。

## 試一次，就懂了

<img align="right" src="docs/media/demo.png" width="280" alt="伴桌示範面板中，璃璃正在等待使用者核准產生摘要">

### 01　璃璃等你點頭

選擇 **AHC**，輸入「幫我檢查測試結果」。看她開始寫筆記，接著詢問能否產生摘要。按「核准一次」，你可以先取消，再確認。完成後她會朝你揮手。

### 02　何曦等你補一句

切到 **Hermes**，輸入「整理筆記」。等她問你想看哪個重點，回答「待辦事項」。兩邊的進度都留在各自的分頁。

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

在 Windows 執行 `npm test` 測試連接器、狀態與語音，`npm run smoke` 驗證雙角色互動，`npm run test:preview` 檢查雙語動畫頁。測試使用本機範例，無須正式帳號。語音功能需要 Windows PowerShell、System.Speech 與對應的語音資源。

## 分享你的桌面

歡迎在 [Issues](https://github.com/phenomenoner/Agent-Desktop-Companion/issues) 分享想看的下一個動作，或附上重現問題的步驟。分享截圖前請遮住對話、權杖和服務位置。

由 [phenomenoner](https://github.com/phenomenoner) 製作，以 [MIT License](LICENSE) 開放。全身角色插畫依角色設定以生成式 AI 製作。
