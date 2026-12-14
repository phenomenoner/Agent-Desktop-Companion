<p align="center"><a href="README.md">繁體中文</a>　·　<strong>English</strong></p>

# Agent Desktop Companion · 伴桌

**Give your AI agents a place on your desktop.** Lyria puts pen to paper. Lady H waves when she’s done. A glance at the corner of your screen tells you who’s still working.

![Lyria and Lady H take notes and wave as their work finishes](docs/media/companion.gif)

<p align="center">
  <a href="#meet-the-pair">Quick start</a>　·　
  <a href="https://github.com/phenomenoner/Agent-Desktop-Companion/archive/refs/heads/main.zip">Download source ZIP</a>　·　
  <a href="docs/connections.en.md">Connect your agents</a>　·　
  <a href="LICENSE">MIT license</a>
</p>

## Stay in the flow

Hand a test report to **Lyria (AHC)** and meeting notes to **Lady H (Hermes)**. Go back to your editor. When one of them needs a decision, click her character to open the right conversation.

- **Keep two jobs in sight.** Each companion has her own status. Switch tabs and your draft stays with its conversation.
- **Speak when it suits you.** Hold to dictate, release to edit, then send. Quiet mode hides bubbles and silences read-aloud.
- **Make room for your work.** Drag each character into place. Right-click to resize, pin or let clicks pass through. Offline companions stay in full color with a status label.
- **Stay in control.** Start with read-only access. Once you enable writes, the app asks before each remote action. An uncertain receipt pauses further writes.

## Meet the pair

**Just curious about the animation?** [Download the ZIP](https://github.com/phenomenoner/Agent-Desktop-Companion/archive/refs/heads/main.zip), extract the whole folder and open [preview/index.html](preview/index.html) in a browser. Select **English** to try seven poses and switch between full-body and close-up views. The preview needs no Node.js installation or agent connection.

**Ready for the Windows desktop?** Install Git, Node.js 22.12 or later and npm. Run these commands in PowerShell. If you downloaded the ZIP, open the extracted project folder and run the last two lines.

```powershell
git clone https://github.com/phenomenoner/Agent-Desktop-Companion.git
cd Agent-Desktop-Companion
npm ci
npm start
```

Initial setup needs internet access for dependencies and Electron. The first launch opens a **scripted offline demo** with no API keys, WSL or model usage. The desktop controls are in Traditional Chinese. The walkthrough below includes the labels you’ll see.

## Try both conversations

<img align="right" src="docs/media/demo.png" width="280" alt="Lyria waiting for permission to prepare a sample summary in the offline demo">

### 01　Give Lyria the go-ahead

Choose **AHC**, type “Check the test results” and press **送出** (Send). Watch Lyria take notes. When she asks to prepare a sample summary, select **核准一次** (Approve once). Try **取消** (Cancel), then approve and choose **確認** (Confirm). She waves when she’s finished.

### 02　Give Lady H a little direction

Switch to **Hermes** and send “Organize my notes.” When she asks which part to focus on, type “Action items” and click **回答** (Reply). Both tabs keep their own progress.

### 03　Take back the space

Click × to tuck the panel away. Use **復原兩個角色** in the tray menu or **Ctrl + Alt + Shift + Space** to bring both companions back. Choose **結束伴桌** in the tray to quit.

<br clear="right">

> The demo uses sample data. To work with your own agents, open **設定** (Settings) and [connect a compatible AHC MCP or Hermes Runs API service](docs/connections.en.md). Available actions depend on service capabilities and permissions. Real requests can incur charges.

## Make it yours

| Want to change something? | Start here |
| --- | --- |
| Tune a blink, a pen stroke or a wave | [Character animation](desktop/art.js) |
| Write your own offline interaction | [Demo script](host/demo.cjs) |
| Explore how agents report progress | [AHC](host/ahc.cjs) · [Hermes](host/hermes.cjs) · [Sessions](host/session.cjs) |

On Windows, run `npm test` for adapters, state and speech, `npm run smoke` for both desktop interactions and `npm run test:preview` for the bilingual animation preview. Tests use local fixtures and require no production account. Speech features need Windows PowerShell, System.Speech and matching language resources.

## Show us your desktop

[Open an issue](https://github.com/phenomenoner/Agent-Desktop-Companion/issues) with a pose you’d love to see or steps to reproduce a bug. Please redact conversations, tokens and service addresses from screenshots.

Created by [phenomenoner](https://github.com/phenomenoner) and shared under the [MIT License](LICENSE). The full-body illustrations were generated with AI from character references.
